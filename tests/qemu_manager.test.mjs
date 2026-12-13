import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import boardTools from '../desktop/BoardTools.cjs'
import qemuMod from '../desktop/QemuManager.cjs'
import updaterMod from '../desktop/UpdateManager.cjs'

const { Tools, validateSketchSource, transformForVirtualQemu, createCliProgressTracker, loadVerifiedPrebuilt } = boardTools
const { QemuManager, QEMU_EXE_SHA, ESPTOOL_EXE_SHA, FLASH_SIZE, freeLoopbackPort, createEsptoolProgressTracker } = qemuMod
const { createUpdater } = updaterMod

const sketchPromise = readFile('firmware/BMS_Monitor/BMS_Monitor.ino', 'utf8')

test('virtual QEMU sketch validation and HAL transformation preserve production sketch', async () => {
  const sketch = (await sketchPromise).replaceAll('\r\n', '\n')
  assert.throws(() => validateSketchSource(''), /non-empty/)
  assert.throws(() => validateSketchSource('int x = 1;'), /setup\(\)/)
  validateSketchSource(sketch)
  const transformed = transformForVirtualQemu(sketch)
  assert.ok(transformed.includes('#include "bms_qemu_hal.h"'))
  assert.ok(transformed.includes('#define BENCH_OUTPUTS bmsQemuDrive'))
  assert.ok(!transformed.includes('#include <Wire.h>'))
  assert.ok(sketch.includes('#define BENCH_OUTPUTS 0'))
})

test('Tools.compileVirtual rejects stale/edited sketches before flashing', async t => {
  const sketch = (await sketchPromise).replaceAll('\r\n', '\n')
  const dir = await mkdtemp(join(tmpdir(), 'bms-vtools-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const tools = new Tools(dir, {
    run: async (_exe, args) => {
      if (args[0] === 'compile') {
        const outDir = args[args.indexOf('--output-dir') + 1]
        for (const suffix of ['bin', 'bootloader.bin', 'partitions.bin']) {
          await writeFile(join(outDir, 'BMS_Monitor.ino.' + suffix), 'virtual-bin')
        }
      }
    }
  })
  const bootDir = join(dir, 'data', 'packages', 'esp32', 'hardware', 'esp32', '2.0.17', 'tools', 'partitions')
  await mkdir(bootDir, { recursive: true })
  await writeFile(join(bootDir, 'boot_app0.bin'), 'bootapp0')

  await tools.compileVirtual(sketch, join('firmware', 'virtual', 'bms_qemu_hal.h'))
  const verified = await tools.verifyBuild('virtual', sketch)
  assert.equal(verified.profile, 'virtual')

  await assert.rejects(tools.verifyBuild('virtual', sketch + '\n// edited'), /sketch changed/)
})

test('QemuManager runtime discovery, archive SHA256 rejection, device creation and corruption recovery', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bms-qemu-mgr-'))
  t.after(() => rm(dir, { recursive: true, force: true }))

  const mgr = new QemuManager({
    userDataDir: dir,
    request: async () => new Response('corrupted-archive')
  })

  const missing = await mgr.discoverRuntime()
  assert.equal(missing.available, false)

  await assert.rejects(mgr.installRuntime(() => {}), /SHA256 verification failed/)
  await assert.rejects(mgr.importRuntimeFromDir(dir), /does not contain both/)

  // Create and validate blank 4 MB flash image
  const dev = await mgr.createOrRepairDevice()
  assert.equal(dev.flashExists, true)
  assert.equal(dev.flashSize, FLASH_SIZE)
  assert.equal(dev.flashCorrupt, false)
  assert.equal(dev.flashed, false)

  // Simulate flash corruption and stale candidate recovery
  await writeFile(mgr.flashPath, 'bad-size')
  await writeFile(mgr.candidatePath, 'interrupted-candidate')
  const corrupt = await mgr.inspectDevice()
  assert.equal(corrupt.flashCorrupt, true)
  assert.equal(corrupt.candidateStale, true)

  const repaired = await mgr.createOrRepairDevice()
  assert.equal(repaired.flashCorrupt, false)
  assert.equal(repaired.candidateStale, false)
  assert.equal(repaired.flashSize, FLASH_SIZE)

  // Ephemeral loopback port allocation
  const port = await freeLoopbackPort()
  assert.ok(port >= 1024 && port <= 65535)

  // Reject altered runtime executable even if files exist
  const rt = join(dir, 'qemu-runtime')
  await mkdir(join(rt, 'qemu', 'bin'), { recursive: true })
  await mkdir(join(rt, 'qemu', 'share', 'qemu'), { recursive: true })
  await mkdir(join(rt, 'esptool-windows-amd64'), { recursive: true })
  await writeFile(join(rt, 'qemu', 'bin', 'qemu-system-xtensa.exe'), 'tampered')
  await writeFile(join(rt, 'esptool-windows-amd64', 'esptool.exe'), 'tampered')
  await writeFile(join(rt, 'qemu', 'share', 'qemu', 'esp32-v3-rom.bin'), 'rom')
  await writeFile(join(rt, 'qemu', 'share', 'qemu', 'esp32-v3-rom-app.bin'), 'rom-app')
  const rejected = await mgr.discoverRuntime()
  assert.equal(rejected.available, false)
  assert.match(rejected.error, /checksum/i)
  assert.ok(QEMU_EXE_SHA && ESPTOOL_EXE_SHA)
})

test('UpdateManager never checks or installs while firmware upload is busy', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bms-upd-guard-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  let busy = true
  let calls = 0
  const mgr = createUpdater({
    app: { getVersion: () => '1.1.0', getPath: () => dir, quit: () => {} },
    view: { isDestroyed: () => false, setProgressBar: () => {} },
    dialog: { showMessageBox: async () => ({ response: 1 }) },
    request: async () => {
      calls++
      return Response.json({ tag_name: 'v1.1.1', assets: [] })
    },
    canUpdate: () => !busy
  })
  const s1 = await mgr.check(true)
  assert.equal(s1.status, 'idle')
  assert.equal(calls, 0)
  busy = false
  await mgr.check(true)
  assert.equal(calls, 1)
})

test('createEsptoolProgressTracker parses esptool percentages accurately across flash regions', () => {
  const events = []
  const track = createEsptoolProgressTracker(
    [
      { offset: 0x1000, name: 'BMS_Monitor.ino.bootloader.bin', size: 20000 },
      { offset: 0x10000, name: 'BMS_Monitor.ino.bin', size: 300000 }
    ],
    p => events.push(p)
  )
  track('Writing at 0x00001000... (100 %)\r')
  track('Writing at 0x00010000... (50 %)\nWriting at 0x00034000... (100 %)\n')
  assert.equal(events.length, 3)
  assert.equal(events[0].percent, 6)
  assert.match(events[0].label, /bootloader\.bin · 100%/)
  assert.equal(events[1].percent, 53)
  assert.match(events[1].label, /BMS_Monitor\.ino\.bin · 50%/)
  assert.equal(events[2].percent, 99)
})

test('createCliProgressTracker parses Arduino CLI download MiB percentages accurately', () => {
  const events = []
  const track = createCliProgressTracker('Installing classic ESP32 compiler', p => events.push(p))
  track('esp32:esp32@2.0.17 235.22 MiB / 242.86 MiB 96.85% 00m01s\r')
  assert.equal(events.length, 1)
  assert.equal(events[0].percent, 97)
  assert.equal(events[0].phase, 'downloading')
  assert.match(events[0].label, /esp32:esp32@2\.0\.17 \(97%\)/)
})

test('loadVerifiedPrebuilt verifies SHA-256 of stock sketch, HAL header, and all 4 binaries', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'bms-prebuilt-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const sketchFile = join(dir, 'BMS_Monitor.ino')
  const halFile = join(dir, 'bms_qemu_hal.h')
  await writeFile(sketchFile, 'void setup(){}\nvoid loop(){}\n')
  await writeFile(halFile, '// hal\n')
  const preDir = join(dir, 'firmware', 'prebuilt', 'virtual')
  await mkdir(preDir, { recursive: true })
  const sha = b => createHash('sha256').update(b).digest('hex')
  const files = {}
  for (const name of ['BMS_Monitor.ino.bootloader.bin', 'BMS_Monitor.ino.partitions.bin', 'boot_app0.bin', 'BMS_Monitor.ino.bin']) {
    const buf = Buffer.from('bin-' + name)
    await writeFile(join(preDir, name), buf)
    files[name] = { size: buf.length, sha256: sha(buf) }
  }
  await writeFile(join(preDir, 'manifest.json'), JSON.stringify({
    profile: 'virtual',
    sketchSha256: sha('void setup(){}\nvoid loop(){}\n'),
    halSha256: sha('// hal\n'),
    files
  }))
  const ok = await loadVerifiedPrebuilt('virtual', sketchFile, halFile, { devWorkspace: dir })
  assert.ok(ok && ok.profile === 'virtual' && ok.regions[0x10000].endsWith('BMS_Monitor.ino.bin'))
  await writeFile(join(preDir, 'BMS_Monitor.ino.bin'), Buffer.from('tampered'))
  const rejected = await loadVerifiedPrebuilt('virtual', sketchFile, halFile, { devWorkspace: dir })
  assert.equal(rejected, null)
})
