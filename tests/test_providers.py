"""Offline adapter tests. These do not call or authenticate real accounts."""
from pathlib import Path
from unittest import TestCase, main
from unittest.mock import patch
from subprocess import CompletedProcess
import sys, json, tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1]/'主播版'))
import coach, providers

class Providers(TestCase):
    def setUp(self):
        tmp=tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root=Path(tmp.name)
        self.patcher=patch.multiple(providers, STORE=root, CONFIG=root/'mode')
        self.patcher.start()
        self.addCleanup(self.patcher.stop)

    def test_deployer_only_on_first_launch(self):
        with patch('providers.command',return_value=['test']), patch('coach.verify_agent') as probe:
            for key in ('claude','codebuddy','codex'):
                with self.subTest(key=key):
                    providers.CONFIG.unlink(missing_ok=True)
                    probe.reset_mock()
                    providers.configure_deployer(key,probe)
                    self.assertEqual(providers.selected(),key)
                    providers.choose('manual')
                    providers.configure_deployer(key,probe)
                    self.assertEqual(providers.selected(),'manual')
                    probe.assert_called_once_with(key)

    def test_no_guess_and_missing_command(self):
        with patch('providers.command',return_value=[]), patch('coach.verify_agent') as probe:
            for key in (None,'claude','unsupported','manual'):
                providers.configure_deployer(key,probe)
                self.assertEqual(providers.selected(),'manual')
            probe.assert_not_called()

    def test_failed_probe_can_retry(self):
        with patch('providers.command',return_value=['test']), patch('coach.call') as call:
            call.side_effect=[ValueError(),{'status':'wrong'},{'status':'ok'}]
            for expected in ('manual','manual','claude'):
                providers.configure_deployer('claude',coach.verify_agent)
                self.assertEqual(providers.selected(),expected)
                self.assertEqual(call.call_args.kwargs,{'key':'claude'})
                self.assertEqual(call.call_args.args[0],{})

    def test_manual_no_cli(self):
        with patch('shutil.which',return_value=None), patch('subprocess.run') as proc:
            providers.choose('manual')
            self.assertEqual(providers.selected(),'manual')
            self.assertEqual([o['key'] for o in providers.options() if o['available']],['manual'])
            with self.assertRaises(ValueError):providers.choose('codex')
            self.assertEqual(providers.selected(),'manual')
            proc.assert_not_called()

    def test_cli_contracts(self):
        data={'lines':[{'t':1,'id':1,'text':'开场发言'}],'signals':[]}
        result=dict(verdict='建议',quality='',traffic='',flags=[],points=[],next_test='下次')
        for name in ('claude','codebuddy'):
            with self.subTest(name=name), patch('providers.command',return_value=[name]), patch('subprocess.run') as proc:
                providers.choose(name)
                proc.return_value=CompletedProcess([],0,'```json\n'+json.dumps(result)+'\n```')
                self.assertEqual(coach.review(data),result)
                args=proc.call_args.args[0]
                self.assertEqual(args[:2],[name,'-p'])
                self.assertIn('开场发言',proc.call_args.kwargs['input'])
                self.assertNotIn('开场发言',args)
                proc.return_value=CompletedProcess([],1,'')
                with self.assertRaises(ValueError):coach.review(data)
                self.assertEqual(proc.call_count,2)

    def test_invalid_output(self):
        for bad in ['not JSON','{}','{"id":true}','{"id":2,"extra":1}']:
            with self.assertRaises(ValueError):providers.parse(bad,coach.obj(id=coach.I))

if __name__=='__main__':main()
