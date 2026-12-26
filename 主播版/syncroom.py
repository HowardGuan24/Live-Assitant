"""Read visible Douyin replay metrics and time local screen comments."""
import os,re,json,subprocess,tempfile,threading,time
from pathlib import Path
from datetime import datetime,timezone,timedelta
from difflib import SequenceMatcher
ROOT=Path(__file__).parent
WINDOWS=os.name=='nt' or os.environ.get('YING_WINDOWS')=='1'
CN=timezone(timedelta(hours=8))
lock=threading.Lock()

def scan(flag):
    if WINDOWS:raise ValueError('Windows 请导入流量表或观众进出截图。')
    p=subprocess.run(['swift','-suppress-warnings',str(ROOT/'douyin.swift'),flag],text=True,capture_output=True,timeout=420)
    if p.returncode and '未能读取图表浮层' in p.stderr:
        p=subprocess.run(p.args,text=True,capture_output=True,timeout=420)
    if p.returncode:raise ValueError(p.stderr.strip()[-180:] or '暂时读不到图表，请检查辅助功能权限。')
    return json.loads(p.stdout)

def read_chart():
    try:comments=scan('--comments')
    except ValueError as e:
        if '未能读取图表浮层' not in str(e):raise
        comments=[]
    return scan('--flow')+comments

def metrics(items,epoch,duration):
    data,chat={},{}
    origin=datetime.fromtimestamp(epoch,CN).replace(hour=0,minute=0,second=0,microsecond=0).timestamp()
    for line in items:
        key=int(datetime.strptime(line[:19],'%Y-%m-%d %H:%M:%S').replace(tzinfo=CN).timestamp())
        nums=list(map(int,re.findall(r'\d+',line[19:])))
        if '进入人数' in line and len(nums)==2:
            if key in data and data[key]!=nums:raise ValueError('同一时点出现冲突读数，请重试。')
            data[key]=nums
        elif '评论人数' in line and nums:chat[key]=nums[0]
    if len(data)<2:raise ValueError('读取到的时点太少，请展开复盘图后重试。')
    times=sorted(data)
    if times[-1]<epoch or times[0]>=epoch+duration:raise ValueError('抖音场次和录制时间没有重叠。请切换到相应场次。')
    rows=[dict(label=datetime.fromtimestamp(k,CN).strftime('%H:%M:%S'),sec=k-origin,a=data[k][0],on=data[k][1],b=None,commenters=chat.get(k)) for k in times]
    return rows,epoch-origin

def _chat_rows(lines):
    """Retain geometry, including weak nickname reads for later confirmation."""
    rows=[]
    for i,item in enumerate(lines):
        box=item if isinstance(item,dict) else {'s':item}
        match=re.fullmatch(r'([^:：]{0,34})[:：](.{0,180})',box['s'].strip())
        if not match:continue
        who,msg=(v.strip() for v in match.groups())
        if any(s in who for s in ('CPU','推流','码率','直播伴侣','帧率','内存','渲染','系统','警告','系统消息','温馨提示')):continue
        if who.isdigit():continue
        h=box.get('h',.5)
        rows.append(dict(y=box.get('y',i-len(lines))+h/2,h=h,msg=msg,who=who,
                         valid=bool(re.search(r'[一-龥A-Za-z]',who)),confidence=box.get('confidence',0)))
    return sorted(rows,key=lambda r:r['y'])

def _scroll_matches(previous,current):
    """Find one common scrolling distance using only rows on adjacent screens."""
    from statistics import median
    if not previous or not current:return {},0
    tolerance=max(.008,.55*median(r['h'] for r in previous+current))
    pairs=[]
    for i,a in enumerate(previous):
        for j,b in enumerate(current):
            same=a['msg']==b['msg']
            nick=a['who']==b['who']
            if not same:
                if not nick:continue
                # A stationary two-character message may have one OCR substitution.
                threshold=.5 if len(a['msg'])==len(b['msg'])==2 and abs(a['y']-b['y'])<=tolerance else .65
                if SequenceMatcher(None,a['msg'],b['msg']).ratio()<threshold:continue
            if not nick and a['valid'] and b['valid'] and not (set(a['who'])&set(b['who'])):continue
            weight=(2 if same else 1)+(1 if nick else 0)
            pairs.append((i,j,b['y']-a['y'],weight))
    if not pairs:return {},0
    # A single row cannot account for two identical messages on the same frame.
    def align(shift):
        links={};taken=set();score=0
        for i,j,dy,w in sorted(pairs,key=lambda p:abs(p[2]-shift)):
            if abs(dy-shift)>tolerance or j in links or i in taken:continue
            links[j]=i;taken.add(i);score+=w
        return (score,shift<=0,-abs(shift)),links,shift
    _,links,shift=max((align(d) for d in {0}|{dy for _,_,dy,_ in pairs}),key=lambda r:r[0])
    return links,shift

def messages(samples, final_rows=()):
    from collections import Counter
    tracks=[]
    previous=[]
    for t,lines in samples:
        current=_chat_rows(lines)
        links,shift=_scroll_matches(previous,current)
        for j,row in enumerate(current):
            if j in links:
                track=previous[links[j]]['track']
            else:
                # Frame zero can contain old messages from before recording.
                track=dict(t=t,votes=Counter(),valid=False,strong=False)
                tracks.append(track)
            row['track']=track
            track['votes'][row['msg']]+=1
            track['valid']|=row['valid']
            track['strong']|=row['valid'] and row['confidence']>=.8 and bool(row['msg'])
        # Bridge a single missed OCR read if adjacent messages still anchor it.
        if links:
            for i,old in enumerate(previous):
                if i in links.values() or old.get('gap'):continue
                y=old['y']+shift
                if 0<=y<=1 and all(abs(r['y']-y)>old['h']*.6 for r in current):
                    current.append(dict(old,y=y,gap=True))
        previous=current
    # A static last screen may have been removed by mpdecimate. Confirm only
    # an existing weak track, never add or retime a message from the last frame.
    remaining=_chat_rows(final_rows)
    for row in previous:
        tr=row['track']
        if row.get('gap') or tr['strong'] or not row['valid'] or not row['msg']:continue
        if sum(tr['votes'].values())!=1:continue
        match=next((r for r in remaining if r['who']==row['who'] and r['msg']==row['msg']
                    and abs(r['y']-row['y'])<.03),None)
        if match:
            remaining.remove(match)
            tr['votes'][row['msg']]+=1
    events=[]
    for tr in tracks:
        if tr['t']==0 or not tr['valid']:continue
        if sum(tr['votes'].values())<2 and not tr['strong']:continue
        msg=tr['votes'].most_common(1)[0][0]
        events.append(dict(t=tr['t'],msg=msg or '〔表情或内容未识别，请回看〕',uncertain=not msg))
    return events

CHAT_FPS=3
CHAT_CROP='crop=iw*0.24:ih*0.38:iw*0.75:ih*0.50'

def _adaptive_frames(files):
    """Use all changed frames around bursts, one per quiet second otherwise."""
    groups={}
    for f in files:
        groups.setdefault(int(f.stem)//CHAT_FPS,[]).append(f)
    fast={s+d for s,part in groups.items() if len(part)==CHAT_FPS for d in (-1,0,1)}
    return [f for s,part in groups.items() for f in (part if s in fast or s==0 else part[-1:])]

def _final_rows(media,tmp):
    # A different scale gives the recognizer a second look without lowering
    # confidence thresholds. A non-seekable recording must still yield results.
    path=Path(tmp)/'last.png'
    try:
        subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-sseof','-1','-i',str(media),
                        '-vf',CHAT_CROP+',scale=900:-2','-fps_mode','passthrough','-update','1',
                        str(path)],timeout=15,check=True)
        if path.exists():
            return next(iter(read_boxes([path])),[])
    except (OSError,ValueError,subprocess.SubprocessError):
        pass
    return []

def extract(media):
    with tempfile.TemporaryDirectory() as tmp:
        filt=f'fps={CHAT_FPS},{CHAT_CROP},mpdecimate=hi=1600:lo=600:frac=0.02,scale=760:-2'
        subprocess.run(['ffmpeg','-nostdin','-loglevel','error','-i',str(media),'-vf',filt,'-fps_mode','vfr','-frame_pts','1',tmp+'/%06d.png'],timeout=1200,check=True)
        files=_adaptive_frames(sorted(Path(tmp).glob('*.png')))
        samples=[]
        for i in range(0,len(files),100):
            part=files[i:i+100]
            samples.extend((int(f.stem)/CHAT_FPS,rows) for f,rows in zip(part,read_boxes(part)))
        weak=samples and any(r['valid'] and r['msg'] and r['confidence']<.8
                             for r in _chat_rows(samples[-1][1]))
        return messages(samples,_final_rows(media,tmp) if weak else ())

def synchronize(folder,d,progress):
    if d['mode'] not in ('window','mic','tab') or not d['file']:raise ValueError('请使用映场现场录制的场次。')
    if not lock.acquire(False):raise ValueError('已有场次在同步。')
    try:
        path=folder/d['file']
        duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(path)],text=True,timeout=12))
        epoch=d.get('recordedAt') or datetime.strptime(d['id'][:15],'%Y%m%d-%H%M%S').timestamp()
        raw=read_chart()
        rows,start=metrics(raw,epoch,duration)
        progress('正在本机识别录屏右侧的新增评论，可切换窗口。')
        events=[]
        notes=[]
        if d['mode']=='window':
            try:events=extract(path)
            except Exception:notes.append('弹幕识别失败。')
        if not events:notes.append('未检出可靠的新弹幕，不代表没有互动。')
        if not all(r['commenters'] is not None for r in rows):notes.append('部分评论人数未读取。')
        if any(b['sec']-a['sec']!=60 for a,b in zip(rows,rows[1:])):notes.append('存在间隔，跳过不连续的估算。')
        date=datetime.fromtimestamp(epoch,CN).strftime('%Y-%m-%d %H:%M:%S')
        note=f'抖音后台 · {len(rows)} 个时点。录制约始于北京时间 {date}，检出 {len(events)} 条疑似新增评论。评论按画面出现时间记录，表情、重复或快速滚动消息可能漏识别。退出为估算。'+''.join(notes)
        return dict(flow=rows,snapshot=True,auto=True,text=note,aligned=dict(start=start,end=start+duration,events=events))
    finally:lock.release()


# The recording can contain several unrelated counts in adjacent columns.
# Accept only a number attached to an explicit, instantaneous online label.
ONLINE_LABEL=r'(?:当前在线(?:人数)?|实时在线(?:人数)?|在线人数|在线观众(?:人数|数)?|同时在线人数)'
COUNT=r'(?:[0-9]{1,8}|[0-9]{1,3}(?:,[0-9]{3}){1,2})'
def read_boxes(files):
    if WINDOWS:
        from windows_ocr import read_boxes as local_read
        return local_read(files)
    p=subprocess.run(['swift',str(ROOT/'readscreen.swift'),'--boxes',*map(str,files)],capture_output=True,text=True,timeout=120,check=True)
    return [json.loads(row) for row in p.stdout.splitlines()]

def online_number(boxes,frame=None):
    values=set()
    labels=[]
    for b in boxes:
        s=re.sub(r'\s+','',b['s']).replace('，',',')
        m=re.fullmatch(ONLINE_LABEL+r'[:：]?('+COUNT+r')人?',s)
        if m:values.add(int(m[1].replace(',','')))
        if re.fullmatch(ONLINE_LABEL+r'[:：]?',s):labels.append(b)
    for b in labels:
        x,y,w,h=(b[k] for k in ('x','y','w','h'))
        for n in boxes:
            m=re.fullmatch('('+COUNT+r')人?',n['s'].strip().replace('，',','))
            if not m:continue
            dx=n['x']-x
            dy=n['y']-y
            below=.8*h<dy<2.4*h and (-.16*w<=dx<=.18*w or abs(dx+(n['w']-w)/2)<.15*w)
            beside=abs(dy)<.48*h and .92*w<dx<1.48*w
            if below or beside:values.add(int(m[1].replace(',','')))
    if len(labels)>1:return None
    if len(values)==1:return values.pop()
    if values or not frame or len(labels)!=1:return None
    # Vision sometimes drops a lone digit. Re-read three identical copies
    # of the value cell, requiring agreement on a single digit.
    b=labels[0]
    x,y,w,h=b['x'],b['y'],b['w'],b['h']
    if y+3.4*h>=1 or x+1.29*w>1:return None
    patch=frame.with_name('single.png')
    vf=f"crop=iw*{w*1.32}:ih*{h*1.85}:iw*{max(0,x-.14*w)}:ih*{y+1.2*h},scale=216:-2,split=3[a][b][c];[a][b][c]hstack=3"
    subprocess.run(['ffmpeg','-v','error','-nostdin','-y','-i',str(frame),'-vf',vf,str(patch)],check=True,timeout=8)
    digits=[item['s'].strip() for item in read_boxes([patch])[0]]
    if len(digits)>=2 and len(set(digits))==1 and re.fullmatch('[0-9]',digits[0]):return int(digits[0])
    return None

def read_live_frame(data):
    with tempfile.TemporaryDirectory() as tmp:
        f=Path(tmp)/'top.png'
        f.write_bytes(data)
        return online_number(read_boxes([f])[0],f)

def online_from_video(media,samples):
    with tempfile.TemporaryDirectory() as tmp:
        vf=r'select=isnan(prev_selected_t)+gte(t-prev_selected_t\,30),crop=iw:ih*0.28:0:0,scale=2160:-2'
        subprocess.run(['ffmpeg','-v','error','-nostdin','-i',str(media),'-vf',vf,'-fps_mode','vfr','-enc_time_base','1:1000','-frame_pts','1',tmp+'/%010d.png'],timeout=1500,check=True)
        files=[f for f in sorted(Path(tmp).glob('*.png')) if int(f.stem)//30000 not in samples]
        for i in range(0,len(files),60):
            part=files[i:i+60]
            for f,boxes in zip(part,read_boxes(part)):
                value=online_number(boxes,f)
                t=int(f.stem)/1000
                if value is not None:samples[int(t//30)]=dict(t=t,on=value)


def interaction_source(media,readings=None):
    """Only count visible messages. No viewer metrics are inferred."""
    duration=float(subprocess.check_output(['ffprobe','-v','error','-show_entries','format=duration','-of','csv=p=0',str(media)],text=True,timeout=15))
    try:events=[e for e in extract(media) if not e.get('uncertain') and 0<=e['t']<duration]
    except Exception:events=[]
    samples={int(r['t']//30):r for r in readings or [] if 0<=r['t']<duration}
    if len(samples)*30<duration:
        try:online_from_video(media,samples)
        except (OSError,ValueError,subprocess.SubprocessError):pass
    if not events and not samples:return None
    step=30
    rows=[dict(t=t,messages=0) for t in range(0,int(duration)+1,step) if t<duration]
    for e in events:rows[int(e['t']//step)]['messages']+=1
    for i,r in enumerate(rows):
        if i in samples:
            r['on']=samples[i]['on']
            r['sampleAt']=samples[i]['t']
    return dict(chatOnly=True,flow=rows,step=step,text='录屏识别弹幕',aligned=dict(start=0,end=duration,events=events))
