"""Local Apple Silicon speech transcription. Audio and captions stay on the Mac."""
import argparse, os, pathlib, subprocess, shutil, tempfile, sys
os.environ['HF_HUB_OFFLINE']='1'
os.environ['HF_HUB_DISABLE_TELEMETRY']='1'
from opencc import OpenCC
import mandarin
import numpy as np

def stamp(sec):
    n=round(sec*1000)
    return f'{n//3600000:02d}:{n//60000%60:02d}:{n//1000%60:02d},{n%1000:03d}'

def main():
    ap=argparse.ArgumentParser(description='本机中文转写，输出 SRT')
    ap.add_argument('media',type=pathlib.Path)
    ap.add_argument('--terms',default='',help='商品、品牌等专有名词')
    ap.add_argument('--model',type=pathlib.Path)
    args=ap.parse_args()
    media=args.media.expanduser().resolve(strict=True)
    folder=pathlib.Path.home()/'.cache/huggingface/hub/models--mlx-community--whisper-large-v3-turbo-q4/snapshots'
    model=args.model or next((p.parent for p in folder.glob('*/weights.npz') if p.is_file()),None)
    if (args.model or not mandarin.available()) and (not model or not model.is_dir()):sys.exit('未找到本地 mlx-community/whisper-large-v3-turbo-q4 权重。请安装后重试。')
    if not shutil.which('ffmpeg'):sys.exit('请安装 FFmpeg 后重试。')
    local=mandarin.engine() if mandarin.available() and not args.model else None
    if not local:import mlx_whisper
    cc=OpenCC('t2s')
    dest=media.with_suffix('.srt')
    i=1
    while dest.exists():
        dest=media.with_name(f'{media.stem}-转写{i}.srt')
        i+=1
    with tempfile.TemporaryDirectory() as tmp:
        print('正在抽取音轨并分段，临时音频将在转写结束后清除。',flush=True)
        subprocess.run(['ffmpeg','-nostdin','-v','error','-protocol_whitelist','file,pipe','-i',str(media),'-map','0:a:0','-ac','1','-ar','16000','-af','aresample=async=1:first_pts=0','-c:a','pcm_s16le','-f','segment','-segment_time','300','-reset_timestamps','1',tmp+'/%06d.wav'],check=True)
        paths=sorted(pathlib.Path(tmp).glob('*.wav'))
        entries=[];offset=0.
        import wave
        for j,p in enumerate(paths):
            with wave.open(str(p)) as wav:
                duration=wav.getnframes()/wav.getframerate()
                pcm=np.frombuffer(wav.readframes(wav.getnframes()),dtype='<i2').astype(np.float32)
            def audible(a,b):
                part=pcm[max(0,int(a*16000)):int(b*16000)]
                if not len(part):return False
                energy=np.add.reduceat(part*part,np.arange(0,len(part),1600))
                return np.count_nonzero(energy>1600*36*36)>=2
            if not audible(0,duration):
                offset+=duration
                continue
            print(f'转写音轨 {j+1}/{len(paths)}',flush=True)
            result=mandarin.decode(pcm,local) if local else mlx_whisper.transcribe(str(p),path_or_hf_repo=str(model),language='zh',initial_prompt='以下是普通话直播。'+args.terms,condition_on_previous_text=False,verbose=None)
            for s in result['segments']:
                line=cc.convert(s['text'].strip())
                start=max(0,s['start']);end=min(duration,s['end'])
                if not line or end-start<0.1 or not audible(start,end) or s.get('no_speech_prob',0)>.85:continue
                entries.append(f'{len(entries)+1}\n{stamp(offset+start)} --> {stamp(offset+end)}\n{line}\n\n')
            offset+=duration
    if not entries:sys.exit('未识别到可用语音，请检查录音。')
    with dest.open('x',encoding='utf-8') as f:f.writelines(entries)
    print(f'生成 {len(entries)} 段字幕，导入前请核对价格、品名和时间。\n{dest}')
if __name__=='__main__':main()
