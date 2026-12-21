import {clamp,lengthOf,dimensions,clockAt} from './web/engine.mjs'
import {createEffect} from './web/effects.mjs'
const round=n=>+n.toFixed(4)
const zoom=/zoom(?:\s*in)?|punch[- ]?in|зум|прибли[жзь]|приблиз|увелич|наезд/iu
const highlight=/high\s*light|spotlight|подсвет|выдел|хайлайт|обвед/iu
const input=/\b(?:typing|typed|address bar|search (?:bar|query)|input field|what i type)\b|адресн|строк[ауе]\s+(?:ввода|поиска)|мой запрос|вво[жд]|печатал|наби[рв]|набрал/iu
const response=/\b(?:ai(?:'s)?\s+(?:answer|response|reply)|(?:answer|response|reply)\s+(?:from|by)\s+(?:the )?(?:ai|assistant|model)|(?:zoom|focus|highlight|then)\s+(?:(?:in|on|into|to|the|its|ai)\s+){0,4}(?:answer|response|reply|result))\b|(?:приблизь|зум|увеличь|подсвети|выдели|потом|затем)\s+(?:на\s+)?(?:его\s+)?(?:ответ|результат)(?![а-яё])|ответ\s+(?:нейросети|астры|ии|бота|модели)/iu
const clearing=/clear|delete|remove|reset|start over|сброс|очист|убер|удал|с нуля/iu
const deny=/\b(?:don['’]?t|without|do not|never|why|how do i|explain)\b|почему|как (?:сделать|мне)|не (?:нужно|надо|делай|добавляй|приближай|увеличивай)|без (?:зум|увелич|приближ|подсвет)/iu
const matching=(reg,kind,t)=>reg.filter(s=>s.kind===kind).sort((a,b)=>Math.abs(a.at-t)-Math.abs(b.at-t))[0]

// A generic shape is in output space. Bind an explicitly requested text focus
// to the measured source box, even if the proposal used a fixed canvas shape.
export function focusPlan(plan,request,info={},playhead=0){
    const regions=info?.regions||[]
    const asksZoom=zoom.test(request),asksHighlight=highlight.test(request)
    const remove=clearing.test(request)
    let ops=Array.isArray(plan.operations)?plan.operations.slice(0,100):[]
    if(!remove&&asksZoom){
        ops=ops.filter(s=>s.action!=='clear_zooms')
        if(!ops.some(s=>['zoom','focus','highlight'].includes(s.action)))
            ops=ops.filter(s=>s.action!=='remove_effect')
    }
    const keep={...plan,operations:ops}
    if(!regions.length||!asksZoom&&!asksHighlight||deny.test(request)||remove)return keep
    // Explicit time selections, shapes and quotations are more specific than
    // a detected input field. Never redirect them using a generic word.
    if(/\d+:\d+|(?:from|с)\s*\d+(?:[.,]\d+)?\s*(?:s|to|до|сек)|\b(?:shape|logo|icon|star|circle|face|webcam)\b|иконк|логотип|звезд|звёзд|фигур|вебк/iu.test(request))return keep
    const targets=[]
    if(input.test(request))targets.push(matching(regions,'typing',playhead))
    if(response.test(request))targets.push(matching(regions,'answer',playhead))
    if(!targets.length||targets.some(x=>!x))return keep
    const assisted=ops.filter(s=>!['focus','zoom','highlight'].includes(s.action)&&
        !(s.action==='effect'&&/spotlight|highlight|typing focus|input focus|answer focus|подсвет/i.test(s.text)))
    const action=asksZoom?asksHighlight?'focus':'zoom':'highlight'
    for(const reg of targets){
        const proposed=ops.find(s=>s.text===reg.id&&['zoom','highlight','focus'].includes(s.action))
        assisted.push({action,text:reg.id,start:reg.start,end:reg.end,
            value:/\d(?:[.,]\d+)?[xх×]/i.test(request)?proposed?.value:0,color:proposed?.color})
    }
    const ru=/[а-яё]/iu.test(request)
    const noun=targets.length===2?(ru?'строку ввода и ответ':'the typed text and response'):targets[0].kind==='answer'?(ru?'ответ':'the response'):(ru?'поле ввода':'the input field')
    const verb=ru?(asksZoom?asksHighlight?'Приблизил и выделил':'Приблизил':'Выделил'):(asksZoom?asksHighlight?'Zoomed in on and highlighted':'Zoomed in on':'Highlighted')
    const keepAnswer=ops.some(s=>!['zoom','focus','highlight','effect','clear_zooms'].includes(s.action))||
        /https?:\/\/|search|explain|поищи|проверь|объясни/iu.test(plan.reply||'')
    return {...plan,reply:keepAnswer&&plan.reply?plan.reply:verb+' '+noun+'.',operations:assisted}
}

export function putZoom(o,range,added){
    let [a,b]=range
    // A second instruction in the same reply must not erase the first.
    for(const z of added){
        if(z[1]<=a||b<=z[0])continue
        if(a>=z[0]&&b>z[1]&&a-z[0]>.32){
            const boundary=(a+z[1])/2
            z[1]=boundary;a=boundary
        }else if(a<z[0]&&b<=z[1]&&z[1]-b>.32){
            const boundary=(b+z[0])/2
            z[0]=boundary;b=boundary
        }else return false
    }
    if(b-a<.12)return false
    range[0]=a;range[1]=b
    o.zooms=o.zooms.filter(z=>z[1]<=a||z[0]>=b)
    o.zooms.push(range);added.push(range)
    o.zooms.sort((x,y)=>x[0]-y[0])
    return true
}
export function applyRegion(m,o,reg,op,ranges,added){
    if(!reg||m.blank||!ranges.length||o.short&&['steps','stream'].includes(o.short.id))return null
    const {x,y,w,h,kind}=reg
    if(![x,y,w,h].every(n=>Number.isFinite(n)&&n>=0&&n<=1)||w<.005||h<.005)return null
    const [width,height]=dimensions(m,o,900)
    const fit=(o.fit==='cover'?Math.max:Math.min)(width/m.w,height/m.h)*(1-o.pad*.02)
    const cap=Math.min(3,.83*width/(w*m.w*fit),.74*height/(h*m.h*fit))
    const scale=round(clamp(Math.min(op.value>=1.05?op.value:kind==='typing'?3:kind==='answer'?2.18:2.35,cap),1.05,3))
    const color=/^#[\da-f]{6}$/i.test(op.color)&&!/^#ffffff$/i.test(op.color)?op.color:'#ffdb65'
    const label=kind==='typing'?'Typing':kind==='answer'?'Answer':'Text'
    let at
    for(const [a,b] of ranges){
        if(b-a<.12)continue
        if(op.action!=='highlight'&&!putZoom(o,[a,b,x,y,scale,'manual',false,kind==='typing'?'typing':'focus'],added))continue
        if(op.action!=='zoom'){
            const enter=Math.min(.25,.28/(b-a)),exit=Math.min(.23,.2/(b-a))
            const keys=[{t:0,opacity:0},{t:enter,opacity:1},{t:1-exit,opacity:1},{t:1,opacity:0}]
            const shape={w,h,shape:'rect',radius:kind==='typing'?.25:.08,keys}
            const fx=createEffect(o,{name:label+' focus',x,y,size:100,space:'source',nodes:[
                {...shape,kind:'spotlight',fill:'#05091465'},
                {...shape,kind:'shape',fill:color+'12',outline:color,stroke:2.4,shadow:5}
            ]},a,b)
            o.effects=[...(o.effects||[]).filter(e=>e.end<=a||e.start>=b||
                !(e.space==='source'&&e.name===fx.name||/^(typing|answer|input|text) (focus|highlight)$/i.test(e.name)&&e.nodes.some(n=>n.kind==='spotlight'))),fx]
        }
        const best=kind==='typing'?Math.max(a+(b-a)*.6,b-.5):a+Math.min((b-a)*.5,1.05)
        at??=Math.min(lengthOf(o.cuts),clockAt(o.cuts,best))
    }
    return at===undefined?null:{name:label,at:round(at)}
}
