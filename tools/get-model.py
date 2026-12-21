"""Install the multilingual model inside Vega without a global Python cache."""
from pathlib import Path
from urllib.request import urlopen, Request
import hashlib, json, sys, time

model = 'Systran/faster-whisper-small'
folder = Path(__file__).resolve().parents[1] / '.runtime' / 'speech'
folder.mkdir(parents=True, exist_ok=True)
def remote(url):
    return urlopen(Request(url, headers={'User-Agent':'Vega-local-model/1'}),timeout=120)
with remote('https://huggingface.co/api/models/'+model+'?blobs=true') as res:
    repo=json.load(res)
files = {f['rfilename']:f for f in repo['siblings']}
for name in ['config.json','tokenizer.json','vocabulary.txt','model.bin']:
    target=folder/name
    spec=files[name]
    if target.exists() and target.stat().st_size == spec['size']:
        with target.open('rb') as data:
            if name!='model.bin' or hashlib.file_digest(data,'sha256').hexdigest()==spec['lfs']['sha256']:
                continue
    tmp=target.with_suffix('.part')
    print('Downloading',name,spec['size'],flush=True)
    for attempt in range(3):
        try:
            url='https://huggingface.co/'+model+'/resolve/'+repo['sha']+'/'+name
            with remote(url) as res, tmp.open('wb') as data:
                sha=hashlib.sha256()
                while chunk:=res.read(1024*1024):
                    data.write(chunk)
                    sha.update(chunk)
            if tmp.stat().st_size!=spec['size'] or ('lfs' in spec and sha.hexdigest()!=spec['lfs']['sha256']):
                raise ValueError('Failed verification')
            tmp.replace(target)
            break
        except Exception as exc:
            if attempt==2: raise
            print('Retrying',name,exc,flush=True)
            time.sleep(2)
print('Ready',repo['sha'],flush=True)
