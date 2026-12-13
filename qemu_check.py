"""Flash a disposable QEMU ESP32 from the installed Studio build. No serial devices."""
import contextlib
import hashlib
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
import tempfile
import time
from datetime import datetime

ROOT = Path(__file__).resolve().parent
RUNTIME = ROOT.parent / 'Espressif-QEMU'
APP = Path.home() / 'AppData/Local/Programs/ESP32 BMS Lab/resources'
TOOLS = Path(os.environ['APPDATA']) / 'ESP32 BMS Lab/tools'
QEMU = RUNTIME / 'qemu/bin/qemu-system-xtensa.exe'
UPLOADER = RUNTIME / 'esptool-windows-amd64/esptool.exe'
OUTPUT = RUNTIME / 'Last-test.json'
HIDDEN = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0
CHIP = ['-M', 'esp32', '-display', 'none', '-monitor', 'none', '-nic', 'none',
        '-drive', 'file=flash.bin,if=mtd,format=raw']
FILES = {0x1000: TOOLS/'out/BMS_Monitor.ino.bootloader.bin',
         0x8000: TOOLS/'out/BMS_Monitor.ino.partitions.bin',
         0xe000: TOOLS/'data/packages/esp32/hardware/esp32/2.0.17/tools/partitions/boot_app0.bin',
         0x10000: TOOLS/'out/BMS_Monitor.ino.bin'}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def check(condition, message):
    if not condition:
        raise RuntimeError(message)


def snapshot(folder):
    """Validate the app build, then freeze all inputs for the duration of this run."""
    check(digest(QEMU.read_bytes()) == '37156930f8f4e6c25633a6a1f277f241ef9eabadf369e931ecb2e3cbfed8401d',
          'The pinned QEMU executable has changed.')
    check(digest(UPLOADER.read_bytes()) == 'a98579b64ff42147e43dabfdcdc17fe9ae697d78af0eed129cf8bc016ac31916',
          'The pinned esptool executable has changed.')
    source = TOOLS/'BMS_Monitor/BMS_Monitor.ino'
    check(source.is_file() and all(f.is_file() for f in FILES.values()),
          'In Windows Studio, compile the bundled sketch first.')
    stock = (ROOT/'firmware/BMS_Monitor/BMS_Monitor.ino').read_text(encoding='utf8')
    check(source.read_text(encoding='utf8') == stock and '\n#define BENCH_OUTPUTS 0\n' in stock,
          'This check requires the bundled monitor-only sketch. Save any draft before switching.')
    check(all(p.stat().st_mtime_ns >= source.stat().st_mtime_ns for a,p in FILES.items() if a != 0xe000),
          'The build is stale. Finish compiling in Studio, then try again.')
    for addr, path in FILES.items():
        data = path.read_bytes()
        check(data and addr+len(data) <= (4 << 20), 'Invalid input size.')
        (folder/path.name).write_bytes(data)
    return digest(stock.encode())


@contextlib.contextmanager
def esp(folder, *uart):
    with (folder/'qemu.log').open('ab') as log:
        process = subprocess.Popen([QEMU,*CHIP,*uart],cwd=folder,stdout=log,stderr=log,
                                   stdin=subprocess.DEVNULL,creationflags=HIDDEN)
        try:
            yield process
        finally:
            if process.poll() is None:
                process.terminate()
            process.wait(timeout=6)


def flash(folder):
    # Restrict the emulated download port to this PC. Never accept a user port.
    with socket.socket() as listener:
        listener.bind(('127.0.0.1',0))
        port = listener.getsockname()[1]
    image = folder/'flash.bin'
    image.write_bytes(b'\xff'*(4 << 20))
    with esp(folder,'-global','driver=esp32.gpio,property=strap_mode,value=0x0f',
             '-serial',f'tcp:127.0.0.1:{port},server=on,wait=off') as process:
        time.sleep(1)
        check(process.poll() is None, 'QEMU failed to enter download mode.')
        # Use the chip ROM directly. The Arduino 4.5.1 Windows bundle lacks the
        # socket transport, and the optional RAM flasher can stall on this model.
        args = [UPLOADER,'--chip','esp32','--port',f'socket://127.0.0.1:{port}',
                '--before','no-reset','--after','no-reset','--no-stub','write-flash','--no-compress']
        for address, path in FILES.items():
            args.extend([hex(address),path.name])
        with (folder/'upload.log').open('wb') as log:
            run = subprocess.run(args,cwd=folder,stdout=log,stderr=subprocess.STDOUT,
                                 stdin=subprocess.DEVNULL,timeout=135,creationflags=HIDDEN)
        info = (folder/'upload.log').read_text(encoding='utf8',errors='replace')
        check(run.returncode == 0 and 'Connected to ESP32 on socket://' in info, 'Virtual write failed. '+info[-450:])
        check(process.poll() is None,'QEMU stopped during programming.')
    memory = image.read_bytes()
    results = []
    for address,path in FILES.items():
        block = (folder/path.name).read_bytes()
        check(memory[address:address+len(block)] == block,'Verification failed at '+hex(address))
        results.append(dict(name=path.name, offset=hex(address), size=len(block),sha256=digest(block)))
        print('  Verified',hex(address),path.name,len(block),'bytes')
    return results


def boot(folder):
    # Use the installed app's actual acquisition path and a disposable database.
    sys.path.insert(0, str(APP/'backend'))
    from lab import Lab
    import lab
    check(Path(lab.__file__).resolve().parent == (APP/'backend').resolve(), 'Wrong app backend.')
    monitor = Lab(':memory:')
    try:
        monitor.new_run(False)
        uart = folder/'uart.log'
        uart.touch()
        with esp(folder,'-serial','file:uart.log') as process:
            monitor.device = uart.open('rb')
            monitor.port = 'QEMU (virtual)'
            deadline = time.monotonic()+35
            while time.monotonic()<deadline and monitor.total<6:
                check(process.poll() is None,'ESP32 boot stopped.')
                monitor.step()
                time.sleep(.05)
            state = monitor.state()
            check(state['total']>=6 and not state['stale'] and not state['bad'],
                  'No clean stream of six frames. Accepted %d, rejected %d.'%(state['total'],state['bad']))
            check('SPI_FAST_FLASH_BOOT' in uart.read_text(errors='replace'),'Missing flash boot banner.')
            rows = []
            for seq,row in enumerate(monitor.history):
                check(row['seq']==seq and (not rows or row['ms']>rows[-1]['ms']),'Non-sequential telemetry.')
                check(not row['valid'] and row['state']=='FAULT' and row['reason']=='INA219 unavailable'
                      and not row['motor_a'] and not row['motor_b'] and row['ai'] is None,
                      'Unexpected bare-board state or an output was enabled.')
                rows.append({k:row[k] for k in ('seq','ms','state','reason','valid','motor_a','motor_b')})
                print('  Frame',seq,'at',row['ms'],'ms  |  missing INA219  |  both outputs off')
            return dict(accepted=len(rows),rejected=state['bad'],frames=rows)
    finally:
        monitor.close()


def run():
    result = dict(time=datetime.now().astimezone().isoformat(timespec='seconds'),
                  source='QEMU ESP32, no external sensors',usb_access=False,passed=False)
    try:
        with tempfile.TemporaryDirectory(prefix='bms-esp32-') as name:
            folder = Path(name)
            print('1/3  Checking BMS Lab and the compiled monitor')
            result['source_sha256'] = snapshot(folder)
            result['version'] = json.loads((APP/'app/package.json').read_text(encoding='utf-8-sig'))['version']
            print('2/3  Writing four files to a blank 4 MB virtual ESP32. Allow about a minute.')
            result['verified'] = flash(folder)
            print('3/3  Booting the firmware and reading six frames through BMS Lab')
            result.update(boot(folder))
        result['passed'] = True
        print('\nPASS  Flash, boot and telemetry verified.')
        print('The missing current sensor is expected. No physical USB device was opened.')
    except Exception as exc:
        result['error'] = str(exc)
        print('\nFAILED ',exc)
    if RUNTIME.is_dir():
        OUTPUT.write_text(json.dumps(result,indent=2),encoding='utf8')
        print('\nReport:',OUTPUT)
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    sys.exit(run())
