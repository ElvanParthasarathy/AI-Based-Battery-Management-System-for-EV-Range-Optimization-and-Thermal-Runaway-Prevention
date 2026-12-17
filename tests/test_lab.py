import csv,io,json,tempfile,time,unittest
from pathlib import Path
from unittest.mock import MagicMock, patch
from simulator import Simulator,NETS,condition
from hardware import decode
from lab import Lab
from advisory import Forest

def packet(**updates):
    data=dict(schema=1,source='hardware',seq=1,ms=1000,state='MONITOR',reason='',
              valid=True,eco=False,warn=False,motor_a=False,motor_b=False,
              tc=28.5,ta=27,v=3.91,bus=3.90,shunt_mV=10,i=.10,ah=.00001,wh=.00004)
    return (json.dumps(dict(data,**updates))+'\n').encode()

class RigTests(unittest.TestCase):
    def test_ready_eco_stop(self):
        a=Simulator()
        self.assertEqual(a.outputs(),(False,False))
        a.action('arm')
        self.assertEqual(a.outputs(),(True,True))
        normal=a.latest['i']
        a.action('eco')
        self.assertEqual(a.outputs(),(True,False))
        self.assertLess(a.latest['i'],normal)
        a.action('arm')
        self.assertEqual(a.outputs(),(False,False))

    def test_current_and_charge(self):
        a=Simulator(60)
        a.action('arm')
        r=a.latest
        self.assertAlmostEqual(r['bus']+r['shunt_mV']/1000,r['v'],places=4)
        a.tick()
        self.assertAlmostEqual(a.ah,r['i']/3600)
        self.assertAlmostEqual(a.wh,r['v']*r['i']/3600)
        self.assertAlmostEqual(a.soc,60-100*a.ah/2.5)
        a.action('arm')
        prev=a.ah
        a.tick()
        self.assertEqual(prev,a.ah)

    def test_heat_limit_and_reset(self):
        a=Simulator()
        a.action('arm')
        a.action('fault','heat')
        for _ in range(15):a.tick()
        self.assertEqual(a.latest['mode'],'LIMITED')
        self.assertEqual(a.outputs(),(True,False))
        for _ in range(9):a.tick()
        self.assertEqual(a.state,'FAULT')
        self.assertEqual(a.outputs(),(False,False))
        with self.assertRaises(ValueError):a.action('arm')
        a.action('restore')
        self.assertEqual(a.state,'FAULT')
        a.action('arm')
        self.assertEqual(a.state,'READY')
        a.action('arm')
        self.assertEqual(a.state,'RUNNING')

    def test_faults(self):
        for fault in ['sag','over','high','probe','ina','ambient','stall','stop','freeze']:
            with self.subTest(fault=fault):
                a=Simulator()
                a.action('arm')
                a.action('fault',fault)
                a.tick();a.tick()
                self.assertEqual(a.state,'FAULT')
                self.assertEqual(a.outputs(),(False,False))
                self.assertEqual(a.ah,0)
                if fault in ['probe','ina','freeze']:
                    self.assertFalse(a.latest['valid'])
                    self.assertIsNone(a.latest['v'])

    def test_signal_loss(self):
        for wire in ['cell','air','sda','scl','plus','pack']:
            a=Simulator()
            a.action('arm');a.action('wire',wire)
            self.assertEqual(a.state,'FAULT')
            a.action('wire',wire)
            self.assertEqual(a.state,'FAULT')

    def test_wire_effects(self):
        for w in NETS:
            a=Simulator()
            a.action('arm');a.action('wire',w)
            self.assertIn(w,a.open)
            if w in ('a','ma','stby','vm'):self.assertFalse(a.outputs()[0])
            if w in ('b','mb','stby','vm'):self.assertFalse(a.outputs()[1])
            a.action('wire',w)
            self.assertNotIn(w,a.open)

    def test_limits(self):
        self.assertEqual(condition(3.2,.35,40,27),'')
        self.assertEqual(condition(4.25,.35,44,27),'')
        self.assertTrue(condition(4.251,.35,44,27))
        self.assertTrue(condition(4.25,.351,44,27))
        self.assertTrue(condition(4.25,.35,45,27))

    def test_empty_charge_never_auto_arms(self):
        a=Simulator(1)
        self.assertFalse(a.ready())
        self.assertEqual(a.state,'FAULT')

class DataTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls): cls.forest=Forest()
    def setUp(self):
        p=patch('lab.Forest',return_value=self.forest)
        p.start()
        self.addCleanup(p.stop)
        self.l=Lab(':memory:')
        self.addCleanup(self.l.close)
    def action(self,k,v=None):return self.l.action(k,v,self.l.id)

    def test_usb_does_not_switch_off_controller(self):
        self.action('arm')
        n=self.l.total
        self.action('wire','usb')
        for _ in range(4):
            self.l.sim.tick();self.l.sync()
        state=self.l.state()
        self.assertIsNone(state['current'])
        self.assertTrue(state['local']['motor_a'])
        self.assertEqual(state['total'],n)
        self.action('wire','usb')
        self.assertIsNone(self.l.state()['current']['ai'])

    def test_forest(self):
        self.action('arm');self.action('fault','heat')
        self.l.sim.tick();self.l.sync()
        self.assertGreater(self.l.state()['current']['ai']['votes'],10)
        self.assertEqual(self.l.sim.state,'RUNNING')
        self.assertEqual(sum(self.forest.report['forest'].values()),280)
        self.action('fault','probe')
        self.assertIsNone(self.l.state()['current']['ai'])

    def test_bad_records(self):
        for line in [b'boot',b'{',b'{}',packet(i=float('nan')),packet(tc=85),packet(ta=-127),packet(motor_a=True),packet(valid=1),packet(v=1),packet(source='synthetic'),packet(seq=-10),packet(ms=float('inf'))]:
            with self.assertRaises(ValueError):decode(line)
        self.assertIsNone(decode(packet(valid=False,state='FAULT',reason='Cell probe missing'))['tc'])

    def test_monitor_session(self):
        old=self.l.id
        self.action('source','hardware')
        with self.assertRaises(ValueError):self.action('arm')
        with self.assertRaises(ValueError):self.action('fault','heat')
        with self.assertRaises(ValueError):self.l.action('source','synthetic',old)
        with patch('lab.hardware.connect') as open_port:
            self.action('connect','test')
            stream=open_port.return_value
            part=packet()
            stream.read.side_effect=[b'boot log\n'+part[:10],part[10:]+packet(seq=2,ms=2000),OSError('test removed')]
            self.l.step()
            self.assertIsNone(self.l.state()['current'])
            self.l.step()
            state=self.l.state()
            self.assertEqual(state['source'],'hardware')
            self.assertEqual(state['current']['v'],3.91)
            self.assertIsNone(state['current']['soc'])
            self.assertIsNone(state['current']['ai'])
            self.assertEqual(state['total'],2)
            self.assertEqual(state['bad'],1)
            self.l.seen-=4
            self.assertIsNone(self.l.state()['current'])
            self.l.step()
            self.assertFalse(self.l.state()['link'])
            stream.write.assert_not_called()
            self.assertEqual(self.l.source,'hardware')

    def test_reboot_and_replay(self):
        self.action('source','hardware')
        self.l.receive(packet()+packet()+packet(ms=2000,seq=2))
        self.assertEqual(self.l.bad,1)
        old=self.l.id
        self.l.receive(packet(ms=1000,seq=0)+packet(ms=2000,seq=1))
        self.assertNotEqual(old,self.l.id)
        self.assertEqual(self.l.total,2)
        self.assertEqual(len(json.loads(self.l.export(old,'json'))['samples']),2)

    def test_monitor_uses_selected_baud_and_preserves_timestamped_raw_frames(self):
        self.action('source', 'hardware')
        with patch('lab.hardware.connect') as open_port:
            self.action('connect', {'port': 'COM7', 'baud': 230400})
            open_port.assert_called_once_with('COM7', baud=230400)
            self.l.receive(b'rst:0x1 (POWERON_RESET)\n')
            self.assertIn('230400 baud', self.l.state()['note'])
            frame = packet(extra='x' * 400)
            self.l.receive(frame)
            self.l.receive(packet(seq=0, ms=1))
            state = self.l.state()
            self.assertEqual(state['baud'], 230400)
            self.assertEqual(state['serialLog'][1], frame.decode().strip())
            self.assertEqual([entry['text'] for entry in state['serialEntries']], state['serialLog'])
            for entry in state['serialEntries']:
                self.assertRegex(entry['ts'], r'^\d{2}:\d{2}:\d{2}\.\d{3}$')
            open_port.return_value.write.assert_not_called()

    def test_history_and_export(self):
        self.action('arm')
        for _ in range(4):self.l.sim.tick();self.l.sync()
        self.action('eco')
        for _ in range(2):self.l.sim.tick();self.l.sync()
        old=self.l.id
        self.assertEqual(self.l.totals['NORMAL']['seconds'],4)
        self.assertEqual(self.l.totals['ECO']['seconds'],2)
        self.action('reset',67)
        rows=list(csv.DictReader(io.StringIO(self.l.export(old,'csv').decode('utf-8-sig'))))
        self.assertEqual(len(rows),9)
        self.assertEqual(rows[-1]['mode'],'ECO')
        self.assertEqual(self.l.state()['current']['soc'],67)
        self.assertEqual(len(self.l.runs()),2)

    def test_reopen_database(self):
        with tempfile.TemporaryDirectory() as tmp:
            p=Path(tmp)/'demo.db'
            a=Lab(p);a.close()
            b=Lab(p)
            self.assertEqual(len(b.runs()),2)
            b.close()

    def test_port_classification_and_rom_banner(self):
        import hardware
        self.assertEqual(hardware.classify_port('Silabser0'), ('usb', 'CP210x USB-UART', True))
        self.assertEqual(hardware.classify_port('BthModem0'), ('bluetooth', 'Bluetooth Serial', False))
        self.action('source','hardware')
        with patch('lab.hardware.connect'):
            self.action('connect','COM3')
            self.l.receive(b'ets Jul 29 2019 12:21:46\nrst:0x1 (POWERON_RESET),boot:0x13\n' + packet())
            state=self.l.state()
            self.assertEqual(state['total'],1)
            self.assertEqual(state['bad'],0)
            self.assertEqual(state['current']['v'],3.91)

    def test_hardware_oled_display_only_and_safety_boundary(self):
        fake=MagicMock()
        self.action('source','hardware')
        with patch('lab.hardware.connect',return_value=fake):
            self.action('connect','COM6')
            self.action('oled_text','JEKEL\nTEST|1')
            fake.write.assert_called_with(b'OLED_TXT:JEKEL|TEST/1\n')
            hex_bmp='00'*1024
            self.action('oled_bmp',hex_bmp)
            fake.write.assert_called_with(b'OLED_BMP:'+hex_bmp.encode('ascii')+b'\n')
            self.action('oled_mode','BMS')
            fake.write.assert_called_with(b'OLED_BMS\n')
            with self.assertRaises(ValueError):self.action('oled_bmp','bad')
            with self.assertRaises(ValueError):self.action('arm')
            with self.assertRaises(ValueError):self.action('mode','ECO')

    def test_hardware_bench_dual_control(self):
        fake=MagicMock()
        self.action('source','hardware')
        with patch('lab.hardware.connect',return_value=fake):
            self.action('connect','COM6')
            self.l.receive(packet(fw_ver='2.1.0-bench',state='READY'))
            self.assertTrue(self.l.state()['ready'])
            self.action('arm')
            fake.write.assert_called_with(b'CMD:ARM\n')
            self.action('eco')
            fake.write.assert_called_with(b'CMD:ECO\n')
            self.action('mode','ECO')
            fake.write.assert_called_with(b'CMD:ECO_ON\n')
            self.action('mode','NORMAL')
            fake.write.assert_called_with(b'CMD:NORMAL\n')
            self.action('fault','stop')
            fake.write.assert_called_with(b'CMD:STOP\n')
            with self.assertRaises(ValueError):self.action('fault','heat')

if __name__=='__main__':unittest.main()

