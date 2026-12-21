// Original motion graphics and a curated CC0 pack. See AUDIO.md for music & sound credits.
const wallpapers=[
    ['iris','Iris','silk',['#161758','#6456e6','#b897ff','#ffe5fb']],
    ['reef','Lagoon','aurora',['#021728','#034879','#15c9bb','#c9ffe7']],
    ['daybreak','First light','vista',['#43234f','#e85c79','#ffad67','#ffefbb']],
    ['coal','Liquid alloy','ridges',['#060710','#323547','#868d9b','#ecf4ff']],
    ['frost','Glacier','silk',['#1a3b99','#677fed','#a0dbff','#f9f9ff']],
    ['candy','Sorbet','aurora',['#821368','#f05465','#ffac7c','#ffedd5']],
    ['dusk','After hours','vista',['#151636','#443882','#9080f8','#ffc7ef']],
    ['mint','Lichen','ridges',['#091f1b','#174c43','#56aa8d','#d1ffd7']],
    ['milk','Opal','silk',['#8a84bb','#bfc0e8','#e3edfc','#ffffff']],
    ['flare','Infrared','ridges',['#140d15','#632532','#ed684f','#fec493']],
    ['sky','North sea','vista',['#102944','#305886','#93c0e3','#f9e5d1']],
    ['void','Deep space','aurora',['#00020c','#281c74','#a061fc','#e9b8ff']]
]
const fx=[
    ['click','Mouse click',.125],['key','Key press',.16],['switch','Switch',.17],['drop','Bubble',.27],
    ['pearl','Glass ping',1.34],['bloom','Bloom',1.84],['done','Chime',.76],['impact','Low impact',1.2],
    ['air','Soft whoosh',.64],['lift','Reverse rise',1.1]
]
const music=[['dawn','Golden hour',84],['relay','Side quest',116],['chrome','Chrome',98],['mist','Sunday rain',76]]
const titles=[['title','Title reveal'],['chapter','Chapter wipe'],['quote','Mint marker'],['stat','Big number'],['focus','Spotlight'],['detail','Push in']]
const recordings=[{"id":"mouse","name":"Mouse click","type":"sound","duration":0.16727083333333334,"credit":"Sillyslimeball","source":"https://freesound.org/people/Sillyslimeball/sounds/333575","peaks":[2,6,8,41,23,12,10,13,5,6,5,5,12,4,5,7,5,4,4,3,3,3,5,5,4,3,2,2,3,2,3,3,2,3,1,1,1,2,2,3,2,2,1,1,1,1,1,1,2,2,2,2,9,4,2,2,3,3,3,1,1,2,1,2,1,1,1,1,1,2,2,3,2,1,0,0,1,1,1,1,1,0,0,0]},{"id":"snap","name":"Trackpad tap","type":"sound","duration":0.1509375,"credit":"Masgame","source":"https://freesound.org/people/Masgame/sounds/347544","peaks":[1,50,60,17,8,5,3,2,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,13,7,5,1,1,0,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"type","name":"Key press","type":"sound","duration":0.19525,"credit":"Professor-Syntax","source":"https://freesound.org/people/Professor-Syntax/sounds/523768","peaks":[1,10,58,36,11,7,4,4,4,2,2,1,1,1,1,1,1,1,1,1,0,1,0,1,0,0,1,1,0,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,6,6,1,0,1,5,4,2,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"enter","name":"Enter key","type":"sound","duration":0.17941666666666667,"credit":"alpinemesh","source":"https://freesound.org/people/alpinemesh/sounds/627647","peaks":[1,14,8,8,6,5,41,40,22,8,6,4,4,4,2,2,2,2,1,2,1,1,1,1,1,1,1,1,1,1,1,1,4,3,1,2,1,2,2,1,1,1,0,2,1,1,1,1,1,2,2,1,1,1,1,1,7,18,20,11,7,9,7,3,4,2,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0]},{"id":"typing","name":"Mechanical typing","type":"sound","duration":2.35525,"credit":"greenvwbeetle","source":"https://freesound.org/people/greenvwbeetle/sounds/423648","peaks":[38,2,1,3,10,52,5,1,24,43,1,2,3,28,6,7,5,2,46,9,1,2,8,2,33,9,4,19,2,2,33,12,3,18,2,0,2,33,5,1,0,59,16,5,2,9,32,3,3,15,1,0,0,1,1,0,0,0,5,3,54,6,2,5,14,42,4,6,4,53,2,2,2,34,12,2,56,3,8,1,1,0,1,0]},{"id":"swipe","name":"Quick swipe","type":"sound","duration":0.42091666666666666,"credit":"qubodup","source":"https://freesound.org/people/qubodup/sounds/60007","peaks":[4,8,11,11,16,27,59,23,49,46,37,23,22,12,8,10,12,11,11,7,8,3,9,7,11,5,6,6,5,5,4,4,3,3,2,2,1,1,2,1,1,2,1,1,1,1,1,2,2,1,1,1,1,1,1,2,1,1,1,1,1,0,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"swish","name":"Soft pass","type":"sound","duration":0.363375,"credit":"Kinoton","source":"https://freesound.org/people/Kinoton/sounds/427823","peaks":[7,6,7,14,9,19,15,16,25,25,35,42,60,63,49,54,29,51,40,48,48,27,25,36,21,20,23,15,19,12,14,10,8,11,8,8,9,13,5,6,7,8,7,4,7,3,2,2,2,3,3,2,1,2,2,2,1,1,1,1,1,1,1,1,0,1,0,1,0,0,1,0,0,1,0,0,0,0,0,0,0,0,0,0]},{"id":"rush","name":"Deep whoosh","type":"sound","duration":1.8249375,"credit":"Kinoton","source":"https://freesound.org/people/Kinoton/sounds/351256","peaks":[8,13,18,25,41,39,29,38,54,39,40,42,31,40,44,61,41,35,27,22,19,17,22,23,12,24,22,15,10,13,16,11,7,6,5,3,4,4,5,3,2,3,2,2,2,2,2,3,2,2,2,3,2,2,1,1,2,1,2,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"rise","name":"Reverse whoosh","type":"sound","duration":0.5267291666666667,"credit":"SlavicMagic","source":"https://freesound.org/people/SlavicMagic/sounds/446010","peaks":[6,6,5,5,5,3,3,6,7,6,10,5,6,17,18,5,6,5,8,7,5,5,9,14,7,16,9,5,7,8,10,7,7,15,11,15,17,15,18,9,19,26,20,23,22,20,24,27,32,19,19,16,19,66,58,46,25,24,51,62,52,24,29,28,34,31,8,14,20,11,6,3,4,3,2,2,1,0,0,0,0,0,0,0]},{"id":"thump","name":"Cinematic impact","type":"sound","duration":5.621645833333333,"credit":"Rizzard","source":"https://freesound.org/people/Rizzard/sounds/560156","peaks":[52,56,57,39,41,49,37,52,37,41,20,36,27,22,16,15,22,18,15,17,15,11,11,12,10,10,8,17,9,7,4,7,8,3,5,4,4,5,3,4,2,3,3,3,4,2,2,2,1,2,1,1,2,2,1,2,2,1,1,1,1,1,1,1,1,1,0,1,1,1,1,1,0,1,1,1,1,1,1,1,0,0,0,0]},{"id":"trailer","name":"Trailer hit","type":"sound","duration":3.5211875,"credit":"Rizzard","source":"https://freesound.org/people/Rizzard/sounds/559387","peaks":[43,46,46,60,49,49,27,17,15,23,24,15,15,25,12,18,15,16,16,21,12,10,12,15,10,7,8,9,9,10,8,8,5,6,6,6,6,9,7,6,5,4,5,4,4,4,4,4,3,3,3,3,4,4,2,3,3,2,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,0,0,1,0,0,1,0,0,0,0]},{"id":"camera","name":"Camera shutter","type":"sound","duration":0.2836458333333333,"credit":"roachpowder","source":"https://freesound.org/people/roachpowder/sounds/170229","peaks":[6,6,2,3,2,3,3,4,5,6,6,5,5,6,6,5,7,6,29,14,9,16,14,8,3,5,3,6,53,38,8,3,3,6,55,19,8,4,4,3,3,5,6,3,3,3,5,5,11,10,6,24,28,16,20,10,8,7,9,7,7,6,6,7,9,6,5,5,5,4,5,4,7,5,5,3,3,2,1,1,0,0,0,0]},{"id":"slr","name":"Film camera","type":"sound","duration":0.5987083333333333,"credit":"cabled_mess","source":"https://freesound.org/people/cabled_mess/sounds/338220","peaks":[22,14,5,3,66,21,6,15,5,2,2,2,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,5,8,3,53,66,33,17,26,15,5,4,14,7,7,3,3,2,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0]},{"id":"bubble","name":"Bubble pop","type":"sound","duration":0.21416666666666667,"credit":"el_boss","source":"https://freesound.org/people/el_boss/sounds/669918","peaks":[2,66,64,64,64,65,64,63,33,29,24,15,15,14,11,11,11,10,9,10,7,5,5,3,5,3,3,2,2,3,3,4,3,2,2,2,3,2,2,1,1,2,1,1,1,1,1,1,1,1,1,1,0,1,0,0,1,1,1,1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"plop","name":"Small pop","type":"sound","duration":0.3745833333333333,"credit":"Duisterwho","source":"https://freesound.org/people/Duisterwho/sounds/644759","peaks":[47,65,53,41,38,18,15,10,17,16,19,9,11,8,6,12,4,9,6,7,9,9,6,9,6,5,4,5,4,4,3,5,3,3,2,3,3,2,2,3,1,1,1,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"tick","name":"Paper pop","type":"sound","duration":0.15910416666666666,"credit":"Mafon2","source":"https://freesound.org/people/Mafon2/sounds/253956","peaks":[0,61,46,23,55,19,21,22,18,14,12,17,13,11,7,6,6,6,4,5,4,4,4,5,3,5,3,3,3,2,3,3,2,2,2,2,2,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,1,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0,0]},{"id":"scoop","name":"Lofi Scoop","type":"music","bpm":81,"duration":23.703708333333335,"credit":"Seth_Makes_Sounds","source":"https://freesound.org/people/Seth_Makes_Sounds/sounds/653510","peaks":[75,14,40,23,15,10,81,49,43,11,77,38,14,47,14,8,9,80,43,22,45,79,12,44,23,16,14,75,50,45,13,78,43,19,44,14,6,10,77,44,32,41,76,14,45,25,15,10,77,56,42,11,73,39,15,43,15,6,8,79,41,25,46,77,11,44,22,21,15,82,51,44,13,82,35,16,44,19,6,8,78,42,32,43]},{"id":"moody","name":"Moody guitar","type":"music","bpm":70,"duration":27.4285625,"credit":"Seth_Makes_Sounds","source":"https://freesound.org/people/Seth_Makes_Sounds/sounds/659309","peaks":[59,36,32,22,28,19,65,16,34,22,68,27,24,37,38,38,25,70,36,23,31,80,33,44,22,24,18,63,16,36,22,63,28,26,41,36,40,23,66,35,26,33,63,36,37,23,23,19,68,17,28,19,76,28,26,39,44,40,26,65,33,25,37,60,31,37,26,24,16,66,17,36,20,72,25,30,29,39,38,26,69,35,17,31]},{"id":"groove","name":"Lo-fi groove","type":"music","bpm":90,"duration":10.666666666666666,"credit":"Seth_Makes_Sounds","source":"https://freesound.org/people/Seth_Makes_Sounds/sounds/622852","peaks":[62,15,26,23,27,52,37,43,41,22,46,28,16,23,16,39,31,31,28,18,14,67,18,35,35,36,54,29,44,42,21,40,27,10,21,18,41,22,21,31,17,15,68,19,38,36,42,52,38,43,38,33,65,29,20,23,22,41,40,31,33,20,16,70,17,38,34,35,50,43,41,39,28,44,30,21,24,24,54,24,23,32,15,12]},{"id":"minor","name":"B minor","type":"music","bpm":90,"duration":10.666666666666666,"credit":"Seth_Makes_Sounds","source":"https://freesound.org/people/Seth_Makes_Sounds/sounds/591327","peaks":[44,15,24,20,15,13,12,14,11,8,56,12,5,4,4,6,5,3,4,3,3,45,16,22,17,16,15,14,10,9,7,56,13,4,4,3,43,43,5,3,3,3,45,26,34,24,15,14,13,12,10,7,58,12,5,7,4,3,3,3,4,3,4,44,23,22,19,15,11,10,9,8,6,57,13,3,3,4,43,43,5,3,4,4]}]
export const catalogue=[
    ...wallpapers.map(([id,name,kind,colors])=>({id,name,type:"background",kind,colors})),
    ...titles.map(([id,name])=>({id,name,type:"motion"})),...recordings
]
// Preserve playback of older projects without showing retired sounds in Assets.
const legacy=[...fx.map(([id,name,duration])=>({id,name,type:"sound",duration})),...music.map(([id,name,bpm])=>({id,name,type:"music",duration:60*32/bpm,bpm}))]
export const findAsset=id=>catalogue.find(x=>x.id===id)||legacy.find(x=>x.id===id)
export function previewScene(item){return {kind:item.id,start:0,end:3.5,x:.62,y:.39,text:({quote:'One line at a time.',title:'New perspective',chapter:'Behind the scenes',stat:'60 fps'})[item.id]||'',number:2,total:4,subtitle:item.id==='stat'?'Frame rate':'',label:''}}
const C=Math.cos,S=Math.sin
function gradient(g,x1,y1,x2,y2,colors){
    const grad=g.createLinearGradient(x1,y1,x2,y2)
    colors.forEach((c,i)=>grad.addColorStop(i/(colors.length-1),c))
    return grad
}
function orb(g,x,y,r,inner,outer){
    const hue=g.createRadialGradient(x,y,0,x,y,r)
    hue.addColorStop(0,inner);hue.addColorStop(.72,outer+'57');hue.addColorStop(1,outer+'00')
    g.fillStyle=hue;g.fillRect(x-r,y-r,r*2,r*2)
}
export function wallpaper(g,w,h,id,t=0){
    const item=findAsset(id)
    if(!item?.colors)return false
    const [a,b,c,d]=item.colors
    const phase=t*Math.PI/6
    g.save()
    g.scale(w/1600,h/1000)
    g.fillStyle=gradient(g,110,0,1200,980,[a,b,c]);g.fillRect(0,0,1600,1000)
    if(item.kind==='silk'){
        orb(g,1250,32,780,d,c)
        for(let i=0;i<5;i++){
            const k=S(phase+i*.68),q=C(phase+i*.52),y=780+i*94+64*k,top=280-180*q+i*45
            g.beginPath();g.moveTo(-100,y-500+i*76)
            g.bezierCurveTo(440-140*q,1420+i*50,710+120*k,top-245,1710,top-130+i*60)
            g.lineTo(1710,1100);g.lineTo(-100,1100);g.closePath()
            g.fillStyle=gradient(g,360+i*225,y-380,640+i*125,y-42,i%2?[d+'bd',c+'c0',a+'93',b+'b0']:[c+'c0',a+'74',b+'ee',c+'b8'])
            g.fill()
            g.lineWidth=2.1;g.strokeStyle=gradient(g,0,120,1580,420,[d+'07',d+'bc',c+'25',d+'a2']);g.stroke()
        }
        orb(g,1550,1040,700,d+'ab',c)
    }else if(item.kind==='vista'){
        const y=435+22*S(phase),x=1070+70*C(phase)
        g.fillStyle=gradient(g,0,0,0,1000,[b,c,d,c,b,a]);g.fillRect(0,0,1600,1000)
        orb(g,x,y,435,d,d);g.fillStyle=d;g.beginPath();g.arc(x,y-57,119,0,Math.PI*2);g.fill()
        for(let j=0;j<6;j++){
            const edge=518+j*80
            g.beginPath();g.moveTo(0,1100)
            for(let i=0;i<=1600;i+=8){
                let yy=edge+S(i*.005+j*2.64)*66+42*C(i*.011+j)+9*S(i*.026+j*5)+13*C(phase+j*.5)
                g.lineTo(i,yy)
            }
            g.lineTo(1600,1100);g.closePath()
            g.fillStyle=gradient(g,0,edge-100,0,edge+120,[j>3?a:b+(j%2?'a1':'6f'),j===5?a:c+'a6']);g.fill()
        }
        orb(g,1500,130,600,c+'68',b)
    }else if(item.kind==='aurora'){
        g.fillStyle=a;g.fillRect(0,0,1600,1000)
        orb(g,1130+S(phase)*210,280,800,b,b)
        orb(g,270,770+S(phase)*180,640,b,b)
        g.globalCompositeOperation='lighter'
        for(let i=0;i<46;i++){
            const k=i/46
            const p=phase+k,top=310+180*S(p)
            g.beginPath();g.moveTo(-120,top+k*340)
            g.bezierCurveTo(530,1220-650*k-150*C(p),977,-200+880*k,1700,460+260*C(p)+64*k)
            g.lineWidth=2+47*k
            g.strokeStyle=gradient(g,0,0,1600,0,[c+'05',c+'0d',d+'07',c+'0d',c+'05']);g.stroke()
        }
        g.globalCompositeOperation='source-over'
        orb(g,1000+260*C(phase),730+146*S(phase),600,c+'82',b)
    }else{
        g.fillStyle=a;g.fillRect(0,0,1600,1000)
        for(let j=-1;j<8;j++){
            const y=j*196-80
            g.beginPath();g.moveTo(-20,y+340)
            g.bezierCurveTo(325,y-233+S(phase+j)*65,1000,y+330+108*C(phase+j*.42),1680,y-145)
            g.lineTo(1680,1600);g.lineTo(-20,1600);g.closePath()
            g.fillStyle=gradient(g,0,0,1600,540,[a,b,d,b,a,c,b,a]);g.fill()
            g.strokeStyle=c+'b0';g.lineWidth=1.3;g.stroke()
            g.save();g.clip()
            g.fillStyle=gradient(g,540,y-30,580,y+208,[a+'00',a+'5b',a+'f5']);g.fillRect(0,0,1600,1000);g.restore()
        }
    }
    g.restore()
    return true
}
