"""Offline word alignment and independent short-window checks of an approved edit."""
import json
import os
from pathlib import Path
import subprocess
import sys
ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / '.runtime' / 'py'))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
os.environ.update(HF_HUB_OFFLINE='1', HF_HUB_DISABLE_TELEMETRY='1', OMP_NUM_THREADS='4', OPENBLAS_NUM_THREADS='1')
import numpy as np
from faster_whisper import WhisperModel

source, language, plan = sys.argv[1:]
spans = json.loads(Path(plan).read_text(encoding='utf8'))
model = WhisperModel(str(ROOT/'.runtime'/'speech'),device='cpu',compute_type='int8',
                     cpu_threads=min(6,max(2,(os.cpu_count() or 4)//2)),local_files_only=True)
def send(**data):
    print(json.dumps(data,ensure_ascii=False,separators=(',',':')),flush=True)
def transcribe(start,end):
    cmd=['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-ss',str(max(0,start)),'-i',source,'-t',str(end-start),'-vn','-ac','1','-ar','16000','-f','s16le','pipe:1']
    raw=subprocess.check_output(cmd,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
    samples=np.frombuffer(raw,dtype=np.int16).astype(np.float32)/32768
    if len(samples)<1200:return []
    result=[]
    segments,_=model.transcribe(samples,language=None if language=='auto' else language,beam_size=3,
                                 word_timestamps=True,condition_on_previous_text=False,vad_filter=False)
    for seg in segments:
        if seg.no_speech_prob>.78 and seg.avg_logprob<-.7:continue
        if seg.avg_logprob < -1.45:continue
        for word in seg.words or []:
            t=word.word.strip()
            a,b=start+word.start,min(end,start+word.end)
            if t and b>a:result.append([round(a,3),round(b,3),t[:120]])
    return result

d=spans['duration']
part=105
for at in range(0,int(d)+1,part):
    if at>=d:break
    end=min(d,at+part)
    text=transcribe(max(0,at-1.35),min(d,end+1.35))
    send(words=[w for w in text if at<=(w[0]+w[1])/2<end],progress=.55*end/d)
checks=spans['excerpts']
for i,(a,b) in enumerate(checks):
    words=transcribe(a,b)
    send(excerpt={'start':a,'end':b,'text':' '.join(w[2] for w in words)},progress=.55+.45*(i+1)/len(checks))
send(progress=1)
