import json,tempfile,subprocess,shutil,threading
from pathlib import Path
from syncroom import WINDOWS
limit=threading.Lock()
def screen(file):
    helper=Path(__file__).with_name('readscreen.swift')
    if not WINDOWS and not shutil.which('swift'): raise ValueError('本机缺少 Swift，可先用口播复盘。')
    if not limit.acquire(False):raise ValueError('已有画面在识别，请稍后再试。')
    try:
        with tempfile.TemporaryDirectory() as tmp:
            r=subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-protocol_whitelist','file,pipe','-i',str(file),'-vf','select=isnan(prev_selected_t)+gte(t-prev_selected_t\\,30),scale=min(1920\\,iw):-2','-fps_mode','vfr','-frames:v','360','-q:v','2',tmp+'/%04d.jpg'],capture_output=True,timeout=600)
            files=sorted(Path(tmp).glob('*.jpg'))
            if not files:raise ValueError('没有可读画面，请检查是否有视频轨。')
            if WINDOWS:
                from windows_ocr import read_boxes
                return [{'t':i*30,'lines':[b['s'] for b in items]} for i,items in enumerate(read_boxes(files))]
            args=['swift',str(helper)]
            res=subprocess.run(args+[str(f) for f in files],capture_output=True,text=True,timeout=720)
            if res.returncode:raise ValueError('Mac 画面识别没有完成。可继续复盘口播。')
            return [{'t':i*30,'lines':json.loads(line)} for i,line in enumerate(res.stdout.splitlines())]
    finally:limit.release()
