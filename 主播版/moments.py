"""Choose review windows from aligned samples. Times are recording-relative seconds."""
import math
from statistics import median

def limit(seconds):
    return min(10,2+int(max(0,seconds)//1200))

def relative(row,start):
    if row.get('sec') is not None:return row['sec']-start
    if row.get('label'):
        h,m,s=map(int,row['label'].split(':'))
        t=h*3600+m*60+s-start
        return t+86400 if t < -43200 else t
    return row['t']

def intervals(source):
    rows=source['flow']
    sync=source.get('aligned') or {}
    start=sync.get('start',0)
    times=[relative(r,start) for r in rows]
    step=source.get('step') or (30 if any(b-a==30 for a,b in zip(times,times[1:])) else 60)
    duration=sync.get('end',start+times[-1]+step)-start
    events=sync.get('events',[])
    spans=[]
    for i,r in enumerate(rows):
        t=times[i]
        lo,hi=max(0,t),min(t+step,duration)
        if hi<=lo:continue
        after=rows[i+1].get('on') if i+1<len(rows) and times[i+1]-t==step else None
        a,b,on=r.get('a'),r.get('b'),r.get('on')
        estimated=False
        if b is None and None not in (a,on,after) and on+a>=after:
            b=on+a-after
            estimated=True
        chats=[e for e in events if lo<=e['t']<hi and not e.get('uncertain')]
        comments=r.get('commenters')
        spans.append(dict(index=i,t=lo,end=hi,enter=a,leave=b,online=on,after=after,estimated=estimated,
                          comments=comments if comments is not None else len(chats),unit='人评论' if comments is not None else '条弹幕',
                          full=(hi-lo==step)))
        if r.get('avgOn') is not None:spans[-1]['average_online']=r['avgOn']
        if r.get('sampleAt') is not None:spans[-1]['sample_at']=r['sampleAt']
    return spans,step

def select(source,lines):
    spans,step=intervals(source)
    duration=spans[-1]['end'] if spans else 0
    seconds=sum(x['end']-x['t'] for x in spans)
    cap=limit(seconds)
    ranked=[]
    for i,x in enumerate(spans):
        if not x['full']:continue
        near=[v for v in spans[max(0,i-3):i+4] if v is not x and v['full'] and abs(v['t']-x['t'])<=step*3]
        def lift(key):
            values=[v[key] for v in near if v[key] is not None]
            if not values or x[key] is None:return 0
            base=median(values)
            delta=x[key]-base
            if delta<max(3,0.35*base,1.6*math.sqrt(base)):return 0
            return delta/math.sqrt(base+3)
        a,b,c=map(lift,('enter','leave','comments'))
        if x['end']>=duration-5 and (x['after'] in (None,0) or x['estimated']):b=0
        if not max(a,b,c):continue
        if a and b and x['leave']>=x['enter']*0.65:kind='进出异常'
        elif b and not a:kind='流失高峰'
        elif a and x['after'] is not None and x['online'] is not None and x['after']-x['online']>=0.8*x['enter']:kind='留人时刻'
        elif a:kind='进人高峰'
        else:kind='互动高峰'
        words=[l for l in lines if x['t']<=l['t']<x['end'] and len(l['text'].strip())>=3]
        if not words:continue
        ranked.append(dict(x,kind=kind,score=round(max(a,b,c)+0.2*(a+b+c-max(a,b,c)),2),words=words))
    waves=[]
    for item in ranked:
        if waves and waves[-1][-1]['end']==item['t'] and item['kind']==waves[-1][-1]['kind']:
            waves[-1].append(item)
        else:waves.append([item])
    picks=sorted([max(g,key=lambda x:x['score']) for g in waves],key=lambda x:-x['score'])
    distinct=[]
    for x in picks:
        if any(abs(y['t']-x['t'])==step and '互动高峰' in (x['kind'],y['kind']) and not ('流失高峰' in (x['kind'],y['kind'])) for y in distinct):continue
        distinct.append(x)
    return cap,distinct[:cap*2]
