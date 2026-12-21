// Use the saved theme before the editor modules load.
;(()=>{
    let theme
    try{theme=JSON.parse(localStorage.vega||'{}').theme}catch{}
    const dark=theme==='dark'||(theme!=='light'&&matchMedia('(prefers-color-scheme:dark)').matches)
    document.documentElement.dataset.theme=dark?'dark':'light'
    const retry=setTimeout(()=>{
        const button=document.getElementById('launchRetry')
        if(button){button.hidden=false;button.onclick=()=>location.reload()}
    },10000)
    window.addEventListener('vega-loaded',()=>{
        clearTimeout(retry)
        const cover=document.getElementById('launch')
        if(!cover)return
        cover.style.pointerEvents='none'
        if(matchMedia('(prefers-reduced-motion:reduce)').matches)return cover.remove()
        const fade=cover.animate([{opacity:1},{opacity:0}],{duration:190,easing:'ease-out',fill:'forwards'})
        fade.onfinish=fade.oncancel=()=>cover.remove()
    },{once:true})
})()
