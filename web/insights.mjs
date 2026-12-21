// Parse only the public table export or a single retention curve.
// CSV parsing is local. Sending a specific curve requires a separate review action.
function rowsOf(text,sep){
    const rows=[]
    let row=[],field='',quoted=false
    for(let i=0;i<=text.length;i++){
        const c=text[i]
        if(c==='"'){
            if(quoted&&text[i+1]==='"'){field+='"';i++}
            else quoted=!quoted
        }else if(c===undefined||!quoted&&(c===sep||c==='\r'||c==='\n')){
            row.push(field.trim());field=''
            if(c!==sep){
                if(row.some(Boolean))rows.push(row)
                row=[]
                if(c==='\r'&&text[i+1]==='\n')i++
            }
        }else field+=c
    }
    return rows
}
const norm=s=>(s||'').toLowerCase().replace(/[_\s-]+/g,' ').replace(/[()]/g,'').trim()
function number(value){
    if(typeof value==='number')return Number.isFinite(value)?value:null
    let v=String(value||'').replace(/[\s%\u00a0\u202f]/g,'').trim()
    if(!v||/^[—–-]$/.test(v))return null
    if(v.includes('.')&&v.includes(','))v=v.lastIndexOf('.')>v.lastIndexOf(',')?v.replaceAll(',',''):v.replaceAll('.','').replace(',','.')
    else if(v.includes(','))v=/^\d{1,3}(,\d{3})+$/.test(v)&&!v.startsWith('0,')?v.replaceAll(',',''):v.replace(',','.')
    return Number.isFinite(Number(v))?Number(v):null
}
const seconds=value=>String(value||'').includes(':')?value.split(':').reduce((s,p)=>s*60+(number(p)||0),0):number(value)
export function readReport(csv){
    if(!csv?.trim()||csv.length>8000000)throw Error('Choose a Studio CSV under 8 MB.')
    const text=csv.replace(/^\uFEFF/,'')
    const head=text.split(/\r?\n/).slice(0,5).join('\n')
    const sep=[',',';','\t'].map(d=>[d,Math.max(...rowsOf(head,d).map(a=>a.length))]).sort((a,b)=>b[1]-a[1])[0][0]
    const rows=rowsOf(text,sep)
    const start=rows.findIndex(r=>r.length>=2)
    if(start<0)throw Error('No table found. Choose the Table data or retention CSV.')
    const h=rows[start].map(norm),body=rows.slice(start+1)
    const col=re=>h.findIndex(t=>re.test(t))
    let at=col(/elapsed ?video ?time|video position|video time|relative time|^time$|позици[яи]|^время$|момент видео|время с начала|часть видео|доля времени|позиц[ія]|частка часу/)
    const retention=col(/audience ?watch ?ratio|^absolute audience retention|^audience retention|^retention|удержани[ея] аудитории|абсолютное удержание|утримання аудиторії|^удержание/)
    if(retention>=0){
        if(at<0&&retention===1)at=0
        if(at<0||at===retention)throw Error('The retention data is missing the video position column.')
        const pairs=body.map(row=>[seconds(row[at]),number(row[retention])]).filter(([x,y])=>x!=null&&y!=null&&x>=0&&y>=0)
        if(pairs.length<2)throw Error('At least two timed retention points are required.')
        const maxX=Math.max(...pairs.map(p=>p[0]))
        const timeAxis=body.some(row=>row[at]?.includes(':'))||/seconds|секунд/.test(h[at])
        const dx=timeAxis?maxX:(maxX>1||h[at].includes('%')?100:1)
        const dy=h[retention].includes('%')||body.some(r=>r[retention]?.includes('%'))||Math.max(...pairs.map(p=>p[1]))>5?100:1
        const points=pairs.map(([x,y])=>[x/dx,y/dy]).filter(([x])=>x>=0&&x<=1).sort((a,b)=>a[0]-b[0])
        if(points.length<2)throw Error('Video position must be a percentage, a fraction or a timestamp.')
        return {points,duration:timeAxis?maxX:0}
    }
    const ids={
        video:col(/^video$|^video id$|^content$|^контент$|^видео$|^відео$|идентификатор видео/),
        title:col(/video title|^title$|название видео|название ролика|назва відео|^название$/),
        creatorContentType:col(/content type|формат|тип контента/),
        views:col(/^views$|^просмотры$|^перегляди$|^количество просмотров$/),
        engagedViews:col(/engaged views|заинтересованные просмотры/),
        duration:col(/^duration|^продолжительность|^длительность|^тривалість/),
        averageViewPercentage:col(/average percentage viewed|averageviewpercentage|average view percentage|средний процент просмотра|середній відсоток перегляду/),
        averageViewDuration:col(/average view duration|средняя продолжительность просмотра|середня тривалість перегляду/),
        estimatedMinutesWatched:col(/watch time|время просмотра|час перегляду/),
        likes:col(/^likes$|^отметки .*нравится|^лайки$/),
        shares:col(/^shares$|^поделились/),
        subscribersGained:col(/^subscribers( gained)?$|^подписчики|^підписники/)
    }
    if((ids.title<0&&ids.video<0)||(ids.views<0&&ids.averageViewPercentage<0))throw Error('Choose the Content table with video titles and views, or a retention report.')
    const results=[]
    for(const row of body){
        const item={}
        for(const [name,i] of Object.entries(ids)){
            if(i<0)continue
            const v=row[i]
            item[name]=['title','video','creatorContentType'].includes(name)?String(v||'').slice(0,240):
                ['duration','averageViewDuration'].includes(name)?seconds(v):number(v)
        }
        if(item.estimatedMinutesWatched!=null&&/hours|час|годин/.test(h[ids.estimatedMinutesWatched]))item.estimatedMinutesWatched*=60
        item.title=item.title||item.video
        if(!item.title||[item.video,item.title].some(s=>/^(total|итого|всего|усього|загалом)$/i.test(s||'')))continue
        if(item.views==null&&item.averageViewPercentage==null)continue
        results.push(item)
    }
    if(!results.length)throw Error('No video rows found.')
    return {rows:results.slice(0,5000)}
}
export function diagnose(points,duration=0){
    if(!points?.length)return null
    const span=duration>0?Math.max(.025,Math.min(.16,5/duration)):.08
    let biggest=null
    for(let i=0;i<points.length-1;i++){
        let j=i+1
        while(j+1<points.length&&points[j][0]-points[i][0]<span)j++
        const drop=points[i][1]-points[j][1]
        if(drop>.005&&(!biggest||drop>biggest.drop))biggest={from:points[i][0],to:points[j][0],drop}
    }
    if(!biggest)return {label:'No clear dip in the available points.',tip:'Review transitions and keep the original pace.',action:''}
    const early=biggest.from<.12,late=biggest.from>.80
    const stamp=v=>duration?Math.round(v*duration*10)/10+'s':Math.round(v*100)+'%'
    return {
        ...biggest,
        label:'Largest sampled decline · '+stamp(biggest.from)+' – '+stamp(biggest.to)+' · '+(100*biggest.drop).toFixed(1)+' pp',
        tip:early?'Test a first shot that shows the task or problem immediately.':late?'Check for repeated conclusions after the result. Protect the final reaction.':'Check the setup for a repeated step. Keep the next visible change and its cause.',
        action:early?'open':late?'end':'repeat'
    }
}
export function summarize(rows){
    const valid=(rows||[]).filter(r=>r.views!=null)
    const views=valid.reduce((s,r)=>s+r.views,0)
    const percentages=(rows||[]).filter(r=>Number.isFinite(r.averageViewPercentage)).map(r=>r.averageViewPercentage).sort((a,b)=>a-b)
    const n=percentages.length
    const median=n?(percentages[(n-1)>>1]+percentages[n>>1])/2:null
    return {views:valid.length?views:null,median,count:rows?.length||0}
}
