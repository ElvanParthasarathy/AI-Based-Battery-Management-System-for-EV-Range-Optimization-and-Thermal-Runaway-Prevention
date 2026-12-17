"""Own one simulated, virtual QEMU, or physical source at a time. Persist each run independently."""
import csv
import io
import json
import re
import sqlite3
import threading
import time
from datetime import datetime, timezone

from advisory import Forest
from analytics import (
    Ekf2RcBias,
    compute_battery_analytics,
    compute_range_analytics,
    explain_thermal_risk,
)
import hardware
from qemu_bridge import QemuSerialStream, QemuVirtualBridge
from simulator import NETS, Simulator, condition


def now():
    return datetime.now(timezone.utc).isoformat(timespec='seconds')


def clean_cell(x):
    return "'" + x if isinstance(x, str) and x.lstrip().startswith(('=', '+', '-', '@')) else x


BOOT_PREFIXES = (
    b'ets ', b'rst:', b'configsip:', b'clk_drv:', b'mode:', b'load:', b'entry ',
    b'Waiting', b'SPI_FAST_FLASH_BOOT', b'ESP-ROM:', b'Build:', b'clk_div:', b'spi_flash:',
)


class Lab:
    def __init__(self, path, research=None):
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False)
        self.db.executescript('''
          PRAGMA journal_mode=WAL;
          CREATE TABLE IF NOT EXISTS runs(id INTEGER PRIMARY KEY, started TEXT, source TEXT, initial REAL, n INTEGER DEFAULT 0);
          CREATE TABLE IF NOT EXISTS frames(run INTEGER, seq INTEGER, received TEXT, json TEXT, PRIMARY KEY(run,seq));
          CREATE TABLE IF NOT EXISTS events(run INTEGER, sec INTEGER, message TEXT);
          CREATE INDEX IF NOT EXISTS by_run ON events(run);
        ''')
        self.forest = Forest()
        self.research = research or self.forest
        self.device = None
        self.port = ''
        self.baud = 115200
        self.qemu_bridge = None
        self.qemu_profile = ''
        self.serial_log = []
        self.serial_entries = []
        self.speed = 1
        self.ekf = Ekf2RcBias()
        self.thermal_history = []
        self._analytics_cache = {}
        self.new_run(True)

    def new_run(self, mode=True, initial=80):
        if mode is True:
            source = 'synthetic'
        elif mode is False:
            source = 'hardware'
        elif mode in ('synthetic', 'hardware', 'qemu'):
            source = mode
        else:
            raise ValueError('Unknown source.')
        self.sim = Simulator(initial) if source == 'synthetic' else None
        self.source = source
        self.paused = False
        self.preview = False
        self.preview_start = 0
        self.buf = b''
        self.total = 0
        self.bad = 0
        self.seen = 0.0
        self.note = ''
        self.history = []
        self.events = []
        self.serial_log = []
        self.serial_entries = []
        self.thermal_history = []
        self.ekf = Ekf2RcBias()
        self._analytics_cache.pop(source, None)
        self.totals = {m: dict(seconds=0, wh=0.0) for m in ('NORMAL', 'ECO', 'LIMITED')}
        self.next = time.monotonic() + 1 / self.speed
        run_initial = initial if (source == 'synthetic' or (source == 'qemu' and self.qemu_bridge)) else None
        self.id = self.db.execute(
            'INSERT INTO runs(started,source,initial) VALUES (?,?,?)',
            (now(), self.source, run_initial),
        ).lastrowid
        if self.sim:
            self.sync()
        elif self.source == 'qemu':
            self.event(0, 'Virtual ESP32 ready. Waiting for emulated serial frames.')
        else:
            self.event(0, 'Hardware mode. Waiting for verified serial frames.')
        self.db.commit()

    def event(self, sec, msg):
        self.events.append({'sec': sec, 'message': msg})
        self.events = self.events[-100:]
        self.db.execute('INSERT INTO events VALUES (?,?,?)', (self.id, sec, msg))

    def sync(self):
        s = self.sim
        for sec, msg in s.events:
            self.event(sec, msg)
        s.events.clear()
        if 'usb' in s.open:
            return
        if not self.history or self.history[-1]['seq'] != s.latest['seq']:
            self.record(dict(s.latest))

    def record(self, row):
        last = self.history[-1] if self.history else None
        # Serial observations never feed the controller. Start a fresh pair
        # after opt-in, reconnect, a rejected frame or a stale interval.
        if self.sim:
            row.setdefault('soc_source', 'simulator')
            dt_ms = (row['ms'] - last['ms']) if (last and row['ms'] >= last['ms']) else 1000
            sim_ekf, sim_conf = self.ekf.update(
                row.get('v'), row.get('i'), bool(row.get('valid')), dt_ms, row.get('state') == 'FAULT', row.get('tc')
            )
            row['soc_ekf'] = sim_ekf
            row['soc_conf'] = sim_conf
            row['ekf_bias'] = round(self.ekf.i_bias * 1000.0, 2)
            row.setdefault('diag', {'ina_ok': row.get('valid'), 'cell_ok': row.get('valid'), 'air_ok': row.get('valid'), 'dt_ms': dt_ms, 'jitter_ms': 0, 'free_heap': None})
        row['ai'] = None
        if self.sim or (self.source == 'qemu' and self.qemu_bridge):
            row['ai'] = self.forest.advise(last, row)
        elif self.preview and self.total > self.preview_start and time.monotonic() - self.seen < 3:
            row['ai'] = self.research.advise(last, row)
        # A control action is logged in the same second. It is not a new
        # temperature interval and should not erase the last valid trend.
        if (self.sim and last and last['valid'] and row['valid'] and
                row['ms'] == last['ms'] and row['seq'] == last['seq'] + 1 and
                row['tc'] == last['tc'] and row['ta'] == last['ta']):
            row['ai'] = last['ai']
        risk_info = explain_thermal_risk(last, row, row['ai'])
        row['thermal_risk'] = risk_info
        prev_level = last.get('thermal_risk', {}).get('levelCode', 0) if last else 0
        if risk_info['levelCode'] != prev_level and (risk_info['levelCode'] >= 1 or prev_level >= 1):
            self.thermal_history.append({
                'sec': row['ms'] // 1000,
                'level': risk_info['level'],
                'votes': risk_info.get('votes', 0),
                'tc': row.get('tc'),
                'slope': risk_info.get('slope', 0.0),
                'reason': risk_info['reasons'][0] if risk_info['reasons'] else '',
            })
            self.thermal_history = self.thermal_history[-25:]
        if last and last['valid'] and row['valid'] and last['mode'] in self.totals:
            dt = (row['ms'] - last['ms']) / 1000
            if 0 < dt <= 1.6 and row['seq'] == last['seq'] + 1 and not last['disconnected']:
                tot = self.totals[last['mode']]
                tot['seconds'] += dt
                tot['wh'] += max(0, row['wh'] - last['wh'])
        self.seen = time.monotonic()
        self.history.append(row)
        self.history = self.history[-180:]
        self.total += 1
        self.db.execute('INSERT INTO frames VALUES (?,?,?,?)', (self.id, row['seq'], now(), json.dumps(row, allow_nan=False)))
        self.db.execute('UPDATE runs SET n=n+1 WHERE id=?', (self.id,))
        if self.total <= 2 or self.total % 5 == 0:
            self._analytics_cache.pop(self.source, None)

    def receive(self, data):
        if self.sim:
            raise ValueError('Cannot mix data sources.')
        self.buf += data
        while b'\n' in self.buf:
            line, self.buf = self.buf.split(b'\n', 1)
            stripped = line.strip()
            if not stripped:
                continue
            text_line = stripped.decode('utf-8', errors='replace')[:1500]
            ts_str = datetime.now().isoformat(timespec='milliseconds').split('T', 1)[1]
            self.serial_log.append(text_line)
            self.serial_log = self.serial_log[-120:]
            if not hasattr(self, 'serial_entries'):
                self.serial_entries = []
            self.serial_entries.append({'ts': ts_str, 'text': text_line})
            self.serial_entries = self.serial_entries[-120:]
            if not self.history and stripped.startswith(BOOT_PREFIXES):
                self.note = (
                    'Virtual ESP32 booting in QEMU. Waiting for first frame.'
                    if self.source == 'qemu'
                    else f'ESP32 booting at {self.baud} baud. Waiting for first frame.'
                )
                continue
            try:
                row = hardware.decode(stripped)
            except (ValueError, TypeError, OverflowError, RecursionError):
                self.bad += 1
                self.preview_start = self.total
                continue
            if self.source == 'qemu':
                row['source'] = 'qemu'
                if self.qemu_bridge:
                    row['scenario'] = self.qemu_bridge.fault
                    row['disconnected'] = ' '.join(sorted(self.qemu_bridge.open))
                    row['load'] = self.qemu_bridge.load
                    if row['valid'] and row.get('soc') is None:
                        row['soc'] = round(self.qemu_bridge.soc, 6)
                else:
                    row['scenario'] = 'qemu-bare'
            last = self.history[-1] if self.history else None
            if last and row['seq'] <= last['seq']:
                if row['ms'] < last['ms'] or (row['seq'] == 0 and last['seq'] > 0):
                    rest = self.buf
                    saved_log = list(self.serial_log)
                    saved_entries = list(getattr(self, 'serial_entries', []))
                    self.new_run(self.source, self.qemu_bridge.initial if self.qemu_bridge else 80)
                    self.buf = rest
                    self.serial_log = saved_log
                    self.serial_entries = saved_entries
                    self.event(0, 'Controller restarted. New run opened.')
                    last = None
                else:
                    self.bad += 1
                    self.preview_start = self.total
                    continue
            if last and row['ms'] <= last['ms']:
                self.bad += 1
                self.preview_start = self.total
                continue
            if self.source == 'qemu' and self.qemu_bridge and 'usb' in self.qemu_bridge.open:
                self.seen = time.monotonic()
                continue
            if not last or (row['state'], row['reason'], row['mode']) != (last['state'], last['reason'], last['mode']):
                self.event(row['ms'] // 1000, ' '.join([row['state'], row['mode'], row['reason']]).strip())
            self.note = ''
            self.record(row)
        if len(self.buf) > 1500:
            self.bad += 1
            self.preview_start = self.total
            self.buf = b''

    def disconnect(self):
        self.preview = False
        self.preview_start = self.total
        if self.device:
            try:
                self.device.close()
            except OSError:
                pass
        if self.qemu_bridge:
            try:
                self.qemu_bridge.close()
            except OSError:
                pass
        self.device = None
        self.qemu_bridge = None
        self.qemu_profile = ''
        self.port = ''
        self.buf = b''
        self.seen = 0.0

    def step(self):
        with self.lock:
            if self.sim:
                t = time.monotonic()
                if self.paused or t < self.next:
                    return
                count = min(self.speed, max(1, int((t - self.next) * self.speed) + 1))
                for _ in range(count):
                    self.sim.tick()
                    self.sync()
                self.next = max(t, self.next + count / self.speed)
            elif self.device:
                if self.qemu_bridge:
                    self.qemu_bridge.step()
                try:
                    data = self.device.read(4096)
                    if not data:
                        return
                    self.receive(data)
                except OSError as e:
                    was_qemu = self.source == 'qemu'
                    self.disconnect()
                    self.note = ('Virtual ESP32 stopped. ' if was_qemu else 'USB lost. ') + str(e)
                    self.event(self.elapsed(), self.note)
            self.db.commit()

    def action(self, cmd, value=None, session=None):
        with self.lock:
            if session != self.id:
                raise ValueError('Run changed. Refresh and try again.')
            if cmd == 'source':
                if value not in ('synthetic', 'hardware', 'qemu'):
                    raise ValueError('Unknown source.')
                if value != self.source:
                    self.disconnect()
                    self.speed = 1
                    self.new_run(value)
            elif cmd == 'connect' and self.source == 'hardware':
                if isinstance(value, dict):
                    target_port = value.get('port', '')
                    baud = int(value.get('baud', 115200))
                else:
                    target_port = value
                    baud = 115200
                self.disconnect()
                self.device = hardware.connect(target_port, baud=baud)
                self.baud = baud
                self.port = target_port
                self.new_run('hardware')
                self.event(0, f'Listening to {target_port} at {baud} baud.')
            elif cmd == 'connect_qemu' and self.source == 'qemu':
                if not isinstance(value, dict):
                    raise ValueError('Invalid QEMU connection configuration.')
                port = value.get('port')
                bridge_port = value.get('bridgePort')
                profile = value.get('profile', 'production')
                if profile not in ('production', 'virtual'):
                    raise ValueError('Unknown QEMU profile.')
                initial = value.get('initial', 80)
                load = value.get('load', 50)
                drive = bool(value.get('drive', profile == 'virtual'))
                wires = value.get('wires') or []
                self.disconnect()
                self.device = QemuSerialStream(port)
                self.qemu_profile = profile
                self.port = 'QEMU ESP32 · Virtual Circuit' if profile == 'virtual' else 'QEMU ESP32 · Bare Board'
                if profile == 'virtual' and bridge_port:
                    self.qemu_bridge = QemuVirtualBridge(
                        bridge_port,
                        initial=initial,
                        load=load,
                        drive=drive,
                        open_wires=set(wires),
                    )
                self.new_run('qemu', initial)
                self.event(
                    0,
                    'Virtual ESP32 booted with simulated circuit bridge.'
                    if self.qemu_bridge
                    else 'Virtual ESP32 booted with production firmware (bare board).',
                )
            elif cmd == 'disconnect' and not self.sim:
                self.disconnect()
                self.event(self.elapsed(), 'Virtual ESP32 disconnected.' if self.source == 'qemu' else 'Serial port closed.')
            elif cmd == 'preview' and not self.sim:
                if type(value) is not bool or not self.device:
                    raise ValueError('Connect a monitor first.')
                self.preview = value
                self.preview_start = self.total
                self.event(self.elapsed(), 'Research overlay enabled.' if value else 'Research overlay disabled.')
            elif self.source == 'qemu' and self.qemu_bridge and cmd in (
                'arm', 'eco', 'mode', 'fault', 'load', 'wire', 'wires', 'drive', 'restore', 'reset'
            ):
                if cmd == 'reset':
                    if type(value) not in (int, float) or not 1 <= value <= 100:
                        raise ValueError('Invalid initial charge.')
                    self.qemu_bridge.initial = float(value)
                    self.qemu_bridge.ah = 0.0
                    self.qemu_bridge.tc = 29.0
                    self.qemu_bridge.ta = 27.0
                    self.qemu_bridge.fault = 'normal'
                    self.qemu_bridge.fault_age = 0
                    self.qemu_bridge.push()
                    self.new_run('qemu', value)
                    self.event(0, f'Virtual battery reset to {value}%.')
                elif cmd == 'mode':
                    last = self.history[-1] if self.history else None
                    if value not in ('NORMAL', 'ECO'):
                        raise ValueError('Unknown motor mode.')
                    if last and last.get('state') == 'RUNNING' and last.get('eco') == (value == 'ECO'):
                        pass
                    else:
                        msg = self.qemu_bridge.action(cmd, value)
                        self.event(self.elapsed(), msg)
                else:
                    msg = self.qemu_bridge.action(cmd, value)
                    self.event(self.elapsed(), msg)
            elif cmd == 'oled_text' and self.source == 'hardware':
                if not self.device or not hasattr(self.device, 'write'):
                    raise ValueError('Connect physical ESP32 over USB first.')
                raw = '' if value is None else str(value)
                lines = [re.sub(r'[^\x20-\x7e]', '?', line).replace('|', '/')[:21] for line in raw.replace('\r\n', '\n').split('\n')[:4]]
                payload = '|'.join(lines)
                self.device.write(b'OLED_TXT:' + payload.encode('ascii') + b'\n')
                self.event(self.elapsed(), f'OLED display updated: {payload or "(blank)"}')
            elif cmd == 'oled_bmp' and self.source == 'hardware':
                if not self.device or not hasattr(self.device, 'write'):
                    raise ValueError('Connect physical ESP32 over USB first.')
                hex_str = str(value or '').strip()
                if not re.fullmatch(r'[0-9a-fA-F]{2048}', hex_str):
                    raise ValueError('Invalid 128x64 OLED bitmap payload.')
                self.device.write(b'OLED_BMP:' + hex_str.encode('ascii') + b'\n')
                self.event(self.elapsed(), 'OLED bitmap updated.')
            elif cmd == 'oled_mode' and self.source == 'hardware':
                if not self.device or not hasattr(self.device, 'write'):
                    raise ValueError('Connect physical ESP32 over USB first.')
                mode = str(value or '').upper()
                if mode not in ('BMS',):
                    raise ValueError('Unsupported OLED mode.')
                self.device.write(b'OLED_BMS\n')
                self.event(self.elapsed(), 'OLED restored to BMS telemetry.')
            elif self.source == 'hardware' and self._is_bench_hardware() and cmd in ('arm', 'eco', 'mode', 'fault'):
                if cmd == 'arm':
                    self.device.write(b'CMD:ARM\n')
                    self.event(self.elapsed(), 'Sent ARM toggle to hardware.')
                elif cmd == 'eco':
                    self.device.write(b'CMD:ECO\n')
                    self.event(self.elapsed(), 'Sent ECO toggle to hardware.')
                elif cmd == 'mode':
                    if value not in ('NORMAL', 'ECO'):
                        raise ValueError('Unknown motor mode.')
                    self.device.write(b'CMD:ECO_ON\n' if value == 'ECO' else b'CMD:NORMAL\n')
                    self.event(self.elapsed(), f'Sent {value} mode to hardware.')
                elif cmd == 'fault':
                    if value != 'stop':
                        raise ValueError('Only emergency stop is supported on hardware.')
                    self.device.write(b'CMD:STOP\n')
                    self.event(self.elapsed(), 'Sent emergency stop to hardware.')
            elif not self.sim:
                raise ValueError('Hardware monitoring is read-only.')
            elif cmd == 'reset':
                if type(value) not in (int, float) or not 1 <= value <= 100:
                    raise ValueError('Invalid initial charge.')
                self.new_run(True, value)
            elif cmd == 'speed':
                if value not in (1, 5, 20, 60):
                    raise ValueError('Unknown speed.')
                self.speed = value
                self.next = time.monotonic() + 1 / self.speed
            elif cmd == 'pause':
                self.paused = not self.paused
                self.next = time.monotonic() + 1 / self.speed
            elif cmd == 'step' and self.paused:
                self.sim.tick()
                self.sync()
            else:
                self.sim.action(cmd, value)
                self.sync()
            self.db.commit()
            return self.state()

    def _is_bench_hardware(self):
        if self.source != 'hardware' or not self.device or not hasattr(self.device, 'write'):
            return False
        last = self.history[-1] if self.history else None
        if not last:
            return False
        fw_ver = (last.get('diag') or {}).get('fw_ver')
        return isinstance(fw_ver, str) and 'bench' in fw_ver.lower()

    def elapsed(self):
        return self.sim.sec if self.sim else (self.history[-1]['ms'] // 1000 if self.history else 0)

    def state(self):
        with self.lock:
            s = self.sim
            qb = self.qemu_bridge
            last = self.history[-1] if self.history else None
            if s:
                link = bool('usb' not in s.open)
            elif qb:
                link = bool(self.device) and ('usb' not in qb.open)
            else:
                link = bool(self.device)
            stale = not link or not last or (
                s.sec - last['ms'] / 1000 >= 3 if s else time.monotonic() - self.seen >= 3
            )
            if not s and not qb and last and (not self.preview or self.total <= self.preview_start):
                last = dict(last, ai=None)
            local = s.latest if s else (None if stale else last)
            wires = sorted(s.open) if s else (sorted(qb.open) if qb else [])
            ready = (
                s.ready() if s else (
                    bool(
                        self.device and last and last['valid'] and not last['warn']
                        and qb.fault == 'normal' and 'arm' not in qb.open
                        and not condition(last['v'], last['i'], last['tc'], last['ta'])
                    )
                    if qb else bool(
                        self._is_bench_hardware() and not stale and last and last['valid'] and not last['warn']
                    )
                )
            )
            report = (self.forest if (s or qb) else self.research).report
            prev_row = self.history[-2] if len(self.history) >= 2 else None
            ref_row = None if stale else last
            hw_ai = (ref_row.get('hw_ai') if ref_row else None)
            diag = dict((ref_row.get('diag') if ref_row else None) or {})
            diag['badFrames'] = self.bad
            thermal_risk = explain_thermal_risk(prev_row, ref_row, ref_row.get('ai') if ref_row else None)
            if self.source not in self._analytics_cache:
                self._analytics_cache[self.source] = compute_battery_analytics(self.db, self.source, self.history)
            battery_analytics = self._analytics_cache[self.source]
            init_soc = s.initial if s else (qb.initial if qb else None)
            range_analytics = compute_range_analytics(self.totals, local, init_soc)
            return dict(
                id=self.id,
                source=self.source,
                qemuProfile=self.qemu_profile,
                port=self.port,
                baud=self.baud,
                note=self.note,
                bad=self.bad,
                link=link,
                stale=stale,
                current=None if stale else last,
                local=local,
                sec=self.elapsed(),
                total=self.total,
                speed=self.speed,
                paused=self.paused,
                load=s.load if s else (qb.load if qb else None),
                initial=s.initial if s else (qb.initial if qb else None),
                scenario=s.fault if s else (qb.fault if qb else ('qemu-bare' if self.source == 'qemu' else 'hardware')),
                wires=wires,
                nets=sorted(NETS),
                ready=ready,
                drive=qb.drive if qb else False,
                oled={'ok': qb.oled_ok, 'lines': qb.oled_lines} if qb else None,
                serialLog=self.serial_log[-80:] if not s else [],
                serialEntries=getattr(self, 'serial_entries', [])[-80:] if not s else [],
                report=report,
                preview=bool((self.preview or qb) and link),
                totals=self.totals,
                embeddedAi=hw_ai,
                thermalRisk=thermal_risk,
                thermalHistory=self.thermal_history[-12:][::-1],
                diagnostics=diag,
                batteryAnalytics=battery_analytics,
                rangeAnalytics=range_analytics,
                events=self.events[-30:][::-1],
                history=[
                    {k: r.get(k) for k in ('v', 'i', 'w', 'tc', 'ta', 'ms', 'seq', 'valid', 'state', 'mode', 'soc', 'soc_ekf', 'soc_conf', 'ekf_bias')}
                    for r in self.history[-125:]
                ],
            )

    def runs(self):
        with self.lock:
            return [
                dict(id=a, started=b, source=c, initial=d, n=e)
                for a, b, c, d, e in self.db.execute(
                    'SELECT id,started,source,initial,n FROM runs WHERE n>0 ORDER BY id DESC'
                )
            ]

    def export(self, run, kind):
        with self.lock:
            header = self.db.execute('SELECT started,source,initial FROM runs WHERE id=?', (run,)).fetchone()
            if not header:
                raise ValueError('Unknown run')
            rows = self.db.execute('SELECT received,json FROM frames WHERE run=? ORDER BY seq', (run,)).fetchall()
            events = self.db.execute('SELECT sec,message FROM events WHERE run=? ORDER BY rowid', (run,)).fetchall()
        if kind == 'json':
            return json.dumps(
                dict(
                    run=run,
                    started=header[0],
                    source=header[1],
                    initial=header[2],
                    events=[dict(sec=a, message=b) for a, b in events],
                    samples=[dict(received=t, **json.loads(r)) for t, r in rows],
                ),
                indent=2,
            ).encode()
        buf = io.StringIO(newline='')
        out = csv.writer(buf)
        keys = 'source seq ms valid state reason mode warn motor_a motor_b scenario disconnected load v i tc ta w soc ah wh bus shunt_mV'.split()
        out.writerow(['run', 'received_utc', 'initial_pct', *keys, 'heat_votes', 'trees', 'slope_C_s', 'training_source'])
        for t, raw in rows:
            d = json.loads(raw)
            ai = d['ai'] or {}
            out.writerow([
                run,
                t,
                header[2],
                *[clean_cell(d[k]) for k in keys],
                ai.get('votes'),
                ai.get('trees', 21 if ai else None),
                ai.get('slope'),
                ai.get('origin', 'synthetic' if ai else ''),
            ])
        return buf.getvalue().encode('utf-8-sig')

    def close(self):
        with self.lock:
            self.disconnect()
            self.db.close()
