"""Reusable Espressif QEMU 9.2.2 + esptool 5.7.0 runner for classic ESP32 (esp32).

No hardcoded user paths or physical COM port access. All sockets bind to 127.0.0.1.
"""
import contextlib
import hashlib
import os
from pathlib import Path
import socket
import subprocess
import time

QEMU_RELEASE_URL = (
    'https://github.com/espressif/qemu/releases/download/'
    'esp-develop-9.2.2-20261109/'
    'qemu-xtensa-softmmu-esp_develop_9.2.2_20261109-x86_64-w64-mingw32.tar.xz'
)
QEMU_ARCHIVE_SHA256 = '1ffa852b5f80ac6d51cdfac463658323c27a22b94c0d7e74b58065b00b2bf25f'
QEMU_EXE_SHA256 = '37156930f8f4e6c25633a6a1f277f241ef9eabadf369e931ecb2e3cbfed8401d'

ESPTOOL_RELEASE_URL = (
    'https://github.com/espressif/esptool/releases/download/'
    'v5.7.0/esptool-v5.7.0-windows-amd64.zip'
)
ESPTOOL_ARCHIVE_SHA256 = 'c97911246149141eab535b3a6dd5367cd3c16ba17098bce27ac6af780708c9e9'
ESPTOOL_EXE_SHA256 = 'a98579b64ff42147e43dabfdcdc17fe9ae697d78af0eed129cf8bc016ac31916'

FLASH_SIZE = 4 << 20
REQUIRED_ROMS = ('esp32-v3-rom.bin', 'esp32-v3-rom-app.bin')
HIDDEN = subprocess.CREATE_NO_WINDOW if os.name == 'nt' else 0


def digest(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_digest(path: Path) -> str:
    h = hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda: f.read(65536), b''):
            h.update(chunk)
    return h.hexdigest()


def check(condition, message: str) -> None:
    if not condition:
        raise RuntimeError(message)


def free_loopback_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as listener:
        listener.bind(('127.0.0.1', 0))
        return listener.getsockname()[1]


def verify_runtime(qemu_exe: Path, esptool_exe: Path, rom_dir: Path | None = None) -> dict:
    qemu_exe = Path(qemu_exe)
    esptool_exe = Path(esptool_exe)
    check(qemu_exe.is_file(), f'QEMU executable not found: {qemu_exe}')
    check(esptool_exe.is_file(), f'esptool executable not found: {esptool_exe}')
    q_hash = file_digest(qemu_exe)
    check(q_hash == QEMU_EXE_SHA256, 'The pinned QEMU executable has changed.')
    e_hash = file_digest(esptool_exe)
    check(e_hash == ESPTOOL_EXE_SHA256, 'The pinned esptool executable has changed.')
    resolved_rom = Path(rom_dir) if rom_dir else (qemu_exe.parent.parent / 'share' / 'qemu')
    for rom in REQUIRED_ROMS:
        check((resolved_rom / rom).is_file(), f'Missing ESP32 ROM file: {resolved_rom / rom}')
    return {
        'qemu_exe': str(qemu_exe),
        'esptool_exe': str(esptool_exe),
        'rom_dir': str(resolved_rom),
        'qemu_sha256': q_hash,
        'esptool_sha256': e_hash,
    }


def create_blank_flash(path: Path) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.tmp')
    tmp.write_bytes(b'\xff' * FLASH_SIZE)
    tmp.replace(path)


def validate_flash_image(path: Path) -> None:
    path = Path(path)
    check(path.is_file(), f'Virtual flash image missing: {path}')
    size = path.stat().st_size
    check(size == FLASH_SIZE, f'Corrupted virtual flash size ({size} bytes; expected {FLASH_SIZE}).')


def build_qemu_args(
    qemu_exe: Path,
    flash_path: Path,
    uart0_spec: str,
    uart1_spec: str | None = None,
    download_mode: bool = False,
    rom_dir: Path | None = None,
    snapshot: bool = False,
) -> list[str]:
    args = [
        str(qemu_exe),
        '-M', 'esp32',
        '-display', 'none',
        '-monitor', 'none',
        '-nic', 'none',
    ]
    if rom_dir:
        args.extend(['-L', str(rom_dir)])
    drive = f'file={Path(flash_path).name},if=mtd,format=raw'
    if snapshot and not download_mode:
        drive += ',snapshot=on'
    args.extend(['-drive', drive])
    if download_mode:
        args.extend(['-global', 'driver=esp32.gpio,property=strap_mode,value=0x0f'])
    args.extend(['-serial', uart0_spec])
    if uart1_spec:
        args.extend(['-serial', uart1_spec])
    return args


@contextlib.contextmanager
def esp_process(
    qemu_exe: Path,
    work_dir: Path,
    flash_path: Path,
    uart0_spec: str,
    uart1_spec: str | None = None,
    download_mode: bool = False,
    rom_dir: Path | None = None,
    log_name: str = 'qemu.log',
    snapshot: bool = False,
):
    work_dir = Path(work_dir)
    args = build_qemu_args(
        qemu_exe=qemu_exe,
        flash_path=flash_path,
        uart0_spec=uart0_spec,
        uart1_spec=uart1_spec,
        download_mode=download_mode,
        rom_dir=rom_dir,
        snapshot=snapshot,
    )
    with (work_dir / log_name).open('ab') as log:
        process = subprocess.Popen(
            args,
            cwd=work_dir,
            stdout=log,
            stderr=log,
            stdin=subprocess.DEVNULL,
            creationflags=HIDDEN,
        )
        try:
            yield process
        finally:
            if process.poll() is None:
                process.terminate()
            try:
                process.wait(timeout=6)
            except subprocess.TimeoutExpired:
                process.kill()
                process.wait(timeout=4)


def verify_flash_regions(flash_path: Path, regions: dict[int, Path]) -> list[dict]:
    validate_flash_image(flash_path)
    memory = Path(flash_path).read_bytes()
    results = []
    for address, path in sorted(regions.items()):
        block = Path(path).read_bytes()
        check(block and address + len(block) <= FLASH_SIZE, f'Invalid firmware region at {hex(address)}.')
        check(memory[address:address + len(block)] == block, f'Verification failed at {hex(address)}.')
        results.append(dict(name=Path(path).name, offset=hex(address), size=len(block), sha256=digest(block)))
    return results


def flash_image(
    qemu_exe: Path,
    esptool_exe: Path,
    flash_path: Path,
    regions: dict[int, Path],
    work_dir: Path,
    rom_dir: Path | None = None,
    timeout: int = 135,
    on_verified=None,
) -> list[dict]:
    work_dir = Path(work_dir)
    flash_path = Path(flash_path)
    validate_flash_image(flash_path)
    for address, path in regions.items():
        data = Path(path).read_bytes()
        check(data and address + len(data) <= FLASH_SIZE, f'Invalid input size at {hex(address)}.')
    port = free_loopback_port()
    with esp_process(
        qemu_exe=qemu_exe,
        work_dir=work_dir,
        flash_path=flash_path,
        uart0_spec=f'tcp:127.0.0.1:{port},server=on,wait=off',
        download_mode=True,
        rom_dir=rom_dir,
    ) as process:
        time.sleep(1.0)
        check(process.poll() is None, 'QEMU failed to enter download mode.')
        args = [
            str(esptool_exe),
            '--chip', 'esp32',
            '--port', f'socket://127.0.0.1:{port}',
            '--before', 'no-reset',
            '--after', 'no-reset',
            '--no-stub',
            'write-flash',
            '--no-compress',
        ]
        for address, path in sorted(regions.items()):
            args.extend([hex(address), str(Path(path).resolve())])
        upload_log = work_dir / 'upload.log'
        with upload_log.open('wb') as log:
            run = subprocess.run(
                args,
                cwd=work_dir,
                stdout=log,
                stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
                timeout=timeout,
                creationflags=HIDDEN,
            )
        info = upload_log.read_text(encoding='utf8', errors='replace')
        check(run.returncode == 0 and 'Connected to ESP32 on socket://' in info, 'Virtual write failed. ' + info[-450:])
        check(process.poll() is None, 'QEMU stopped during programming.')
    results = verify_flash_regions(flash_path, regions)
    if on_verified:
        for item in results:
            on_verified(item)
    return results
