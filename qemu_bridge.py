"""Virtual peripheral bridge and loopback TCP serial stream for QEMU ESP32."""
import math
import random
import socket
import time
from simulator import CAPACITY, FAULTS, NETS, SHUNT


class QemuSerialStream:
    """Non-blocking loopback TCP stream matching WindowsPort/serial.Serial read/close API."""

    def __init__(self, port: int):
        if not (isinstance(port, int) and 1024 <= port <= 65535):
            raise ValueError('Invalid loopback port.')
        sock = socket.create_connection(('127.0.0.1', port), timeout=5.0)
        sock.setblocking(False)
        self.sock = sock
        self.port = port

    def read(self, n: int = 4096) -> bytes:
        try:
            data = self.sock.recv(n)
            if data == b'':
                raise OSError('QEMU serial socket closed.')
            return data
        except BlockingIOError:
            return b''

    def write(self, data: bytes) -> None:
        self.sock.setblocking(True)
        try:
            self.sock.sendall(data)
        finally:
            self.sock.setblocking(False)

    def close(self) -> None:
        if self.sock:
            try:
                self.sock.close()
            except OSError:
                pass
            self.sock = None


class QemuVirtualBridge:
    """Drives virtual BMS sensors and workbench wiring over QEMU UART1."""

    def __init__(self, port: int, initial: float = 80, load: float = 50,
                 drive: bool = True, open_wires: set[str] | None = None,
                 noise_seed: int | None = None):
        self.stream = QemuSerialStream(port)
        self.initial = float(initial)
        self.load = float(load)
        self.drive = bool(drive)
        self.open = set(open_wires or ()) & NETS
        self.rng = random.Random(noise_seed) if noise_seed is not None else None
        self.fault = 'normal'
        self.fault_age = 0
        self.sec = 0
        self.tc = 29.0
        self.ta = 27.0
        self.ah = 0.0
        self.arm_seq = 0
        self.eco_seq = 0
        self.pins = 0
        self.oled_ok = False
        self.oled_lines: list[str] = []
        self.buf = b''
        self.last_tick = time.monotonic()
        self.last_push = 0.0
        self.push()

    @property
    def soc(self) -> float:
        return max(0.0, self.initial - 100.0 * self.ah / CAPACITY)

    def gpio_outputs(self) -> tuple[bool, bool]:
        stby = bool((self.pins >> 23) & 1)
        ain1 = bool((self.pins >> 25) & 1)
        bin1 = bool((self.pins >> 18) & 1)
        return stby and ain1, stby and bin1

    def effective_motors(self) -> tuple[bool, bool]:
        a_pin, b_pin = self.gpio_outputs()
        path_ok = not (self.open & {'stby', 'pack', 'plus', 'vm'})
        a = a_pin and path_ok and not (self.open & {'ma', 'a'})
        b = b_pin and path_ok and not (self.open & {'mb', 'b'})
        return a, b

    def measure(self) -> tuple[int, int, float, float, int]:
        a, b = self.effective_motors()
        s = self.soc / 100.0
        ocv = 3.15 + 3.5 * s if s < 0.10 else (3.5 + 0.64 * (s - 0.1) if s < 0.8 else 3.948 + 1.26 * (s - 0.8))
        drag = self.load / 100.0
        ia = (0.065 + 0.117 * drag + 0.002 * math.sin(self.sec * 0.69)) * ocv / 3.95 if a else 0.0
        ib = (0.068 + 0.115 * drag + 0.0025 * math.cos(self.sec * 0.87)) * ocv / 3.95 if b else 0.0
        amps = ia + ib
        if self.fault in ('over', 'stall') and (a or b):
            amps = 0.44 if self.fault == 'over' else 0.61
        v = ocv - 0.11 * amps
        if self.fault == 'sag':
            v = 3.05
        elif self.fault == 'high':
            v = 4.32
        elif self.fault == 'stop' or (self.open & {'pack', 'plus'}):
            v = 0.0
        ta = 46.0 if self.fault == 'ambient' else self.ta
        tc = min(48.0, self.tc + self.fault_age * 0.8) if self.fault == 'heat' else self.tc
        if self.fault == 'por85':
            tc = 85.0
        elif self.fault == 'probe' or 'cell' in self.open:
            tc = -127.0
        if 'air' in self.open:
            ta = -127.0
        if self.rng is not None and self.fault == 'normal':
            v += self.rng.gauss(0.0, 0.0025)
            amps = max(0.0, amps + self.rng.gauss(0.0, 0.0015))
            tc = round((tc + self.rng.gauss(0.0, 0.04)) / 0.0625) * 0.0625 if tc > -100 else tc
            ta = round((ta + self.rng.gauss(0.0, 0.04)) / 0.0625) * 0.0625 if ta > -100 else ta
        i2c_ok = not (self.open & {'sda', 'scl'})
        devices = 0
        if i2c_ok and self.fault != 'ina':
            devices |= 1
        if i2c_ok and self.fault != 'oled':
            devices |= 2
        if self.fault == 'freeze':
            devices |= 0x80
        bus_v = max(0.0, v - amps * SHUNT)
        bus_raw = max(0, round(bus_v / 0.004))
        shunt_raw = round(amps * SHUNT * 1000.0 / 0.010)
        return bus_raw, shunt_raw, tc, ta, devices

    def push(self) -> None:
        if not self.stream or not self.stream.sock:
            return
        bus_raw, shunt_raw, tc, ta, devices = self.measure()
        line = f'H {bus_raw} {shunt_raw} {round(tc * 100)} {round(ta * 100)} {devices:x} {self.arm_seq} {self.eco_seq} {int(self.drive)}\n'
        try:
            self.stream.write(line.encode('ascii'))
            self.last_push = time.monotonic()
        except OSError:
            pass

    def step(self) -> None:
        if not self.stream or not self.stream.sock:
            return
        try:
            chunk = self.stream.read(4096)
        except OSError:
            return
        if chunk:
            self.buf += chunk
            while b'\n' in self.buf:
                raw, self.buf = self.buf.split(b'\n', 1)
                text = raw.decode('utf-8', errors='replace').strip()
                if text == 'READY':
                    self.push()
                elif text.startswith('G '):
                    parts = text.split(' ', 3)
                    if len(parts) >= 3:
                        try:
                            self.pins = int(parts[1], 16)
                            self.oled_ok = parts[2] == '1'
                            self.oled_lines = [s for s in (parts[3].split('|') if len(parts) > 3 else []) if s]
                        except ValueError:
                            pass
            if len(self.buf) > 1024:
                self.buf = b''
        now = time.monotonic()
        if now - self.last_tick >= 1.0:
            self.last_tick = now
            self.sec += 1
            self.fault_age += 1
            bus_raw, shunt_raw, _, _, _ = self.measure()
            amps = shunt_raw * 0.010 / (1000.0 * SHUNT)
            volts = bus_raw * 0.004 + shunt_raw * 0.010 * 0.001
            a, b = self.effective_motors()
            if (a or b) and self.fault != 'freeze':
                self.ah += amps / 3600.0
            self.ta = 27.0 + 0.18 * math.sin(self.sec / 91.0)
            load_i = amps if (a or b) else 0.0
            self.tc += (self.ta + 38.0 * load_i * load_i - self.tc) / 160.0
            self.push()
        elif now - self.last_push >= 0.18:
            self.push()

    def action(self, cmd: str, value=None) -> str:
        if cmd == 'arm':
            if 'arm' in self.open:
                raise ValueError('Reconnect the ARM wire first.')
            self.arm_seq += 1
            self.push()
            return 'Virtual ARM button pressed.'
        if cmd in ('eco', 'mode'):
            if 'eco' in self.open:
                raise ValueError('Reconnect the ECO wire first.')
            if cmd == 'mode' and value not in ('NORMAL', 'ECO'):
                raise ValueError('Unknown motor mode.')
            self.eco_seq += 1
            self.push()
            return 'Virtual ECO button pressed.'
        if cmd == 'fault':
            if value not in FAULTS and value not in ('oled', 'battery'):
                raise ValueError('Unknown test.')
            self.fault = value
            self.fault_age = 0
            self.push()
            return 'Inputs restored.' if value == 'normal' else f'Test started · {FAULTS.get(value, value)}'
        if cmd == 'load':
            if type(value) not in (int, float) or not 0 <= value <= 100:
                raise ValueError('Invalid load.')
            self.load = float(value)
            self.push()
            return f'Motor drag set to {value}%.'
        if cmd == 'wire':
            if value not in NETS:
                raise ValueError('Unknown wire.')
            self.open.symmetric_difference_update({value})
            self.push()
            return value.upper() + (' disconnected.' if value in self.open else ' reconnected.')
        if cmd == 'wires':
            if not isinstance(value, list) or any(w not in NETS for w in value):
                raise ValueError('Invalid wire list.')
            self.open = set(value)
            self.push()
            return 'Virtual wiring updated.'
        if cmd == 'drive':
            if type(value) is not bool:
                raise ValueError('Invalid drive flag.')
            self.drive = value
            self.push()
            return 'Virtual motors enabled.' if value else 'Monitor-only virtual mode.'
        if cmd == 'restore':
            self.open.clear()
            self.fault = 'normal'
            self.fault_age = 0
            self.load = 50.0
            self.push()
            return 'All wires and test inputs restored.'
        raise ValueError('Unknown virtual bridge command.')

    def close(self) -> None:
        if self.stream:
            self.stream.close()
            self.stream = None
