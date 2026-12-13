"""Replayed packets only. No serial port, production database or cell is needed."""
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from advisory import Forest, MODEL, demo_model
from lab import Lab
from train_hardware import train
from test_lab import packet


class PreviewTests(unittest.TestCase):
    def setUp(self):
        self.lab = Lab(':memory:')
        self.addCleanup(self.lab.close)
        self.command('source', 'hardware')
        with patch('lab.hardware.connect') as connect:
            self.command('connect', 'COM-TEST')
            self.serial = connect.return_value

    def command(self, name, value=None):
        return self.lab.action(name, value, self.lab.id)

    def send(self, seq, **values):
        self.lab.receive(packet(seq=seq, ms=seq*1000, **values))
        return self.lab.state()['current']['ai']

    def test_opt_in_and_disconnect(self):
        self.send(1)
        self.assertIsNone(self.send(2))
        self.command('preview', True)
        self.assertIsNone(self.send(3))
        self.assertEqual(self.send(4, tc=29.4)['trees'], 100)
        with self.assertRaises(ValueError):
            self.command('arm')
        self.serial.write.assert_not_called()
        self.command('preview', False)
        self.assertIsNone(self.lab.state()['current']['ai'])
        self.assertIsNone(self.send(5))
        exported = json.loads(self.lab.export(self.lab.id,'json'))
        self.assertEqual(exported['samples'][3]['ai']['origin'], 'synthetic')
        self.assertIn(b'training_source', self.lab.export(self.lab.id,'csv'))
        self.command('disconnect')
        self.assertFalse(self.lab.state()['preview'])
        self.assertIsNone(self.lab.state()['current'])
        with self.assertRaises(ValueError):
            self.command('preview', True)

    def test_gap_bad_invalid_stale_restart(self):
        self.command('preview', True)
        self.send(1)
        self.assertIsNone(self.send(3))
        self.assertIsNotNone(self.send(4))
        self.lab.receive(b'boot log\n')
        self.assertIsNone(self.lab.state()['current']['ai'])
        self.assertIsNone(self.send(5))
        self.assertIsNotNone(self.send(6))
        self.assertIsNone(self.send(7, state='FAULT', valid=False, reason='sensor error'))
        self.assertIsNone(self.send(8))
        self.assertIsNotNone(self.send(9))
        self.lab.seen -= 4
        self.assertIsNone(self.lab.state()['current'])
        self.assertIsNone(self.send(10))
        self.assertIsNotNone(self.send(11))
        self.assertIsNone(self.send(1))
        self.assertFalse(self.lab.state()['preview'])

    def test_shared_forest_matches_training(self):
        self.assertEqual(json.loads(MODEL.read_text()), json.loads(json.dumps(demo_model())))
        report = Forest().report
        self.assertEqual(report['testRuns'], 20)
        self.assertEqual(report['test'], 280)
        self.assertEqual(report['forest'], dict(tp=138, tn=139, fp=1, fn=2))

    def test_separate_reviewed_recordings(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            lines = ['file,partition,group,first_rise_seq,origin,evidence']
            for k in range(4):
                frames = [json.loads(packet(seq=n,ms=1000*n,tc=28+k*.1+max(n-5,0)*.7))
                          for n in range(1,13)]
                source = dict(source='hardware',run=k,started='fixture',samples=frames)
                (root/f'{k}.json').write_text(json.dumps(source))
                split = 'train' if k < 2 else 'test'
                lines.append(f'{k}.json,{split},group{k},6,labelled-replay,fixture label')
            file = root/'runs.csv'
            file.write_text('\n'.join(lines))
            output = root/'candidate.json'
            model = train(file)
            output.write_text(json.dumps(model))
            self.lab.research = Forest(output)
            self.command('preview', True)
            self.send(1)
            self.assertEqual(self.send(2)['origin'], 'research')
            self.assertEqual(self.lab.state()['report']['origin'], 'research')
            self.command('source','synthetic')
            self.assertEqual(self.lab.state()['report']['origin'], 'synthetic')
            file.write_text('\n'.join(lines).replace('group3','group0'))
            with self.assertRaisesRegex(ValueError, 'both partitions'):
                train(file)
            file.write_text('\n'.join(lines + [lines[-1]]))
            with self.assertRaisesRegex(ValueError, 'unique'):
                train(file)
            model['trees'][0] = [7, 0, 1, 0]
            output.write_text(json.dumps(model))
            with self.assertRaises(ValueError):
                Forest(output)
