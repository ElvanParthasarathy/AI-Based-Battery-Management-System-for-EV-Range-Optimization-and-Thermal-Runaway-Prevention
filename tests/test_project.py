"""Project demonstrations and controller regressions. No live ports or saved data."""
import json
import unittest
from unittest.mock import patch

from advisory import Forest
from lab import Lab
from project_check import project_check
from simulator import FAULTS, NETS


class ProjectTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = Forest()

    def setUp(self):
        with patch('lab.Forest', return_value=self.model):
            self.lab = Lab(':memory:')
        self.addCleanup(self.lab.close)

    def act(self, name, value=None):
        return self.lab.action(name, value, self.lab.id)

    def test_project_check_is_independent_and_repeatable(self):
        self.act('arm')
        self.act('pause')
        before = self.lab.state()
        saved = self.lab.export(self.lab.id, 'json')
        with patch('hardware.connect') as port:
            result = project_check(self.model)
            self.assertEqual(result, project_check(self.model))
            port.assert_not_called()
        self.assertTrue(result['passed'])
        self.assertGreater(result['normal'], result['eco'])
        self.assertGreater(result['eco'], 0)
        self.assertLess(result['alert'], result['limited'])
        self.assertLess(result['limited'], result['cutoff'])
        self.assertTrue(result['latched'] and result['restart'])
        self.assertEqual(self.lab.state(), before)
        self.assertEqual(self.lab.export(self.lab.id, 'json'), saved)

    def test_mode_selection_is_idempotent(self):
        self.act('arm')
        self.act('mode', 'ECO')
        self.act('mode', 'ECO')
        self.assertEqual(self.lab.sim.outputs(), (True, False))
        self.act('mode', 'NORMAL')
        self.act('mode', 'NORMAL')
        self.assertEqual(self.lab.sim.outputs(), (True, True))
        with self.assertRaises(ValueError):
            self.act('mode', 'unknown')
        self.act('source', 'hardware')
        with self.assertRaises(ValueError):
            self.act('mode', 'NORMAL')

    def test_same_time_controls_do_not_erase_trend_or_add_energy(self):
        self.act('pause')
        self.act('arm')
        self.act('fault', 'heat')
        prev = self.act('step')['current']
        self.assertGreater(prev['ai']['votes'], 10)
        for load in (40, 50, 55):
            row = self.act('load', load)['current']
            self.assertEqual(row['ai'], prev['ai'])
            self.assertEqual(row['wh'], prev['wh'])
        self.assertIsNone(self.act('wire', 'air')['current']['ai'])
        self.assertIsNone(self.act('restore')['current']['ai'])

    def test_faults_record_cutoff_and_recover_without_auto_restart(self):
        for fault in sorted(set(FAULTS) - {'normal'}):
            with self.subTest(fault=fault):
                self.act('reset', 80)
                self.act('pause')
                self.act('arm')
                state = self.act('fault', fault)
                for _ in range(30):
                    if state['local']['state'] == 'FAULT':
                        break
                    state = self.act('step')
                self.assertEqual(state['local']['state'], 'FAULT')
                self.assertEqual(self.lab.sim.outputs(), (False, False))
                self.assertEqual(self.act('restore')['local']['state'], 'FAULT')
                self.assertEqual(self.act('arm')['local']['state'], 'READY')
                self.assertEqual(self.lab.sim.outputs(), (False, False))
                record = json.loads(self.lab.export(self.lab.id, 'json'))
                self.assertTrue(any('Cutoff latched' in event['message'] for event in record['events']))

    def test_every_virtual_wire_can_be_reconnected(self):
        for name in sorted(NETS):
            with self.subTest(wire=name):
                self.act('reset', 80)
                self.act('arm')
                state = self.act('wire', name)
                self.assertIn(name, state['wires'])
                if name == 'usb':
                    self.assertIsNone(state['current'])
                restored = self.act('wire', name)
                self.assertEqual(restored['wires'], [])
                self.assertTrue(restored['current']['valid'])

    def test_range_input_charge_and_power_in_both_modes(self):
        self.act('reset', 80)
        self.act('pause')
        self.act('arm')
        for mode in ('NORMAL', 'ECO'):
            self.act('mode', mode)
            for _ in range(10):
                state = self.act('step')
            self.assertEqual(state['totals'][mode]['seconds'], 10)
        self.assertGreater(state['totals']['NORMAL']['wh'], state['totals']['ECO']['wh'])
        self.assertAlmostEqual(sum(t['wh'] for t in state['totals'].values()),
                               state['current']['wh'], places=8)
        self.assertLess(state['current']['soc'], 80)
