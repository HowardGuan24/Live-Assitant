"""映场主播版。仅监听本机，媒体保存在用户本地，按所选方式复盘。"""
import os,json,time,re,secrets,threading,subprocess,sys,shutil,webbrowser
from pathlib import Path
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from urllib.parse import urlsplit
import providers
from coach import review,screenshot,review_selected
from ocr import screen
from syncroom import WINDOWS,synchronize,interaction_source,read_live_frame

ROOT=Path(__file__).resolve().parent
BASE=ROOT.parent
STORE=Path(os.environ.get('YING_DATA',BASE/'我的直播'))
PORT=int(os.environ.get('YING_PORT',17863))
HOST='127.0.0.1:'+str(PORT)
URL='http://'+HOST
guard=threading.RLock()
tasks=set()
gpu=threading.Semaphore(1)
def save(folder,obj):
    with guard:
        tmp=folder/'state.part'
        tmp.write_text(json.dumps(obj,ensure_ascii=False))
        tmp.replace(folder/'复盘.json')
def get(folder):
    with guard:return json.loads((folder/'复盘.json').read_text())
def update(folder,**fields):
    with guard:save(folder,dict(get(folder),**fields))
def folder_for(s):
    if not re.fullmatch(r'[0-9]{8}-[0-9]{6}-[a-f0-9]{12}',s): raise ValueError('场次无效')
    return STORE/s
def start(folder,kind,job):
    if folder in tasks:raise ValueError('这场正在处理，请稍等。')
    tasks.add(folder)
    update(folder,state=kind,error='')
    def worker():
        try:job()
        except Exception as e:
            msg=str(e) if type(e) is ValueError else '处理失败，请检查文件或网络。原始内容仍保留在本机。'
            update(folder,state='ready' if kind in ('thinking','syncing') else 'failed',error=msg)
        finally:
            with guard:tasks.discard(folder)
    threading.Thread(target=worker,daemon=True).start()

def transcribe(folder):
    with gpu:
        d=get(folder)
        file=folder/d['file']
        if file.stat().st_size<300: raise ValueError('没有录到声音。请检查麦克风后重新试播。')
        if d['mode'] in ('mic','tab','window') and file.name.startswith('原始'):
            output=folder/('口播.m4a' if d['mode']=='mic' else '回放.webm')
            opts=['-vn','-c:a','aac','-b:a','112k'] if d['mode']=='mic' else ['-c','copy']
            r=subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-protocol_whitelist','file,pipe','-i',str(file),*opts,str(output)],capture_output=True,timeout=600)
            if not r.returncode and output.is_file() and output.stat().st_size>500:
                file=output
                update(folder,file=file.name)
        r=subprocess.run([sys.executable,str(BASE/'转写助手/transcribe.py'),str(file)],capture_output=True,text=True,timeout=7200)
        if r.returncode:
            if '未识别到' in r.stdout+r.stderr:raise ValueError('没有识别出清晰话术。回放核对一下音量，也可以手动粘贴话术。')
            raise ValueError('未能转写。请检查音轨和本机转写环境，也可以直接粘贴话术。')
        lines=[]
        for block in Path(r.stdout.strip().splitlines()[-1]).read_text().strip().split('\n\n'):
            _,t,words=block.split('\n',2)
            a,b=t.split(' --> ')
            h,m,s=a.split(':')
            lines.append(dict(id=len(lines)+1,t=int(h)*3600+int(m)*60+float(s.replace(',','.')),text=words.strip()))
        update(folder,lines=lines)
def generate(folder):
    d=get(folder)
    if not d['lines'] and not d['signals']:
        update(folder,state='failed',error='未检出清晰语音。')
        return
    update(folder,state='thinking',progress='')
    payload=dict(lines=d['lines'],signals=d['signals'],synthetic=bool(d.get('synthetic')))
    try:
        if not any(s.get('aligned') and s.get('flow') for s in payload['signals']) and len(json.dumps(payload,ensure_ascii=False))>165000:
            raise ValueError('本场内容超出单次分析长度。')
        if providers.selected()=='manual':
            update(folder,state='ready',error='',result=None)
            return
        result=review(payload)
        update(folder,state='ready',result=result,error='')
    except Exception as e:
        update(folder,state='ready',error=str(e) if isinstance(e,ValueError) else '当前 AI 暂不可用，可切换复盘方式。')

def rehearsal(folder):
    d=get(folder)
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(folder/d['file'])],text=True,timeout=15))
    samples=[(58,6),(7,32),(10,4)]
    rows=[]
    on=20
    for i,(a,b) in enumerate(samples):
        if i*30>=duration:break
        rows.append(dict(t=i*30,sec=i*30,a=a,b=b,on=on))
        on+=a-b
    events=[dict(t=t,msg=msg) for t,msg in [(4,'刚进来，讲的什么？'),(9,'能演示一下吗'),(14,'看到了！'),(19,'细节能再看一遍吗'),(24,'平时怎么用'),(28,'这个挺实用'),(42,'想直接看效果'),(56,'多少钱？'),(67,'都包含什么'),(77,'有其他颜色吗'),(83,'怎么买')] if t<duration]
    update(folder,signals=[dict(step=30,simulated=True,text='试播演练 · 模拟观众和弹幕',flow=rows,aligned=dict(start=0,end=duration,events=events))])

def finish_recording(folder,auto,douyin):
    try:transcribe(folder)
    except ValueError as exc:
        if not (auto and douyin and '未识别到' in str(exc)):raise
    if not auto:
        update(folder,state='ready')
        return
    if get(folder).get('practice'):
        rehearsal(folder)
    elif WINDOWS or get(folder).get('platform') in ('bili','wx'):
        d=get(folder)
        if d['mode'] in ('window','tab','file') and Path(d['file']).suffix.lower() in ('.webm','.mov','.mp4','.mkv'):
            update(folder,state='syncing',progress='正在识别弹幕和在线人数。')
            try:
                source=interaction_source(folder/d['file'],d.get('onlineReadings'))
                if source:
                    source['simulated']=bool(d.get('synthetic'))
                    update(folder,signals=[source])
                else:update(folder,chatNotice='未识别到弹幕，仅分析主播发言。')
            except Exception:update(folder,chatNotice='弹幕识别未完成，仅分析主播发言。')
    elif douyin:
        update(folder,state='syncing',progress='正在读取直播伴侣，请暂时不要移动鼠标。')
        try:
            source=synchronize(folder,get(folder),lambda msg:update(folder,progress=msg))
            update(folder,signals=[source])
        except Exception:
            update(folder,syncMissed=True)
    generate(folder)

def aligned_import(folder,d,rows):
    """Add recording-relative traffic without replacing OCR messages."""
    if not isinstance(rows,list) or not 2<=len(rows)<=2880:raise ValueError('至少两行，最多 2880 行。')
    step=rows[1].get('t')
    if step not in (30,60):raise ValueError('请按 30 秒或 60 秒导入。')
    flow=[]
    for i,r in enumerate(rows):
        fields={k:r.get(k) for k in ('a','b','on')}
        if r.get('t')!=i*step or any(type(v) is not int or v<0 for k,v in fields.items() if k!='on' or v is not None):
            raise ValueError('请核对相对时间和进出人数。')
        if fields['on'] is not None and fields['on']+fields['a']<fields['b']:raise ValueError('离开人数超过期初在线和进入人数之和。')
        flow.append(dict(t=i*step,**fields))
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(folder/d['file'])],text=True,timeout=15))
    if not (len(rows)-1)*step<duration<=len(rows)*step+1:
        raise ValueError('流量表与录像时长不符，请从录制起点开始覆盖整场。')
    events=next((s['aligned']['events'] for s in d['signals'] if s.get('aligned')),[])
    return dict(step=step,flow=flow,relative=True,text='导入流量表，按录制起点对齐。',aligned=dict(start=0,end=duration,events=events))

def asr_ok():
    import importlib.util
    model=Path(os.environ.get('YING_MODELS',BASE.parent/'work'/'fix'))
    if all((model/f).is_file() for f in ('model.int8.onnx','tokens.txt')):
        return bool(shutil.which('ffmpeg') and shutil.which('ffprobe') and all(importlib.util.find_spec(k) for k in ('numpy','sherpa_onnx','silero_vad','torch','opencc')))
    return bool(importlib.util.find_spec("mlx_whisper") and importlib.util.find_spec("opencc") and shutil.which('ffmpeg') and any(Path.home().glob('.cache/huggingface/hub/models--mlx-community--whisper-large-v3-turbo-q4/snapshots/*/weights.npz')))

class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def answer(self,data,mime='application/json',code=200):
        if type(data)!=bytes:data=json.dumps(data,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime)
        self.send_header('Content-Length',str(len(data)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('X-Content-Type-Options','nosniff')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Cross-Origin-Resource-Policy','same-origin')
        self.send_header('Content-Security-Policy',"default-src 'self'; object-src 'none'; frame-ancestors 'none'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data:; base-uri 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(data)
    def do_GET(self):
        if self.headers.get('Host')!=HOST:return self.answer({},code=403)
        p=urlsplit(self.path).path
        if p=='/favicon.ico':return self.answer(b'',code=204)
        if p=='/health':return self.answer({'name':'yingchang-live-v2'})
        if p in ('/','/studio.js','/engine.js','/studio.css','/clock.html','/clock.js','/report.js'):
            f=ROOT/('index.html' if p=='/' else p[1:])
            content=f.read_bytes()
            if WINDOWS and p=='/':
                content=content.replace(b'<html ',b'<html data-windows="1" ').decode('utf-8').replace('Mac','电脑').replace('下播后保留直播伴侣复盘页，映场会自动同步抖音数据。','下播后可在报告中导入流量表，按开播时间对齐。').encode('utf-8')
            return self.answer(content,{'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css'}[f.suffix])
        if p.startswith('/play/') and self.headers.get('Sec-Fetch-Site','same-origin') in ('same-origin','none'):
            try:
                folder=folder_for(p[6:]);f=folder/get(folder)['file'];size=f.stat().st_size
                match=re.fullmatch(r'bytes=(\d+)-(\d*)',self.headers.get('Range',''))
                a,b=(int(match[1]),min(size-1,int(match[2] or size-1))) if match else (0,size-1)
                if a>b:return self.answer({},code=416)
                self.send_response(206 if match else 200)
                import mimetypes
                self.send_header('Content-Type',mimetypes.guess_type(f.name)[0] or 'application/octet-stream')
                self.send_header('Cache-Control','no-store')
                self.send_header('Accept-Ranges','bytes')
                self.send_header('Content-Length',str(b-a+1))
                if match:self.send_header('Content-Range',f'bytes {a}-{b}/{size}')
                self.end_headers()
                with f.open('rb') as stream:
                    stream.seek(a)
                    while a<=b:
                        chunk=stream.read(min(262144,b-a+1))
                        if not chunk:break
                        self.wfile.write(chunk);a+=len(chunk)
                return
            except (BrokenPipeError,ConnectionResetError):return
            except Exception:return self.answer({},code=404)
        return self.answer({},code=404)
    def do_POST(self):
        if self.headers.get('Host')!=HOST or self.headers.get('Origin')!=URL or self.headers.get('X-YC')!='studio':return self.answer({},code=403)
        try:
            n=int(self.headers.get('Content-Length',0))
            if not 0<n<=32*1024*1024:raise ValueError('单次数据过大。')
            data=self.rfile.read(n)
            op=self.path.strip('/').split('/')
            if op[0]=='append':
                with guard:
                    folder=folder_for(op[1]);d=get(folder)
                    if d['state']!='recording':raise ValueError('录制已结束')
                    with (folder/d['file']).open('ab') as f:f.write(data)
                    return self.answer({'bytes':n})
            if op[0]=='online':
                folder=folder_for(op[1])
                ms=int(op[2])
                if not 0<=ms<86400000 or n>4000000 or not data.startswith(b'\x89PNG\r\n\x1a\n'):raise ValueError('采样无效。')
                d=get(folder)
                if d.get('platform')!='bili' or d['state']!='recording':raise ValueError('未在录制 B 站窗口。')
                value=read_live_frame(data)
                if value is not None:
                    with guard:
                        d=get(folder)
                        if d['state']=='recording':
                            samples=d.setdefault('onlineReadings',[])
                            if not samples or int(samples[-1]['t']//30)<ms//30000:
                                samples.append(dict(t=ms/1000,on=value))
                                save(folder,d)
                return self.answer(dict(on=value))
            if op[0]=='chart':return self.answer(screenshot(data))
            arg=json.loads(data)
            if op[0]=='provider':
                with guard:
                    if tasks:raise ValueError('请等待当前任务完成。')
                    providers.choose(arg['key'])
                return self.answer({})
            if op[0]=='exchange':
                folder=folder_for(arg['id'])
                with guard:
                    d=get(folder)
                    if d['state']!='ready' or folder in tasks:raise ValueError('请等待本场处理完成。')
                    starts=arg.get('starts',[])
                    if starts and (len(starts)>6 or any(str(t) not in d.get('picked',{}) for t in starts)):
                        raise ValueError('请重新选择片段。')
                    class TaskReady(Exception):pass
                    def exchange(body,form,instruction):
                        if 'answer' not in arg:
                            raise TaskReady(providers.request_text(body,form,instruction))
                        result=providers.parse(arg['answer'],form)
                        for x in result.get('choices',[]):
                            if not any(w['index']==x['index'] and any(l['id']==x['id'] for l in w['words']) for w in body['windows']):
                                raise ValueError('片段或发言编号不属于本场，请重新核对。')
                        return result
                    try:
                        if starts:result=review_selected(d,starts,exchange)
                        else:result=review(d,exchange)
                    except TaskReady as task:return self.answer(dict(prompt=str(task)))
                    if starts:
                        for key,note in result.items():d['picked'][key]['note']=note
                    else:d.update(result=result,error='')
                    save(folder,d)
                    return self.answer(dict(session=d))
            if op[0] in ('pick','picked_notes'):
                folder=folder_for(arg['id'])
                with guard:
                    d=get(folder)
                    if d['state']!='ready' or folder in tasks:raise ValueError('请等待本场复盘完成。')
                    picked=d.setdefault('picked',{})
                    if op[0]=='pick':
                        for t in arg.get('remove',[]):picked.pop(str(t),None)
                        for pair in arg.get('add',[]):
                            t,end=pair
                            if not all(type(x) in (int,float) for x in (t,end)) or not 0<=t<end<=86400 or end-t>60.001:raise ValueError('请选择有效时段。')
                            picked.setdefault(str(t),dict(t=t,end=end))
                        save(folder,d)
                        return self.answer(picked)
                    starts=arg['starts']
                    if not 1<=len(starts)<=6 or any(str(t) not in picked for t in starts):raise ValueError('请重新选择片段。')
                notes=review_selected(d,starts)
                with guard:
                    current=get(folder)
                    latest=current.get('picked',{})
                    for key,note in notes.items():
                        if key in latest and latest[key]['end']==picked[key]['end']:latest[key]['note']=note
                    update(folder,picked=latest)
                    return self.answer(notes)
            if op[0]=='screen':
                folder=folder_for(arg['id'])
                d=get(folder)
                if not d['file'] or d['state'] not in ('ready','failed'):raise ValueError('请先完成转写。')
                return self.answer(screen(folder/d['file']))
            if op[0]=='status':
                history=[]
                for path in sorted(STORE.glob('*/复盘.json'),reverse=True)[:40]:
                    try:
                        d=get(path.parent)
                        history.append({k:d[k] for k in ['id','state','title']})
                    except Exception:pass
                return self.answer(dict(provider=providers.selected(),providers=providers.options(),asr=asr_ok(),history=history))
            if op[0]=='begin':
                sid=time.strftime('%Y%m%d-%H%M%S')+'-'+secrets.token_hex(6)
                folder=folder_for(sid);folder.mkdir(mode=0o700,parents=True)
                mode=arg['mode'];ext=arg.get('ext','webm')
                if ext not in ('mp3','wav','mp4','mov','webm','m4a','mkv','aac','ogg','flac'):raise ValueError('此格式暂不支持，请使用 MP4、WebM 或常见音频格式。')
                d=dict(id=sid,state='recording',title=time.strftime('%m-%d %H:%M')+' · '+{'mic':'麦克风','tab':'网页录制','window':'直播窗口','file':'本地回放','text':'文本复盘'}[mode],mode=mode,file='' if mode=='text' else '原始.'+ext,lines=[],error='',result=None,signals=[])
                if arg.get('platform') in ('douyin','bili','wx'):
                    d['platform']=arg['platform']
                    if d['platform']=='bili':d['title']+=' · B站'
                if mode=='mic' and arg.get('practice') is True:
                    d.update(practice=True,title=time.strftime('%m-%d %H:%M')+' · 试播演练')
                save(folder,d);return self.answer(d)
            with guard:
                folder=folder_for(arg['id']);d=get(folder)
                if op[0]=='read':return self.answer(d)
                if folder in tasks:raise ValueError('请等待当前步骤完成。')
                if WINDOWS and op[0]=='sync':raise ValueError('请在报告里导入流量表。')
                if op[0]=='sync' and d.get('platform') in ('bili','wx'):raise ValueError('只有抖音场次可以同步抖音数据。')
                if op[0]=='flow-import':
                    if not WINDOWS or d.get('platform')=='bili' or d['state']!='ready' or not d['file']:
                        raise ValueError('请先完成录制或导入。')
                    signal=aligned_import(folder,d,arg['rows'])
                    if not (folder/'流量导入前.json').exists():
                        (folder/'流量导入前.json').write_text(json.dumps(d,ensure_ascii=False),encoding='utf-8')
                    update(folder,signals=[signal],result=None,picked={},syncMissed=False)
                    start(folder,'thinking',lambda:generate(folder))
                elif op[0]=='sync':
                    if d['state']!='ready' or d['mode'] not in ('window','mic','tab'):raise ValueError('请先完成现场录制和转写。')
                    def job():
                        sig=synchronize(folder,d,lambda msg:update(folder,progress=msg))
                        old=[s for s in d['signals'] if not s.get('flow') and not any(k in s.get('text','') for k in ('进入最多','离开最多'))]
                        savepath=folder/'同步前.json'
                        if not savepath.exists():savepath.write_text(json.dumps(d,ensure_ascii=False))
                        update(folder,state='thinking' if arg.get('auto') else 'ready',progress='',signals=old+[sig],result=None,syncMissed=False)
                        if arg.get('auto'):generate(folder)
                    update(folder,progress='正在读取抖音复盘，请暂时不要移动鼠标或切换窗口。')
                    start(folder,'syncing',job)
                elif op[0]=='finish':
                    if d['state']=='recording' and d['mode']!='file' and isinstance(arg.get('recordedAt'),(int,float)) and 0<time.time()-arg['recordedAt']<86400:
                        update(folder,recordedAt=arg['recordedAt'])
                    if d['file'] and (folder/d['file']).exists():start(folder,'writing',lambda:finish_recording(folder,arg.get('auto') is True,arg.get('douyin') is True and d['mode'] in ('window','mic')))
                    else:raise ValueError('尚未收到音视频，请重新开始。')
                elif op[0]=='draft':
                    lines=arg['lines']
                    if (not lines and not arg.get('signals')) or len(lines)>10000 or not all(isinstance(x.get('text'),str) and isinstance(x.get('t'),(int,float)) and 0<=x['t']<=86400 for x in lines):raise ValueError('未找到有效的文字。')
                    update(folder,lines=[dict(id=i+1,text=x['text'].strip(),t=x['t']) for i,x in enumerate(lines)],state='ready',signals=arg.get('signals',[]),result=None,error='')
                elif op[0]=='analyze':
                    if d['state']!='ready' or not (d['lines'] or d['signals']):raise ValueError('缺少复盘数据。')
                    payload=dict(lines=d['lines'],signals=d['signals'],synthetic=bool(d.get('synthetic')))
                    if not any(s.get('aligned') and s.get('flow') for s in payload['signals']) and len(json.dumps(payload,ensure_ascii=False))>165000:raise ValueError('本场文字过长，请分段复盘。')
                    start(folder,'thinking',lambda:generate(folder))
                else:raise ValueError('无效操作。')
                self.answer(get(folder))
        except (BrokenPipeError,ConnectionResetError):pass
        except Exception as e:self.answer({'error':str(e) if type(e) is ValueError else '本机处理失败，请检查文件、磁盘或重试。'},code=400)

if __name__=='__main__':
    os.umask(0o077)
    import argparse
    from coach import verify_agent
    parser=argparse.ArgumentParser()
    parser.add_argument('--agent',choices=providers.LABELS)
    parser.add_argument('--quiet',action='store_true')
    args=parser.parse_args()
    try:http=ThreadingHTTPServer(('127.0.0.1',PORT),Handler)
    except OSError:
        import urllib.request
        if json.load(urllib.request.urlopen(URL+'/health',timeout=2)).get('name')!='yingchang-live-v2':raise
        http=None
    if http:
        if args.agent:os.environ["YING_AGENT"]="manual"
        providers.configure_deployer(args.agent,verify_agent)
    if not args.quiet:
        if WINDOWS:webbrowser.open(URL+'/')
        elif subprocess.run(['open','-a','Google Chrome',URL+'/']).returncode:webbrowser.open(URL)
    if http:
        for p in STORE.glob('*/复盘.json'):
            try:
                d=get(p.parent)
                if d['state'] in ('writing','thinking','recording','syncing'):update(p.parent,state='ready' if d['lines'] else 'failed',error='上次会话中断，可以重试。')
            except Exception:pass
        print('映场已启动。直播时保持此窗口打开。'+URL,flush=True)
        http.serve_forever()
