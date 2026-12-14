import json
import socket
import tempfile
import threading
import unittest
from pathlib import Path

from lab import Lab
from qemu_bridge import QemuVirtualBridge
import qemu_runner
import hardware


def start_loopback_server():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(('127.0.0.1', 0))
    srv.listen(2)
    port = srv.getsockname()[1]
    accepted = []

    def accept_one():
        conn, _ = srv.accept()
        accepted.append(conn)

    t = threading.Thread(target=accept_one, daemon=True)
    t.start()
    return srv, port, accepted, t


class QemuRunnerTests(unittest.TestCase):
    def test_blank_flash_and_corruption_detection(self):
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            flash = d / 'flash.bin'
            qemu_runner.create_blank_flash(flash)
            qemu_runner.validate_flash_image(flash)
            self.assertEqual(flash.stat().st_size, qemu_runner.FLASH_SIZE)

            boot = d / 'boot.bin'
            app = d / 'app.bin'
            boot.write_bytes(b'\xAA\xBB' * 64)
            app.write_bytes(b'\x11\x22\x33\x44' * 128)
            mem = bytearray(flash.read_bytes())
            mem[0x1000:0x1000 + 128] = boot.read_bytes()
            mem[0x10000:0x10000 + 512] = app.read_bytes()
            flash.write_bytes(bytes(mem))

            verified = qemu_runner.verify_flash_regions(flash, {0x1000: boot, 0x10000: app})
            self.assertEqual(len(verified), 2)

            # Corrupt 1 byte inside verified region -> must fail
            mem[0x10005] ^= 0xFF
            flash.write_bytes(bytes(mem))
            with self.assertRaises(RuntimeError):
                qemu_runner.verify_flash_regions(flash, {0x1000: boot, 0x10000: app})

            # Truncated flash -> must fail
            flash.write_bytes(b'\xff' * 1024)
            with self.assertRaises(RuntimeError):
                qemu_runner.validate_flash_image(flash)

    def test_runtime_verification_rejects_missing_or_altered_files(self):
        with tempfile.TemporaryDirectory() as td:
            d = Path(td)
            q = d / 'qemu-system-xtensa.exe'
            e = d / 'esptool.exe'
            rom_dir = d / 'roms'
            rom_dir.mkdir()
            q.write_bytes(b'fake-qemu')
            e.write_bytes(b'fake-esptool')
            with self.assertRaises(RuntimeError):
                qemu_runner.verify_runtime(q, e, rom_dir)

    def test_qemu_args_bind_loopback_and_classic_esp32(self):
        args = qemu_runner.build_qemu_args(
            Path('qemu.exe'),
            Path('flash.bin'),
            'tcp:127.0.0.1:50001,server=on,wait=off',
            'tcp:127.0.0.1:50002,server=on,wait=off',
            download_mode=True,
            rom_dir=Path('roms'),
        )
        self.assertIn('esp32', args)
        self.assertNotIn('esp32s3', args)
        self.assertIn('driver=esp32.gpio,property=strap_mode,value=0x0f', args)
        self.assertIn('tcp:127.0.0.1:50001,server=on,wait=off', args)
        self.assertIn('tcp:127.0.0.1:50002,server=on,wait=off', args)

        snap_args = qemu_runner.build_qemu_args(
            Path('qemu.exe'),
            Path('flash.bin'),
            'tcp:127.0.0.1:50001,server=on,wait=off',
            download_mode=False,
            snapshot=True,
        )
        self.assertTrue(any('snapshot=on' in a for a in snap_args))


class QemuLabIntegrationTests(unittest.TestCase):
    def test_source_switching_isolation_and_port_validation(self):
        lab = Lab(':memory:')
        try:
            sim_id = lab.id
            self.assertEqual(lab.source, 'synthetic')

            lab.action('source', 'qemu', lab.id)
            qemu_id = lab.id
            self.assertNotEqual(sim_id, qemu_id)
            self.assertEqual(lab.source, 'qemu')

            # Reject invalid loopback ports
            with self.assertRaises(ValueError):
                lab.action('connect_qemu', {'port': 80, 'profile': 'production'}, lab.id)
            with self.assertRaises(ValueError):
                lab.action('connect_qemu', {'port': 70000, 'profile': 'production'}, lab.id)
            with self.assertRaises(ValueError):
                lab.action('connect_qemu', {'port': 55000, 'profile': 'unknown'}, lab.id)

            lab.action('source', 'hardware', lab.id)
            hw_id = lab.id
            self.assertNotIn(hw_id, (sim_id, qemu_id))
            self.assertEqual(lab.source, 'hardware')

            lab.action('source', 'synthetic', lab.id)
            self.assertEqual(lab.source, 'synthetic')
        finally:
            lab.close()

    def test_qemu_virtual_bridge_and_telemetry_pipeline(self):
        srv0, p0, acc0, t0 = start_loopback_server()
        srv1, p1, acc1, t1 = start_loopback_server()
        lab = Lab(':memory:')
        try:
            lab.action('source', 'qemu', lab.id)
            lab.action('connect_qemu', {
                'port': p0,
                'bridgePort': p1,
                'profile': 'virtual',
                'initial': 75,
                'load': 50,
                'drive': True,
                'wires': [],
            }, lab.id)
            t0.join(timeout=3)
            t1.join(timeout=3)
            peer0, peer1 = acc0[0], acc1[0]
            peer1.settimeout(2)

            # Verify initial H packet arrives on UART1 bridge
            h_line = peer1.recv(512).decode()
            self.assertTrue(h_line.startswith('H '))

            # Send boot banner + 2 valid telemetry frames on UART0
            frame0 = json.dumps({
                'schema': 1, 'source': 'hardware', 'seq': 0, 'ms': 1000, 'valid': True,
                'state': 'RUNNING', 'reason': '', 'v': 3.92, 'i': 0.25, 'tc': 29.0, 'ta': 27.0,
                'ah': 0.0001, 'wh': 0.0004, 'bus': 3.895, 'shunt_mV': 25.0,
                'warn': False, 'eco': False, 'motor_a': True, 'motor_b': True,
            }) + '\n'
            frame1 = json.dumps({
                'schema': 1, 'source': 'hardware', 'seq': 1, 'ms': 2000, 'valid': True,
                'state': 'RUNNING', 'reason': '', 'v': 3.91, 'i': 0.25, 'tc': 29.8, 'ta': 27.0,
                'ah': 0.0002, 'wh': 0.0008, 'bus': 3.885, 'shunt_mV': 25.0,
                'warn': False, 'eco': False, 'motor_a': True, 'motor_b': True,
            }) + '\n'
            peer0.sendall(b'ets Jul 29 2019 12:21:46\nSPI_FAST_FLASH_BOOT\n' + frame0.encode() + frame1.encode())
            lab.step()

            st = lab.state()
            self.assertEqual(st['source'], 'qemu')
            self.assertEqual(st['qemuProfile'], 'virtual')
            self.assertEqual(st['total'], 2)
            self.assertEqual(st['bad'], 0)
            self.assertIsNotNone(st['current']['ai'])
            self.assertEqual(st['current']['source'], 'qemu')
            self.assertEqual(st['current']['soc'], 75.0)
            self.assertIn('SPI_FAST_FLASH_BOOT', st['serialLog'])

            # Test wire disconnect & virtual fault propagation to bridge
            lab.action('wire', 'cell', lab.id)
            lab.action('fault', 'heat', lab.id)
            buf1 = peer1.recv(1024).decode()
            self.assertIn('-12700', buf1)

            # Test export keeps qemu source distinct from hardware/synthetic
            exported = json.loads(lab.export(lab.id, 'json').decode())
            self.assertEqual(exported['source'], 'qemu')
            self.assertEqual(len(exported['samples']), 2)

            # Ensure train_hardware rejects qemu recordings
            import train_hardware
            with tempfile.TemporaryDirectory() as td:
                tp = Path(td)
                (tp / 'q.json').write_text(json.dumps(exported), encoding='utf8')
                (tp / 'm.csv').write_text(
                    'file,partition,group,first_rise_seq,origin,evidence\nq.json,train,g1,,monitor,test\n',
                    encoding='utf8',
                )
                with self.assertRaises(ValueError):
                    train_hardware.train(tp / 'm.csv')

            peer0.close()
            peer1.close()
        finally:
            lab.close()
            srv0.close()
            srv1.close()


if __name__ == '__main__':
    unittest.main()
