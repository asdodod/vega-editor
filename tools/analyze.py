"""Local, offline results. Emit one line of JSON per chunk for Vega."""
import argparse
import json
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
RUNTIME = ROOT/'.runtime'
sys.path.insert(0, str(RUNTIME/'py'))
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
os.environ['HF_HUB_OFFLINE']='1'
os.environ['HF_HUB_DISABLE_TELEMETRY']='1'
os.environ['OMP_NUM_THREADS']='4'
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['OPENCV_LOG_LEVEL']='ERROR'
import numpy as np

def send(**data):
    print(json.dumps(data,ensure_ascii=False,separators=(',',':')),flush=True)

def rhythm(source,duration):
    # Spectral changes in 10 ms steps. Keep only a few seconds of PCM at once.
    duration=min(900,duration)
    flux=[]
    bass=[]
    loud=[]
    bands=[]
    previous=np.zeros(257)
    window=np.hanning(512).astype(np.float32)
    with subprocess.Popen(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',source,
            '-t',str(duration),'-vn','-ar','16000','-ac','1','-f','s16le','pipe:1'],
            stdout=subprocess.PIPE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as proc:
        rest=np.zeros(256,dtype=np.float32)
        while True:
            buf=proc.stdout.read(160000)
            if not buf:break
            x=np.concatenate((rest,np.frombuffer(buf,dtype='<i2').astype(np.float32)/32768))
            if len(x)<512:break
            frames=np.lib.stride_tricks.sliding_window_view(x,512)[::160]
            rest=x[len(frames)*160:]
            spectrum=np.abs(np.fft.rfft(frames*window))
            mag=np.log1p(10*spectrum)
            power=spectrum**2
            bands.extend(np.stack([power[:,1:6].sum(1),power[:,6:65].sum(1),power[:,65:].sum(1)],axis=1))
            delta=np.maximum(0,np.diff(mag,axis=0,prepend=previous[None,:]))
            previous=mag[-1]
            flux.extend(delta.mean(axis=1))
            bass.extend(delta[:,1:6].mean(axis=1))
            loud.extend(np.sqrt(np.mean(frames**2,axis=1)))
            send(progress=min(.95,len(flux)/max(1,100*duration)))
    n=len(flux)
    out=dict(bpm=None,beats=[],energy=[],analyzed=round(n/100,2))
    if n<12:return send(rhythm=out,progress=1)
    out['energy']=[round(float(max(row)),4) for row in np.array_split(loud,min(n,120))]
    total=np.array(bands).sum(axis=0)
    out['bandPercent']=np.round(100*total/max(float(total.sum()),1e-9),1).tolist()
    def normalized(v):
        a=np.asarray(v)
        return a/max(.0001,np.sqrt(np.mean(a*a)))
    signal=normalized(flux)+.7*normalized(bass)
    signal=np.maximum(0,signal-np.convolve(signal,np.ones(min(21,n))/min(21,n),'same'))
    if n<150 or np.max(loud)<.001 or signal.max()<.05:return send(rhythm=out,progress=1)
    size=1<<(2*n-1).bit_length()
    spectrum=np.fft.rfft(signal,size)
    ac=np.fft.irfft(abs(spectrum)**2,size)[:n]/max(.00001,np.dot(signal,signal))
    lags=np.arange(31,min(101,n//3+1))
    # Include slower repetitions to refine the tempo between integer lags.
    scores=ac[lags]+.46*ac[2*lags]+.26*ac[np.minimum(3*lags,n-1)]
    lag=int(lags[np.argmax(scores)])
    if scores.max()<.16:return send(rhythm=out,progress=1)
    multiples=[]
    for k in range(1,min(16,(n-4)//lag)+1):
        left=k*lag-min(6,k)
        pos=left+np.argmax(ac[left:k*lag+min(6,k)+1])
        if ac[pos]>.06:multiples.append(pos/k)
    period=float(np.median(multiples)) if multiples else lag
    phase=np.bincount(np.rint(np.arange(n)%period).astype(int),weights=signal)
    start=int(np.argmax(phase))
    if start>period-2:start=0
    out['bpm']=round(6000/period,1)
    beats=[]
    for center in np.arange(start,n,period):
        a,b=max(0,round(center)-6),min(n,round(center)+7)
        hit=int(a+np.argmax(signal[a:b]))
        beats.append([round((hit if signal[hit]>.22 else center)/100,3),round(float(signal[hit]/signal.max()),3)])
    out['beats']=beats
    send(rhythm=out,progress=1)

def transcribe(source,duration,language):
    from faster_whisper import WhisperModel
    model=WhisperModel(str(RUNTIME/'speech'),device='cpu',compute_type='int8',cpu_threads=min(6,max(2,(os.cpu_count() or 4)//2)),local_files_only=True)
    language=None if language=='auto' else language
    detected=language or 'unknown'
    last=0
    # Decode in bounded overlapping windows so an hour-long recording fits in memory.
    chunk=220
    for left in range(0,int(duration)+1,chunk):
        if left>=duration:break
        begin=max(0,left-1.5)
        right=min(duration,left+chunk)
        samples=subprocess.check_output(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-ss',str(begin),'-i',source,'-t',str(right-begin+1.5),'-vn','-ar','16000','-ac','1','-f','s16le','pipe:1'],creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
        if len(samples)<3200:continue
        audio=np.frombuffer(samples,dtype=np.int16).astype(np.float32)/32768.0
        segments,info=model.transcribe(audio,language=language,beam_size=3,word_timestamps=True,condition_on_previous_text=False,
            vad_filter=True,vad_parameters={'min_speech_duration_ms':150,'min_silence_duration_ms':360,'speech_pad_ms':220},
            hallucination_silence_threshold=1.5)
        for segment in segments:
            if segment.no_speech_prob>.78 and segment.avg_logprob<-.7:continue
            if segment.avg_logprob < -1.4:continue
            words=[]
            for w in segment.words or ():
                txt=w.word.strip()
                start,end=begin+w.start,begin+w.end
                mid=(start+end)/2
                if mid<left or mid>=right or not txt or start>=duration:continue
                start=max(last,start)
                end=min(duration,max(start+.025,end))
                if end-start<.015:continue
                words.append([round(start,3),round(end,3),txt[:120],round(w.probability,2)])
                last=end
            if words:
                detected=info.language
                if not language and info.language_probability>.78:language=detected
                send(progress=min(.99,last/duration),words=words)
        send(progress=min(.99,right/duration))
    send(language=detected,progress=1)

def faces(source,duration):
    import cv2
    cv2.setNumThreads(2)
    w,h=480,288
    model=cv2.FaceDetectorYN.create(str(RUNTIME/'yunet.onnx'),'',(w,h),.76,.32,120)
    fps=3 if duration<600 else 1
    vf=f'fps={fps}:start_time=0,scale={w}:{h}:force_original_aspect_ratio=decrease,pad={w}:{h}:(ow-iw)/2:(oh-ih)/2'
    info=json.loads(subprocess.check_output(['ffprobe','-v','error','-protocol_whitelist','file,pipe','-select_streams','V:0','-show_entries','stream=width,height','-of','json',source],creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)))['streams'][0]
    s=min(w/info['width'],h/info['height'])
    W,H=round(info['width']*s),round(info['height']*s)
    count=0
    with subprocess.Popen(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',source,'-vf',vf,'-an','-pix_fmt','bgr24','-f','rawvideo','pipe:1'],stdout=subprocess.PIPE,creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0)) as p:
        prev=None
        while True:
            frame=p.stdout.read(w*h*3)
            if len(frame)!=w*h*3:break
            image=np.frombuffer(frame,dtype=np.uint8).reshape((h,w,3))
            _,seen=model.detect(image)
            boxes=[]
            for row in seen if seen is not None else []:
                x,y,bw,bh=map(float,row[:4])
                cx=(x+bw/2-(w-W)/2)/W
                cy=(y+bh*.42-(h-H)/2)/H
                if 0<=cx<=1 and 0<=cy<=1 and bh/H>.065:
                    boxes.append([round(cx,4),round(cy,4),round(bw/W,4),round(bh/H,4)])
            # Keep all similar-sized faces together. No names, identity or embeddings.
            if boxes:
                biggest=max(a[2]*a[3] for a in boxes)
                main=[a for a in boxes if a[2]*a[3]>=.52*biggest]
                left=min(x-b/2 for x,y,b,c in main)
                right=max(x+b/2 for x,y,b,c in main)
                target=((left+right)/2,sum(a[1] for a in main)/len(main))
                if prev and abs(prev[0]-target[0])<.018 and abs(prev[1]-target[1])<.022:target=prev
                prev=target
                send(point=[round(count/fps,3),round(target[0],4),round(target[1],4),round(right-left,4),len(main)])
            if count%10==0:send(progress=min(.99,count/fps/duration))
            count+=1
        if p.wait()!=0:raise ValueError('Video decoding failed')
    send(progress=1)
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('task',choices=['speech','faces','rhythm'])
    parser.add_argument('source')
    parser.add_argument('duration',type=float)
    parser.add_argument('language',nargs='?',default='auto')
    args=parser.parse_args()
    if args.task=='speech':transcribe(args.source,args.duration,args.language)
    elif args.task=='rhythm':rhythm(args.source,args.duration)
    else:faces(args.source,args.duration)

