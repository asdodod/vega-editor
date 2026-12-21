// e.code keeps the same physical keys on English, Russian and Ukrainian layouts.
const entries=[
    ['Edit','Split selection','Ctrl+B','split','S'],
    ['Edit','Split all tracks','Ctrl+Shift+B','splitAll'],
    ['Edit','Trim left to playhead','Q','trimLeft'],
    ['Edit','Trim right to playhead','W','trimRight'],
    ['Edit','Select tool','A','select'],
    ['Edit','Blade tool','B','blade'],
    ['Edit','Snap audio clips','N','snap'],
    ['Edit','Remove selection','Delete','remove','Backspace'],
    ['Edit','Undo','Ctrl+Z','undo'],
    ['Edit','Redo','Ctrl+Shift+Z','redo','Ctrl+Y'],
    ['Edit','Copy layer or audio','Ctrl+C','copy'],
    ['Edit','Cut layer or audio','Ctrl+X','cut'],
    ['Edit','Paste layer or audio','Ctrl+V','paste'],
    ['Edit','Duplicate layer or audio','Ctrl+D','duplicate'],
    ['Edit','Mute selected track','V','muteTrack'],
    ['Playback','Play or pause','Space','play'],
    ['Playback','Shuttle backwards','J','reverse'],
    ['Playback','Stop','K','pause'],
    ['Playback','Play forward','L','forward'],
    ['Playback','Previous frame','ArrowLeft','back'],
    ['Playback','Next frame','ArrowRight','next'],
    ['Playback','Back five seconds','Shift+ArrowLeft','jumpBack'],
    ['Playback','Forward five seconds','Shift+ArrowRight','jumpNext'],
    ['Playback','Previous cut','ArrowUp','prevCut'],
    ['Playback','Next cut','ArrowDown','nextCut'],
    ['Playback','Start of timeline','Home','start'],
    ['Playback','End of timeline','End','end'],
    ['Playback','Full screen','Ctrl+Shift+F','full','Ctrl+F'],
    ['Playback','Timeline zoom in','Ctrl+=','in','Ctrl+Shift+='],
    ['Playback','Timeline zoom out','Ctrl+-','out'],
    ['Playback','Fit timeline','Ctrl+0','fit'],
    ['Project','Back to projects','Alt+ArrowLeft','projects'],
    ['Project','Import media','Ctrl+I','import'],
    ['Project','Import audio','Ctrl+Shift+I','importAudio'],
    ['Project','Save project','Ctrl+S','save'],
    ['Project','Export MP4','Ctrl+E','export'],
    ['Project','Add text','T','text'],
    ['Project','Choose a zoom point','Z','zoom'],
    ['Project','Keyboard shortcuts','Shift+/','keys','F1'],
    ['Project','Deselect','Escape','clear']
]
const keys={Equal:'=',Minus:'-',NumpadAdd:'=',NumpadSubtract:'-',Slash:'/'}
function chord(e){
    return (e.ctrlKey||e.metaKey?'Ctrl+':'')+(e.altKey?'Alt+':'')+(e.shiftKey?'Shift+':'')+(keys[e.code]||e.code.replace(/^(Key|Digit)/,''))
}
const display=s=>s.split('+').map(k=>'<kbd>'+({'=':'+',ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓',Escape:'Esc'}[k]||k)+'</kbd>').join('')
const repeatable=new Set(['back','next','jumpBack','jumpNext','prevCut','nextCut','in','out'])
export function bindShortcuts(ui){
    const {$,popup,pause,enabled,act}=ui
    function show(){
        pause()
        popup('Keyboard shortcuts','<input type="search" placeholder="Find a command or key" aria-label="Search shortcuts" id="keyFind"><div id="keyList"></div>')
        $('dialog').className='keyboardHelp'
        const filter=$('keyFind')
        filter.oninput=()=>{
            const q=filter.value.trim().toLowerCase().replace(/\s/g,'')
            $('keyList').innerHTML=['Edit','Playback','Project'].map(group=>{
                const rows=entries.filter(([g,label,k,,alt])=>g===group&&[label,k,alt||''].some(s=>s.toLowerCase().replace(/\s/g,'').includes(q)))
                return rows.length?'<section><h3>'+group+'</h3>'+rows.map(([,name,key,,alt])=>'<div class="line"><span>'+name+'</span><div>'+display(key)+(alt?' <small>or</small> '+display(alt):'')+'</div></div>').join('')+'</section>':''
            }).join('')||'<p>No matching command.</p>'
        }
        filter.oninput();filter.focus()
    }
    $('shortcuts').onclick=show
    window.addEventListener('keydown',e=>{
        if(e.isComposing||e.defaultPrevented||!enabled()||e.target.isContentEditable||
           e.target.closest('textarea,select,input:not([type=range]):not([type=checkbox]),[role=textbox],[contenteditable]'))return
        const combo=chord(e)
        const entry=entries.find(([, ,k, ,alt])=>k===combo||alt===combo)
        if(!entry)return
        const action=entry[3]
        if(action!=='projects'&&e.target.matches('input[type=range]')&&/^(Arrow|End|Home)/.test(e.code))return
        if(e.code==='Space'&&e.target.matches('input[type=checkbox]'))return
        if(action==='paste'&&!ui.canPaste())return
        if((action==='copy'||action==='cut')&&window.getSelection()?.toString())return
        e.preventDefault()
        if(e.repeat&&!repeatable.has(action))return
        if(action==='keys')show()
        else act(action)
    })
}
