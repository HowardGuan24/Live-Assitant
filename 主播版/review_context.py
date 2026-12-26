"""Build one shared timeline so each clip can be compared with the rest of the session."""
import re
from statistics import median
from moments import intervals

QUESTION=re.compile(r'[？?吗]|怎么|哪[里个]|能否|多久|什么|多少|能不能|为什么|没听懂|看不懂')
CONTRAST=re.compile(r'(?:犯的|常见的?|典型的?|容易犯的?|一个)(?:错误|误区)|反面教材|反例|错误示范|错误的?做法')


def spread(items,limit):
    if len(items)<=limit:return items
    return [items[i*(len(items)-1)//(limit-1)] for i in range(limit)]


def _chat_sample(events,start,end,limit=12):
    chat=sorted((e for e in events if start<=e['t']<end and not e.get('uncertain')),
                key=lambda e:e['t'])
    if len(chat)>limit:
        chosen={0,len(chat)-1}
        questions={}
        for i,e in enumerate(chat):
            if QUESTION.search(e['msg']):questions[e['msg']]=i
        chosen.update(spread(sorted(set(questions.values())-chosen),limit-2))
        rest=[i for i in range(len(chat)) if i not in chosen]
        n=limit-len(chosen)
        chosen.update(rest[(2*j+1)*len(rest)//(2*n)] for j in range(n))
        chat=[chat[i] for i in sorted(chosen)]
    return [dict(t=e['t'],msg=e['msg'][:160]) for e in chat]


def _with_context(window,lines,events,chat_limit=60):
    start,end=window['t'],window['end']
    before=[w for w in lines if start-120<=w['t']<start]
    after=[w for w in lines if end<=w['t']<end+120]
    data=dict(window,prior_words=before,following_words=after,chat_counts={})
    for name,lo,hi in [('prior_chat',start-60,start),('chat',start,end),('following_chat',end,end+60)]:
        records=[e for e in events if lo<=e['t']<hi and not e.get('uncertain')]
        data['chat_counts'][name]=len(records)
        data[name]=_chat_sample(records,lo,hi,chat_limit)
    for i,event in enumerate(data['chat']):event['chat_id']=i
    contrasts=[w['id'] for w in window['words'] if CONTRAST.search(w['text'])]
    if contrasts:
        data['contrast_ids']=contrasts
        demo=next((w for w in after if re.search(r'我[^不没。！？]{0,12}(?:演示|示范)',w['text'])),None)
        if demo:data['demo_after']=demo['t']
    return data


def phrases(text):
    return set(re.findall(r'(?=(\w{4}))',text.lower()))


def related(window,corpus):
    """Suggest lexical parallels outside the local context. Never infer performance."""
    target=phrases(' '.join(w['text'] for w in window['words']))
    hits=[]
    for w,tokens in corpus:
        if window['t']-120<=w['t']<window['end']+120:continue
        shared=len(tokens & target)
        if shared>=4:hits.append((shared/len(tokens),w))
    return [w for _,w in sorted(hits,key=lambda pair:-pair[0])[:2]]


def build(data,source,candidates):
    events=(source.get('aligned') or {}).get('events',[])
    lines=data['lines']
    # Bound the number of messages in a single model request for very busy rooms.
    limit=min(60,600//max(1,len(candidates)))
    corpus=[(w,phrases(w['text'])) for w in lines]
    windows=[]
    for c in candidates:
        w=_with_context(c,lines,events,limit)
        w['related_words']=related(w,corpus)
        w['valid_ids']=[line['id'] for line in c['words']]
        w['allowed_demo_id']=next((v['id'] for v in w['following_words']
                                   if v['t']==w.get('demo_after')),-1)
        windows.append(w)
    spans,step=intervals(source) if source.get('flow') else ([],None)
    keys=['t','end','enter','leave','estimated','online','sample_at','average_online','comments','unit']
    keys=[k for k in keys if any(x.get(k) is not None for x in spans)]
    baselines={}
    for key in ('enter','leave','online','average_online','人评论','条弹幕'):
        values=[x['comments'] if x['unit']==key else x.get(key) for x in spans if x['full']]
        valid=[v for v in values if v is not None]
        if valid:baselines[key]=median(valid)
    session=dict(step=step,columns=keys,timeline=[[x.get(k) for k in keys] for x in spans],
                 medians=baselines,opening=lines[:6],speech_sample=spread(lines[6:],48),
                 chat_sample=_chat_sample(events,0,float('inf'),48))
    return dict(simulated=bool(source.get('simulated') or data.get('synthetic')),
                session=session,windows=windows)
