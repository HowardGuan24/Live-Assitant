"""Synthetic rows and offline requests. No model downloads, network or login."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'主播版'))
import syncroom
import coach


def box(msg='最后一个问题',name='小鹿',y=.55,score=.5):
    return dict(s=name+'：'+msg, y=y, h=.04, confidence=score)


class AdaptiveOCR(unittest.TestCase):
    def test_burst_includes_both_edges(self):
        ticks=[0,1,3,4,6,7,9,10,11,12,13,15,16,33]
        files=[Path(f'{t:06d}.png') for t in ticks]
        kept=syncroom._adaptive_frames(files)
        self.assertEqual([int(f.stem) for f in kept],
                         [0,1,4,6,7,9,10,11,12,13,16,33])
        self.assertEqual(syncroom._adaptive_frames([]),[])

    def test_confirmation_requires_same_message_name_and_position(self):
        samples=[(0,[]),(5/3,[box()])]
        self.assertEqual(syncroom.messages(samples),[])
        self.assertEqual(syncroom.messages(samples,[box(y=.54)]),
                         [dict(t=5/3,msg='最后一个问题',uncertain=False)])
        for other in (box(name='小王'),box(y=.65),box('别的内容')):
            self.assertEqual(syncroom.messages(samples,[other]),[])

    def test_confirmation_never_creates_or_double_counts_events(self):
        self.assertEqual(syncroom.messages([], [box()]),[])
        self.assertEqual(syncroom.messages([(0,[box()])], [box()]),[])
        self.assertEqual(len(syncroom.messages([(1,[box(score=1)])], [box(),box('新增')])),1)
        self.assertEqual(len(syncroom.messages([(1,[box(),box(y=.58)])], [box(y=.56)])),1)
        self.assertEqual(syncroom.messages([(1,[box()]),(2,[])], [box()]),[])

    def test_failed_seek_is_optional(self):
        with patch('syncroom.subprocess.run',side_effect=OSError):
            self.assertEqual(syncroom._final_rows('missing','.'),[])

    def test_fractional_times_survive_decimation(self):
        def capture(args, **kwargs):
            for t in [0,6,7,8]:
                Path(args[-1]%t).touch()
        frames=[[],[box('第一条',score=1)],[box('有库存吗',score=1)],[box('谢谢',score=1)]]
        with patch('syncroom.subprocess.run',side_effect=capture), \
             patch('syncroom.read_boxes',return_value=frames), \
             patch('syncroom._final_rows') as tail:
            events=syncroom.extract('example')
        self.assertEqual([e['t'] for e in events],[2,7/3,8/3])
        tail.assert_not_called()


class ReviewContext(unittest.TestCase):
    def setUp(self):
        events=[dict(t=t,msg='收到') for t in range(31,37)]
        events.append(dict(t=56,msg='为什么没人回答我的问题？'))
        lines=[dict(id=1,t=20,text='给出两个选项。'),
               dict(id=2,t=30,text='常见错误是只问大家有没有问题。'),
               dict(id=3,t=60,text='我给你示范一下。'),
               dict(id=4,t=70,text='通勤带水还是办公室用？')]
        source=dict(aligned=dict(start=0,end=90,events=events),step=30,
                    flow=[dict(t=t,on=n,a=0) for t,n in [(0,129),(30,129),(60,46)]])
        self.d=dict(lines=lines,signals=[source],picked={'30':dict(end=60)})

    def answer(self,payload,form,prompt):
        w=next(w for w in payload['windows'] if w['t']==30)
        self.assertIn('反例',prompt)
        self.assertEqual(w['contrast_ids'],[2])
        self.assertEqual([x['id'] for x in w['prior_words']],[1])
        self.assertEqual([x['id'] for x in w['words']],[2])
        self.assertEqual([x['id'] for x in w['following_words']],[3,4])
        self.assertEqual(w['chat'][-1],{'t':56,'msg':'为什么没人回答我的问题？','chat_id':6})
        if w.get('online') is not None:self.assertEqual(w['after'],46)
        return dict(choices=[dict(index=w['index'],id=i,demo_id=3,chat_id=6,observation='教学示范',rewrite='可以这样接') for i in [4,2]])

    def test_context_cannot_be_returned_as_the_original(self):
        note=coach.review(self.d,self.answer)['moments'][0]
        self.assertEqual(note['id'],2)
        self.assertEqual(note['after'],46)
        self.assertEqual(note['demo_after'],60)
        self.assertEqual(note['chat_quote'],dict(t=56,msg='为什么没人回答我的问题？'))
        self.assertFalse({'prior_words','following_words','chat'} & note.keys())
        self.assertEqual(coach.review_selected(self.d,[30],self.answer)['30']['id'],2)

    def test_demo_must_be_verified_and_relevant(self):
        window=coach._with_context(dict(t=30,end=60,words=self.d['lines'][1:2]),
                                   self.d['lines'],[])
        for index in (-1,1,999):
            self.assertNotIn('chat_quote',coach._verified_note(window,dict(chat_id=index)))
        for demo in (-1,2,4,999):
            self.assertNotIn('demo_after',coach._verified_note(window,dict(demo_id=demo)))
        note=coach._verified_note(window,dict(demo_id=3))
        self.assertEqual(note,dict(demo_after=60))
        ordinary=coach._with_context(dict(t=30,end=60,words=[dict(id=2,text='好，我们继续。')]),
                                     self.d['lines'],[])
        self.assertNotIn('demo_after',coach._verified_note(ordinary,dict(demo_id=3)))

    def test_chat_only_and_late_question(self):
        source=self.d['signals'][0]
        source.update(chatOnly=True,flow=[dict(t=t,messages=7) for t in [0,30,60]])
        self.assertEqual(coach.review(self.d,self.answer)['moments'][0]['id'],2)

    def test_busy_interval_sample_is_bounded_and_ordered(self):
        events=[dict(t=i,msg='消息') for i in range(100)]
        for i in range(1,30):events[i]['msg']=f'问题{i}？'
        events[97].update(msg='哪里不清楚？')
        events[98].update(msg='可疑',uncertain=True)
        times=[e['t'] for e in coach._chat_sample(events,0,100)]
        self.assertEqual(len(times),12)
        self.assertEqual(times,sorted(set(times)))
        self.assertEqual([times[0],*times[-2:]],[0,97,99])

if __name__=='__main__':unittest.main()
