from pathlib import Path
import os, re, numpy as np
root=Path(os.environ.get('YING_MODELS',Path(__file__).resolve().parents[2]/'work'/'fix'))
def available():
    return (root/'model.int8.onnx').exists() and (root/'tokens.txt').exists()
def engine():
    from silero_vad import load_silero_vad
    import sherpa_onnx
    return load_silero_vad(),sherpa_onnx.OfflineRecognizer.from_sense_voice(model=str(root/'model.int8.onnx'),tokens=str(root/'tokens.txt'),num_threads=4,language='zh',use_itn=True)
def decode(pcm,models):
    import torch
    from silero_vad import get_speech_timestamps
    m,rec=models
    audio=pcm/32768
    ranges=get_speech_timestamps(torch.tensor(audio),m,threshold=.41,min_silence_duration_ms=650,speech_pad_ms=220,max_speech_duration_s=14)
    out=[]
    for r in ranges:
        a,b=r['start'],r['end']
        x=rec.create_stream()
        x.accept_waveform(16000,audio[a:b])
        rec.decode_stream(x)
        line=re.sub(r'<\|.*?\|>','',x.result.text).strip()
        if not re.search(r'[一-龥A-Za-z0-9]',line) or re.search(r'(.{1,6})\1{5,}',line):continue
        out.append(dict(start=a/16000,end=b/16000,text=line))
    return {'segments':out}
