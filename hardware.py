"""Read-only local serial transport. Only a user-selected enumerated port is opened."""
import json, math, os, re


def classify_port(name, hwid=''):
    raw = f'{name} {hwid}'.lower()
    if any(k in raw for k in ('bth', 'bluetooth', 'rfcomm')):
        return 'bluetooth', 'Bluetooth Serial', False
    if 'vid_303a' in raw or '303a:' in raw or 'jtag/serial' in raw:
        return 'usb', 'Espressif USB Serial', True
    if any(k in raw for k in ('silab', 'cp210', 'vid_10c4', '10c4:')):
        return 'usb', 'CP210x USB-UART', True
    if any(k in raw for k in ('ch343', 'ch9102', 'pid_55d3', 'pid_55d4', ':55d3', ':55d4')):
        return 'usb', 'CH343/CH9102 USB-UART', True
    if any(k in raw for k in ('ch34', 'wch', 'vid_1a86', '1a86:')):
        return 'usb', 'CH340 USB-UART', True
    if any(k in raw for k in ('ftdi', 'vcp', 'vid_0403', '0403:')):
        return 'usb', 'FTDI USB-UART', True
    if any(k in raw for k in ('usbser', 'usb', 'esp32', 'ttyacm', 'ttyusb')):
        return 'usb', 'USB Serial', True
    return 'serial', name, False


def _infer_port_meta(name, hwid=''):
    raw = f'{name} {hwid}'.lower()
    vid_m = re.search(r'vid_([0-9a-f]{4})', raw) or re.search(r'([0-9a-f]{4}):[0-9a-f]{4}', raw)
    pid_m = re.search(r'pid_([0-9a-f]{4})', raw) or re.search(r'[0-9a-f]{4}:([0-9a-f]{4})', raw)
    vid = vid_m.group(1).upper() if vid_m else ''
    pid = pid_m.group(1).upper() if pid_m else ''
    iface = 'native-usb' if vid == '303A' and pid == '1001' else ('usb-uart' if vid in ('10C4', '1A86', '0403', '303A') or 'usb' in raw else 'serial')
    return vid, pid, iface


def _win32_usb_port_metadata():
    if os.name != 'nt':
        return {}
    import winreg
    meta = {}
    try:
        with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'SYSTEM\CurrentControlSet\Enum\USB') as root:
            for i in range(winreg.QueryInfoKey(root)[0]):
                vid_pid = winreg.EnumKey(root, i)
                try:
                    with winreg.OpenKey(root, vid_pid) as vp:
                        for j in range(winreg.QueryInfoKey(vp)[0]):
                            inst = winreg.EnumKey(vp, j)
                            try:
                                with winreg.OpenKey(vp, inst) as dev:
                                    with winreg.OpenKey(dev, 'Device Parameters') as dp:
                                        pname, _ = winreg.QueryValueEx(dp, 'PortName')
                                    if isinstance(pname, str) and re.fullmatch(r'COM[0-9]+', pname):
                                        friendly = ''
                                        try:
                                            friendly, _ = winreg.QueryValueEx(dev, 'FriendlyName')
                                        except OSError:
                                            pass
                                        meta[pname] = {'hwid': vid_pid, 'friendly': str(friendly)}
                            except OSError:
                                pass
                except OSError:
                    pass
    except OSError:
        pass
    return meta


def port_sort_key(item):
    parts = [int(s) if s.isdigit() else s for s in re.split(r'(\d+)', item['port'])]
    return (0 if item['usb'] else 1 if item['kind'] != 'bluetooth' else 2, parts)


def ports():
    if os.name == 'nt':
        import winreg
        usb_meta = _win32_usb_port_metadata()
        result = []
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r'HARDWARE\DEVICEMAP\SERIALCOMM') as key:
                for i in range(winreg.QueryInfoKey(key)[1]):
                    name, port, _ = winreg.EnumValue(key, i)
                    if re.fullmatch('COM[0-9]+', port):
                        short = name.split(chr(92))[-1]
                        extra = usb_meta.get(port, {})
                        friendly = extra.get('friendly', '')
                        hwid = extra.get('hwid', '')
                        kind, label, usb = classify_port(f'{short} {friendly}', hwid)
                        vid, pid, iface = _infer_port_meta(f'{short} {friendly}', hwid)
                        result.append({
                            'port': port,
                            'name': friendly or short,
                            'label': label,
                            'kind': kind,
                            'usb': usb,
                            'vid': vid,
                            'pid': pid,
                            'usbInterface': iface,
                        })
        except OSError:
            pass
        result.sort(key=port_sort_key)
        return result
    try:
        from serial.tools.list_ports import comports
        result = []
        for x in comports():
            desc = x.description or x.device
            hwid = getattr(x, 'hwid', '') or ''
            kind, label, usb = classify_port(desc, hwid)
            vid, pid, iface = _infer_port_meta(desc, hwid)
            result.append({
                'port': x.device,
                'name': desc,
                'label': desc if label == desc else label,
                'kind': kind,
                'usb': usb,
                'vid': vid,
                'pid': pid,
                'usbInterface': iface,
            })
        result.sort(key=port_sort_key)
        return result
    except ImportError:
        return []


VALID_BAUDS = (9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600)


class WindowsPort:
    def __init__(self, port, baud=115200):
        if baud not in VALID_BAUDS:
            raise ValueError('Unsupported baud rate.')
        import ctypes as c
        from ctypes import wintypes as w
        k = c.WinDLL('kernel32', use_last_error=True)
        k.CreateFileW.restype = w.HANDLE
        k.CreateFileW.argtypes = [w.LPCWSTR, w.DWORD, w.DWORD, c.c_void_p, w.DWORD, w.DWORD, w.HANDLE]
        for fn in [k.GetCommState, k.SetCommState, k.SetCommTimeouts]:
            fn.argtypes = [w.HANDLE, c.c_void_p]
        k.CloseHandle.argtypes = [w.HANDLE]
        k.ReadFile.argtypes = [w.HANDLE, c.c_void_p, w.DWORD, c.POINTER(w.DWORD), c.c_void_p]
        k.WriteFile.argtypes = [w.HANDLE, c.c_void_p, w.DWORD, c.POINTER(w.DWORD), c.c_void_p]
        self.k, self.c = k, c
        self.handle = k.CreateFileW('\\\\.\\' + port, 0xC0000000, 0, None, 3, 0, None)
        if self.handle == w.HANDLE(-1).value:
            self.handle = None
            raise c.WinError(c.get_last_error())
        try:
            dcb = c.create_string_buffer(28)
            w.DWORD.from_buffer(dcb).value = c.sizeof(dcb)
            settings = f'baud={baud} parity=n data=8 stop=1 dtr=off rts=off'
            if not k.GetCommState(self.handle, dcb) or not k.BuildCommDCBW(c.c_wchar_p(settings), dcb):
                raise c.WinError(c.get_last_error())
            timeouts = (w.DWORD * 5)(0xffffffff, 0, 0, 0, 0)
            if not k.SetCommState(self.handle, dcb) or not k.SetCommTimeouts(self.handle, timeouts):
                raise c.WinError(c.get_last_error())
        except BaseException:
            self.close()
            raise

    def read(self, n):
        buf = self.c.create_string_buffer(n)
        count = self.c.c_ulong()
        if not self.k.ReadFile(self.handle, buf, n, self.c.byref(count), None):
            raise self.c.WinError(self.c.get_last_error())
        return buf.raw[:count.value]

    def write(self, data: bytes):
        if not self.handle or not data:
            return 0
        raw = bytes(data)
        buf = self.c.create_string_buffer(raw, len(raw))
        count = self.c.c_ulong()
        if not self.k.WriteFile(self.handle, buf, len(raw), self.c.byref(count), None):
            raise self.c.WinError(self.c.get_last_error())
        return count.value

    def close(self):
        if self.handle:
            self.k.CloseHandle(self.handle)
            self.handle = None


def connect(port, baud=115200):
    if baud not in VALID_BAUDS:
        raise ValueError('Unsupported baud rate.')
    if port not in [p['port'] for p in ports()]:
        raise ValueError('Select a currently available USB serial port.')
    try:
        import serial
        stream = serial.Serial(port=None, baudrate=baud, timeout=0)
        stream.dtr = False
        stream.rts = False
        stream.port = port
        stream.open()
        return stream
    except ImportError:
        if os.name == 'nt':
            return WindowsPort(port, baud=baud)
        raise ValueError('PySerial is required on this system.')


def _finite_float(val, lo, hi, allow_none=False):
    if val is None and allow_none:
        return None
    if type(val) not in (int, float) or not math.isfinite(val) or not (lo <= val <= hi):
        return None
    return float(val)


def _crc8(data: bytes) -> int:
    crc = 0
    for b in data:
        crc ^= b
        for _ in range(8):
            crc = ((crc << 1) ^ 0x07) & 0xFF if (crc & 0x80) else ((crc << 1) & 0xFF)
    return crc


def decode(line):
    """Reject startup messages, synthetic packets, sensor sentinels and invalid state."""
    if len(line) > 1500:
        raise ValueError('Line too long')
    raw_bytes = line if isinstance(line, (bytes, bytearray)) else line.encode('utf-8')
    d = json.loads(line)
    if not isinstance(d, dict) or d.get('source') != 'hardware' or d.get('schema') != 1:
        raise ValueError('Wrong source or protocol')

    crc_ok = None
    if 'crc8' in d:
        if not isinstance(d.get('crc8'), str) or len(d['crc8']) != 2:
            raise ValueError('Malformed telemetry CRC8')
        m = re.search(rb',"crc8":"([0-9A-Fa-f]{2})"\}\s*$', bytes(raw_bytes))
        if not m:
            raise ValueError('Telemetry CRC8 field must appear at end of frame')
        if _crc8(bytes(raw_bytes[:m.start()])) != int(m.group(1), 16):
            raise ValueError('Telemetry CRC8 mismatch')
        crc_ok = True

    def require(ok):
        if not ok:
            raise ValueError('Malformed hardware record')

    for k in ('seq', 'ms'):
        require(type(d.get(k)) is int and 0 <= d[k] < 2**53)
    for k in ('valid', 'eco', 'warn', 'motor_a', 'motor_b'):
        require(type(d.get(k)) is bool)
    require(d.get('state') in ('READY', 'RUNNING', 'FAULT', 'MONITOR'))
    require(isinstance(d.get('reason'), str) and len(d['reason']) <= 100)
    require(d['state'] == 'RUNNING' or not (d['motor_a'] or d['motor_b']))
    require(not d['motor_b'] or (d['motor_a'] and not d['eco'] and not d['warn']))

    r = {k: d[k] for k in ('source', 'seq', 'ms', 'valid', 'state', 'reason', 'eco', 'warn', 'motor_a', 'motor_b')}
    r.update(
        mode='OFF' if d['state'] != 'RUNNING' else 'LIMITED' if d['warn'] else 'ECO' if d['eco'] else 'NORMAL',
        soc=None,
        soc_ekf=None,
        soc_conf=None,
        ekf_p=None,
        ekf_bias=None,
        soc_source='unavailable',
        scenario='hardware',
        disconnected='',
        load=None,
    )
    for k in ('v', 'i', 'tc', 'ta', 'ah', 'wh', 'bus', 'shunt_mV', 'w'):
        r[k] = None

    # Optional hardware diagnostics & embedded AI telemetry
    r['diag'] = {
        'ina_ok': d.get('ina_ok') if type(d.get('ina_ok')) is bool else None,
        'cell_ok': d.get('cell_ok') if type(d.get('cell_ok')) is bool else None,
        'air_ok': d.get('air_ok') if type(d.get('air_ok')) is bool else None,
        'dt_ms': d.get('dt_ms') if type(d.get('dt_ms')) is int and 0 <= d['dt_ms'] <= 60000 else None,
        'jitter_ms': d.get('jitter_ms') if type(d.get('jitter_ms')) is int and 0 <= d['jitter_ms'] <= 60000 else None,
        'free_heap': d.get('free_heap') if type(d.get('free_heap')) is int and 0 <= d['free_heap'] <= 10_000_000 else None,
        'largest_blk': d.get('largest_blk') if type(d.get('largest_blk')) is int and 0 <= d['largest_blk'] <= 10_000_000 else None,
        'fw_ver': d['fw_ver'] if isinstance(d.get('fw_ver'), str) and len(d['fw_ver']) <= 16 else None,
        'board': d['board'] if isinstance(d.get('board'), str) and len(d['board']) <= 24 else None,
        'flash_mb': d.get('flash_mb') if type(d.get('flash_mb')) is int and 0 < d['flash_mb'] <= 128 else None,
        'bare_board': d.get('bare_board') if type(d.get('bare_board')) is bool else None,
        'cal_ok': d.get('cal_ok') if type(d.get('cal_ok')) is bool else None,
        'ina_ovf': d.get('ina_ovf') if type(d.get('ina_ovf')) is bool else None,
        'nvs_ok': d.get('nvs_ok') if type(d.get('nvs_ok')) is bool else None,
        'nvs_boots': d.get('nvs_boots') if type(d.get('nvs_boots')) is int and 0 <= d['nvs_boots'] <= 10_000_000 else None,
        'nvs_faults': d.get('nvs_faults') if type(d.get('nvs_faults')) is int and 0 <= d['nvs_faults'] <= 10_000_000 else None,
        'cum_ah': _finite_float(d.get('cum_ah'), 0.0, 1e6),
        'oled_ok': d.get('oled_ok') if type(d.get('oled_ok')) is bool else None,
        'i2c_devs': [x for x in d.get('i2c_devs', [])[:8] if type(x) is int and 3 <= x <= 119] if isinstance(d.get('i2c_devs'), list) else None,
        'crc_ok': crc_ok,
    }
    hw_ai_valid = d.get('ai_valid') is True and r['valid']
    if isinstance(d.get('ai_ver'), str) and len(d['ai_ver']) <= 32:
        trees = d.get('ai_trees') if type(d.get('ai_trees')) is int and 1 <= d['ai_trees'] <= 1000 else 100
        votes = d.get('ai_votes') if type(d.get('ai_votes')) is int and 0 <= d['ai_votes'] <= trees else 0
        ai_us = d.get('ai_us') if type(d.get('ai_us')) is int and 0 <= d['ai_us'] <= 5_000_000 else 0
        risk = d.get('ai_risk') if type(d.get('ai_risk')) is int and 0 <= d['ai_risk'] <= 3 else 0
        streak = d.get('ai_streak') if type(d.get('ai_streak')) is int and 0 <= d['ai_streak'] <= 10000 else 0
        slope = _finite_float(d.get('slope'), -100.0, 100.0) if hw_ai_valid else 0.0
        r['hw_ai'] = {
            'ver': d['ai_ver'],
            'valid': hw_ai_valid,
            'votes': votes if hw_ai_valid else 0,
            'trees': trees,
            'us': ai_us if hw_ai_valid else 0,
            'risk': risk if hw_ai_valid else 0,
            'streak': streak if hw_ai_valid else 0,
            'slope': round(slope, 4) if slope is not None else 0.0,
        }
    else:
        r['hw_ai'] = None

    if not r['valid']:
        require(r['state'] == 'FAULT' and r['reason'])
        return r

    for k in ('v', 'i', 'tc', 'ta', 'ah', 'wh', 'bus', 'shunt_mV'):
        n = d.get(k)
        require(type(n) in (int, float) and abs(n) < 1e9 and math.isfinite(n))
        r[k] = n
    require(all(-55 <= r[k] <= 125 and r[k] != 85 for k in ('tc', 'ta')))
    require(0 <= r['v'] <= 26 and 0 <= r['bus'] <= 26 and abs(r['i']) <= 4 and min(r['ah'], r['wh']) >= 0)
    require(abs(r['bus'] + r['shunt_mV'] / 1000 - r['v']) < .015)
    r['w'] = round(r['v'] * r['i'], 6)

    soc_ekf = _finite_float(d.get('soc_ekf'), 0.0, 100.0)
    if soc_ekf is not None:
        r['soc_ekf'] = soc_ekf
        r['soc'] = soc_ekf
        r['soc_conf'] = _finite_float(d.get('soc_conf'), 0.0, 100.0)
        r['ekf_p'] = _finite_float(d.get('ekf_p'), 0.0, 1000.0)
        r['ekf_bias'] = _finite_float(d.get('ekf_bias'), -5000.0, 5000.0)
        r['soc_source'] = 'esp32_ekf'
    return r
