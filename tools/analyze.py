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
    parser.add_argument('task',choices=['speech','faces'])
    parser.add_argument('source')
    parser.add_argument('duration',type=float)
    parser.add_argument('language',nargs='?',default='auto')
    args=parser.parse_args()
    if args.task=='speech':transcribe(args.source,args.duration,args.language)
    else:faces(args.source,args.duration)

