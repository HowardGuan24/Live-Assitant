"""Exercise the actual payload contract without a model, video or credentials."""
import unittest
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'主播版'))

import coach
from review_context import build
from providers import check


class SessionContext(unittest.TestCase):
    def setUp(self):
        self.lines=[dict(t=i*10,id=i,text='怎么讲解镜头前的动作？') for i in range(60)]
        self.events=[dict(t=i,msg='动作怎么跟？',name='不应发出') for i in range(600)]
        self.s=dict(step=30,aligned=dict(start=500,end=1100,events=self.events),
                    flow=[dict(sec=500+i*30,a=5,on=30 if i<=10 else 10) for i in range(20)])
        self.d=dict(lines=self.lines,signals=[self.s],picked={'300':dict(end=330)})
        self.c=dict(index=10,t=300,end=330,words=self.lines[30:33])

    def test_full_timeline_and_context_limits(self):
        payload=build(self.d,self.s,[self.c])
        w=payload['windows'][0]
        self.assertEqual([r['t'] for r in w['prior_words']],list(range(180,300,10)))
        self.assertEqual([r['t'] for r in w['following_words']],list(range(330,450,10)))
        self.assertEqual([r['t'] for r in w['chat']],list(range(300,330)))
        self.assertEqual(w['prior_chat'][0]['t'],240)
        self.assertEqual(w['following_chat'][-1]['t'],389)
        self.assertEqual(w['valid_ids'],[30,31,32])
        self.assertTrue(all(v['t']<180 or v['t']>=450 for v in w['related_words']))
        session=payload['session']
        self.assertEqual(len(session['timeline']),20)
        row=dict(zip(session['columns'],session['timeline'][10]))
        self.assertEqual((row['t'],row['leave'],row['estimated']),(300,25,True))
        self.assertEqual(session['medians']['leave'],5)
        self.assertNotIn('不应发出',str(payload))
        self.assertEqual(len(session['opening']),6)

    def test_bursts_and_uncertain_messages(self):
        self.s['aligned']['events']=[dict(t=300+i/10,msg=str(i)) for i in range(300)]
        self.s['aligned']['events'].append(dict(t=325,msg='疑似识别错误',uncertain=True))
        w=build(self.d,self.s,[self.c])['windows'][0]
        self.assertEqual(w['chat_counts']['chat'],300)
        self.assertEqual(len(w['chat']),60)
        self.assertNotIn('疑似识别错误',str(w))

    def test_actual_and_average_are_not_mixed(self):
        self.s['flow']=[dict(t=0,avgOn=4.5,a=6,b=2),dict(t=30,avgOn=1.5,a=4,b=3)]
        s=build(self.d,self.s,[self.c])['session']
        self.assertNotIn('online',s['columns'])
        self.assertEqual(s['medians']['average_online'],3)
        self.assertEqual(s['medians']['leave'],2.5)

    def test_online_only_never_implies_traffic(self):
        self.s.update(chatOnly=True,flow=[dict(t=i*30,on=100-i,messages=30) for i in range(20)])
        s=build(self.d,self.s,[self.c])['session']
        self.assertFalse({'enter','leave'} & set(s['columns']))
        self.assertEqual(s['medians']['online'],90.5)

    def test_selected_schema_and_no_forced_rewrite(self):
        def ask(body,form,prompt):
            self.assertIn('受众需求',prompt)
            self.assertEqual(len(body['session']['timeline']),20)
            allowed=form['properties']['choices']['items']['properties']['id']
            with self.assertRaises(ValueError):check(33,allowed)
            answer=dict(profile=dict(goal='',host='',audience=''),
                        choices=[dict(index=0,id=31,chat_id=-1,demo_id=-1,
                                      done='示范了动作',observation='动作已分解',action='保留示范',rewrite='')])
            return check(answer,form)
        note=coach.review_selected(self.d,[300],ask)['300']
        self.assertEqual(note['action'],'保留示范')
        self.assertEqual(note['rewrite'],'')

    def test_flat_traffic_with_concrete_questions(self):
        self.s['flow']=[dict(t=i*30,a=5,b=5,on=30) for i in range(20)]
        def ask(body,form,prompt):
            self.assertEqual(body['windows'][0]['kind'],'观众提问')
            self.assertEqual(body['windows'][0]['enter'],5)
            return dict(choices=[])
        self.assertEqual(coach.review(self.d,ask)['moments'],[])

    def test_prompt_matches_public_document(self):
        from review_prompt import instructions
        doc=(Path(__file__).resolve().parents[1]/'复盘说明.md').read_text(encoding='utf-8')
        self.assertIn(instructions(False,False),doc)
