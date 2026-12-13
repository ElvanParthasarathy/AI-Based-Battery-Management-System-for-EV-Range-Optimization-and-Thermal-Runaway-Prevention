"""Flash a disposable QEMU ESP32 from the installed Studio build. No serial devices."""
from datetime import datetime
import json
import os
from pathlib import Path
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from qemu_runner import (
    FLASH_SIZE,
    check,
    create_blank_flash,
    digest,
    esp_process,
    flash_image,
    verify_runtime,
)
RUNTIME = ROOT.parent / 'Espressif-QEMU'
APP = Path.home() / 'AppData/Local/Programs/Jekel BMS/resources'
TOOLS = Path(os.environ['APPDATA']) / 'Jekel BMS Shared/tools'
if not (TOOLS / 'BMS_Monitor/BMS_Monitor.ino').is_file():
    for candidate in ('Jekel BMS/tools', 'EJK BMS/tools', 'ESP32 BMS Lab/tools'):
        p = Path(os.environ['APPDATA']) / candidate
        if (p / 'BMS_Monitor/BMS_Monitor.ino').is_file():
            TOOLS = p
            break
if not (APP / 'app/package.json').is_file():
    for app_dir in ('EJK BMS', 'ESP32 BMS Lab'):
        c = Path.home() / 'AppData/Local/Programs' / app_dir / 'resources'
        if (c / 'app/package.json').is_file():
            APP = c
            break
QEMU = RUNTIME / 'qemu/bin/qemu-system-xtensa.exe'
UPLOADER = RUNTIME / 'esptool-windows-amd64/esptool.exe'
OUTPUT = RUNTIME / 'Last-test.json'
FILES = {
    0x1000: TOOLS / 'out/BMS_Monitor.ino.bootloader.bin',
    0x8000: TOOLS / 'out/BMS_Monitor.ino.partitions.bin',
    0xE000: TOOLS / 'data/packages/esp32/hardware/esp32/2.0.17/tools/partitions/boot_app0.bin',
    0x10000: TOOLS / 'out/BMS_Monitor.ino.bin',
}


def snapshot(folder: Path) -> str:
    """Validate the app build, then freeze all inputs for the duration of this run."""
    verify_runtime(QEMU, UPLOADER, RUNTIME / 'qemu/share/qemu')
    source = TOOLS / 'BMS_Monitor/BMS_Monitor.ino'
    check(source.is_file() and all(f.is_file() for f in FILES.values()),
          'In Windows Studio, compile the bundled sketch first.')
    stock = (ROOT / 'firmware/BMS_Monitor/BMS_Monitor.ino').read_text(encoding='utf8')
    check(source.read_text(encoding='utf8') == stock and '\n#define BENCH_OUTPUTS 0\n' in stock,
          'This check requires the bundled monitor-only sketch. Save any draft before switching.')
    check(all(p.stat().st_mtime_ns >= source.stat().st_mtime_ns for a, p in FILES.items() if a != 0xE000),
          'The build is stale. Finish compiling in Studio, then try again.')
    frozen = {}
    for addr, path in FILES.items():
        data = path.read_bytes()
        check(data and addr + len(data) <= FLASH_SIZE, 'Invalid input size.')
        dest = folder / path.name
        dest.write_bytes(data)
        frozen[addr] = dest
    return digest(stock.encode()), frozen


def flash(folder: Path, frozen: dict[int, Path]) -> list[dict]:
    image = folder / 'flash.bin'
    create_blank_flash(image)
    return flash_image(
        qemu_exe=QEMU,
        esptool_exe=UPLOADER,
        flash_path=image,
        regions=frozen,
        work_dir=folder,
        rom_dir=RUNTIME / 'qemu/share/qemu',
        on_verified=lambda r: print('  Verified', r['offset'], r['name'], r['size'], 'bytes'),
    )


def boot(folder: Path) -> dict:
    # Use the installed app's actual acquisition path and a disposable database.
    sys.path.insert(0, str(APP / 'backend'))
    from lab import Lab
    import lab
    check(Path(lab.__file__).resolve().parent == (APP / 'backend').resolve(), 'Wrong app backend.')
    monitor = Lab(':memory:')
    try:
        monitor.new_run(False)
        uart = folder / 'uart.log'
        uart.touch()
        with esp_process(
            qemu_exe=QEMU,
            work_dir=folder,
            flash_path=folder / 'flash.bin',
            uart0_spec='file:uart.log',
            rom_dir=RUNTIME / 'qemu/share/qemu',
        ) as process:
            monitor.device = uart.open('rb')
            monitor.port = 'QEMU (virtual)'
            deadline = time.monotonic() + 35
            while time.monotonic() < deadline and monitor.total < 6:
                check(process.poll() is None, 'ESP32 boot stopped.')
                monitor.step()
                time.sleep(0.05)
            state = monitor.state()
            check(state['total'] >= 6 and not state['stale'] and not state['bad'],
                  'No clean stream of six frames. Accepted %d, rejected %d.' % (state['total'], state['bad']))
            check('SPI_FAST_FLASH_BOOT' in uart.read_text(errors='replace'), 'Missing flash boot banner.')
            rows = []
            for seq, row in enumerate(monitor.history):
                check(row['seq'] == seq and (not rows or row['ms'] > rows[-1]['ms']), 'Non-sequential telemetry.')
                check(not row['valid'] and row['state'] == 'FAULT' and row['reason'] == 'INA219 unavailable'
                      and not row['motor_a'] and not row['motor_b'] and row['ai'] is None,
                      'Unexpected bare-board state or an output was enabled.')
                rows.append({k: row[k] for k in ('seq', 'ms', 'state', 'reason', 'valid', 'motor_a', 'motor_b')})
                print('  Frame', seq, 'at', row['ms'], 'ms  |  missing INA219  |  both outputs off')
            return dict(accepted=len(rows), rejected=state['bad'], frames=rows)
    finally:
        monitor.close()


def run() -> int:
    result = dict(time=datetime.now().astimezone().isoformat(timespec='seconds'),
                  source='QEMU ESP32, no external sensors', usb_access=False, passed=False)
    try:
        with tempfile.TemporaryDirectory(prefix='bms-esp32-') as name:
            folder = Path(name)
            print('1/3  Checking Jekel BMS and the compiled monitor')
            source_sha, frozen = snapshot(folder)
            result['source_sha256'] = source_sha
            result['version'] = json.loads((APP / 'app/package.json').read_text(encoding='utf-8-sig'))['version']
            print('2/3  Writing four files to a blank 4 MB virtual ESP32. Allow about a minute.')
            result['verified'] = flash(folder, frozen)
            print('3/3  Booting the firmware and reading six frames through Jekel BMS')
            result.update(boot(folder))
        result['passed'] = True
        print('\nPASS  Flash, boot and telemetry verified.')
        print('The missing current sensor is expected. No physical USB device was opened.')
    except Exception as exc:
        result['error'] = str(exc)
        print('\nFAILED ', exc)
    if RUNTIME.is_dir():
        OUTPUT.write_text(json.dumps(result, indent=2), encoding='utf8')
        print('\nReport:', OUTPUT)
    return 0 if result['passed'] else 1


if __name__ == '__main__':
    sys.exit(run())
