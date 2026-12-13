// Desktop-only QEMU 9.2.2 + esptool 5.7.0 manager for Virtual ESP32 (classic esp32).
// No physical COM port access; all emulator sockets bind exclusively to 127.0.0.1.
const { createHash } = require('node:crypto')
const { createReadStream } = require('node:fs')
const fs = require('node:fs/promises')
const net = require('node:net')
const { join, resolve } = require('node:path')
const { spawn } = require('node:child_process')

const QEMU_URL =
  'https://github.com/espressif/qemu/releases/download/esp-develop-9.2.2-20261109/qemu-xtensa-softmmu-esp_develop_9.2.2_20261109-x86_64-w64-mingw32.tar.xz'
const QEMU_ARCHIVE_SHA = '1ffa852b5f80ac6d51cdfac463658323c27a22b94c0d7e74b58065b00b2bf25f'
const QEMU_EXE_SHA = '37156930f8f4e6c25633a6a1f277f241ef9eabadf369e931ecb2e3cbfed8401d'

const ESPTOOL_URL =
  'https://github.com/espressif/esptool/releases/download/v5.7.0/esptool-v5.7.0-windows-amd64.zip'
const ESPTOOL_ARCHIVE_SHA = 'c97911246149141eab535b3a6dd5367cd3c16ba17098bce27ac6af780708c9e9'
const ESPTOOL_EXE_SHA = 'a98579b64ff42147e43dabfdcdc17fe9ae697d78af0eed129cf8bc016ac31916'

const FLASH_SIZE = 4 * 1024 * 1024
const REQUIRED_ROMS = ['esp32-v3-rom.bin', 'esp32-v3-rom-app.bin']

async function fileSha256(filePath) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(filePath)) {
    hash.update(chunk)
  }
  return hash.digest('hex')
}

function bufferSha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

function freeLoopbackPort() {
  return new Promise((resolvePort, reject) => {
    const server = net.createServer()
    server.unref()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      server.close(err => (err ? reject(err) : resolvePort(port)))
    })
  })
}

function waitForPort(port, proc, timeoutMs = 6000) {
  const deadline = Date.now() + timeoutMs
  return new Promise((resolveReady, reject) => {
    const attempt = () => {
      if (proc && proc.exitCode !== null) {
        return reject(new Error('Virtual ESP32 exited before opening serial port.'))
      }
      const sock = net.createConnection({ host: '127.0.0.1', port })
      sock.once('connect', () => {
        sock.destroy()
        resolveReady()
      })
      sock.once('error', () => {
        sock.destroy()
        if (Date.now() >= deadline) {
          return reject(new Error('Timed out waiting for Virtual ESP32 serial socket.'))
        }
        setTimeout(attempt, 120)
      })
    }
    attempt()
  })
}

function createEsptoolProgressTracker(regions, progress = () => {}) {
  const ordered = [...regions].sort((a, b) => a.offset - b.offset)
  const totalBytes = ordered.reduce((sum, item) => sum + (item.size || item.buf?.length || 0), 0)
  if (!ordered.length || totalBytes <= 0) return () => {}
  let lineBuf = ''
  let highestOverall = 0
  return chunk => {
    lineBuf += String(chunk).replace(/\r/g, '\n')
    const parts = lineBuf.split('\n')
    lineBuf = parts.pop() || ''
    for (const line of parts) {
      const m = /Writing at 0x([0-9a-fA-F]+)\.\.\.\s*\((\d+)\s*%\)/.exec(line)
      if (!m) continue
      const addr = Number.parseInt(m[1], 16)
      const regionPct = Math.max(0, Math.min(100, Number.parseInt(m[2], 10)))
      let idx = ordered.findIndex(item => {
        const len = item.size || item.buf?.length || 0
        return addr >= item.offset && addr < item.offset + len
      })
      if (idx < 0) idx = ordered.findIndex(item => item.offset === addr)
      if (idx < 0) continue
      let before = 0
      for (let i = 0; i < idx; i++) {
        before += ordered[i].size || ordered[i].buf?.length || 0
      }
      const curSize = ordered[idx].size || ordered[idx].buf?.length || 0
      const overall = Math.min(99, Math.round(((before + (curSize * regionPct) / 100) / totalBytes) * 100))
      if (overall >= highestOverall) highestOverall = overall
      progress({
        percent: highestOverall,
        phase: 'flashing',
        label: `Writing ${ordered[idx].name} · ${regionPct}% (${idx + 1}/${ordered.length})`
      })
    }
  }
}

function runSubprocess(exe, args, cwd, log = () => {}, timeout = 140000) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(exe, args, {
      cwd,
      shell: false,
      windowsHide: true,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let tail = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => {
        const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        tail = (tail + text).slice(-128000)
        log(text)
      })
    }
    child.once('error', reject)
    child.once('close', code => {
      if (code === 0) resolveRun(tail)
      else reject(new Error(tail.trim().slice(-900) || `Tool exited with code ${code}`))
    })
  })
}

async function stopChildProcess(child) {
  if (!child || child.exitCode !== null) return
  await new Promise(done => {
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      done()
    }
    child.once('exit', finish)
    try {
      child.kill()
    } catch {}
    setTimeout(() => {
      if (!settled && child.exitCode === null) {
        try {
          child.kill('SIGKILL')
        } catch {}
      }
      finish()
    }, 2800).unref()
  })
}

async function findFilesRecursive(dir, filename, maxDepth = 4, out = []) {
  if (maxDepth < 0) return out
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const full = join(dir, entry.name)
    if (entry.isFile() && entry.name.toLowerCase() === filename.toLowerCase()) {
      out.push(full)
    } else if (entry.isDirectory()) {
      await findFilesRecursive(full, filename, maxDepth - 1, out)
    }
  }
  return out
}

async function pickVerifiedBinary(dir, filename, expectedSha) {
  const matches = await findFilesRecursive(dir, filename, 4)
  if (!matches.length) return null
  for (const candidate of matches) {
    if ((await fileSha256(candidate)) === expectedSha) return candidate
  }
  throw new Error(`${filename} checksum mismatch (expected verified release binary).`)
}

class QemuManager {
  constructor({
    userDataDir,
    runtimeBaseDir = '',
    resourcesDir = '',
    devWorkspace = '',
    isDev = false,
    request = fetch,
    run = runSubprocess,
    log = () => {}
  }) {
    this.userDataDir = userDataDir
    this.runtimeBaseDir = runtimeBaseDir || userDataDir
    this.resourcesDir = resourcesDir
    this.devWorkspace = devWorkspace
    this.isDev = isDev
    this.request = request
    this.run = run
    this.log = log

    this.runtimeDir = join(this.runtimeBaseDir, 'qemu-runtime')
    this.deviceDir = join(userDataDir, 'virtual-esp32')
    this.flashPath = join(this.deviceDir, 'flash.bin')
    this.candidatePath = join(this.deviceDir, 'flash.candidate.bin')
    this.metaPath = join(this.deviceDir, 'device.json')
    this.runningProc = null
    this.runningInfo = null
  }

  candidateRuntimeRoots() {
    const list = [{ kind: 'userData', dir: this.runtimeDir }]
    if (this.resourcesDir) {
      list.push({ kind: 'packaged', dir: join(this.resourcesDir, 'qemu-runtime') })
    }
    if (this.isDev && this.devWorkspace) {
      list.push({ kind: 'dev', dir: resolve(this.devWorkspace, '..', 'Espressif-QEMU') })
    }
    return list
  }

  async inspectRuntimeRoot(rootDir) {
    const qemuExe = join(rootDir, 'qemu', 'bin', 'qemu-system-xtensa.exe')
    const esptoolExe = join(rootDir, 'esptool-windows-amd64', 'esptool.exe')
    const romDir = join(rootDir, 'qemu', 'share', 'qemu')
    await fs.access(qemuExe)
    await fs.access(esptoolExe)
    for (const rom of REQUIRED_ROMS) {
      await fs.access(join(romDir, rom))
    }
    const qSha = await fileSha256(qemuExe)
    if (qSha !== QEMU_EXE_SHA) throw new Error('QEMU binary checksum mismatch.')
    const eSha = await fileSha256(esptoolExe)
    if (eSha !== ESPTOOL_EXE_SHA) throw new Error('esptool 5.7.0 binary checksum mismatch.')
    return { qemuExe, esptoolExe, romDir, qemuSha256: qSha, esptoolSha256: eSha }
  }

  async discoverRuntime() {
    let lastError = ''
    for (const item of this.candidateRuntimeRoots()) {
      try {
        const found = await this.inspectRuntimeRoot(item.dir)
        return { available: true, source: item.kind, rootDir: item.dir, ...found, error: '' }
      } catch (err) {
        if (item.kind === 'userData') lastError = String(err?.message || err)
      }
    }
    return {
      available: false,
      source: '',
      rootDir: '',
      qemuExe: '',
      esptoolExe: '',
      romDir: '',
      error: lastError || 'Virtual ESP32 runtime is not installed yet.'
    }
  }

  async downloadVerified(url, expectedSha, destFile, stageLabel, stage, progress = () => {}) {
    stage(stageLabel)
    const res = await this.request(url, { signal: AbortSignal.timeout(300000) })
    if (!res.ok) throw new Error(`Download failed (${res.status}) for ${url}`)
    const total = Number(res.headers?.get?.('content-length') || 0)
    let buf
    if (total > 0 && res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader()
      const chunks = []
      let received = 0
      let lastPct = -1
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        if (value && value.byteLength) {
          chunks.push(Buffer.from(value))
          received += value.byteLength
          const pct = Math.min(100, Math.round((received / total) * 100))
          if (pct !== lastPct) {
            lastPct = pct
            progress({
              percent: pct,
              phase: 'downloading',
              label: `${stageLabel} · ${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`
            })
          }
        }
      }
      buf = Buffer.concat(chunks)
    } else {
      buf = Buffer.from(await res.arrayBuffer())
    }
    if (bufferSha256(buf) !== expectedSha) {
      throw new Error(`SHA256 verification failed for ${stageLabel}. Retry the download.`)
    }
    await fs.writeFile(destFile, buf)
  }

  async installRuntime(stage = () => {}, progress = () => {}) {
    await fs.mkdir(this.runtimeBaseDir, { recursive: true })
    const work = await fs.mkdtemp(join(this.runtimeBaseDir, 'qemu-setup-'))
    const tarExe = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe')
    const staging = join(this.runtimeBaseDir, 'qemu-runtime.staging-' + Date.now())
    try {
      const qemuArchive = join(work, 'qemu.tar.xz')
      const esptoolArchive = join(work, 'esptool.zip')
      await this.downloadVerified(
        QEMU_URL,
        QEMU_ARCHIVE_SHA,
        qemuArchive,
        'Downloading Espressif QEMU 9.2.2 for classic ESP32',
        stage,
        progress
      )
      await this.downloadVerified(
        ESPTOOL_URL,
        ESPTOOL_ARCHIVE_SHA,
        esptoolArchive,
        'Downloading esptool 5.7.0 for QEMU socket flashing',
        stage,
        progress
      )

      const qExtract = join(work, 'q-extract')
      const eExtract = join(work, 'e-extract')
      await fs.mkdir(qExtract, { recursive: true })
      await fs.mkdir(eExtract, { recursive: true })

      stage('Extracting QEMU Xtensa emulator')
      await this.run(tarExe, ['-xf', qemuArchive, '-C', qExtract], work, this.log, 180000)

      stage('Extracting esptool 5.7.0')
      await this.run(tarExe, ['-xf', esptoolArchive, '-C', eExtract], work, this.log, 120000)

      return await this.stageVerifiedRuntime(qExtract, eExtract, stage)
    } finally {
      await fs.rm(work, { recursive: true, force: true }).catch(() => {})
    }
  }

  async importRuntimeFromDir(sourceDir, stage = () => {}) {
    return this.stageVerifiedRuntime(sourceDir, sourceDir, stage)
  }

  async stageVerifiedRuntime(qemuSearchDir, esptoolSearchDir, stage = () => {}) {
    await fs.mkdir(this.runtimeBaseDir, { recursive: true })
    const staging = join(this.runtimeBaseDir, 'qemu-runtime.staging-' + Date.now())
    try {
      const foundQemu = await pickVerifiedBinary(qemuSearchDir, 'qemu-system-xtensa.exe', QEMU_EXE_SHA)
      const foundEsptool = await pickVerifiedBinary(esptoolSearchDir, 'esptool.exe', ESPTOOL_EXE_SHA)
      if (!foundQemu || !foundEsptool) {
        throw new Error('Selected folder does not contain both qemu-system-xtensa.exe and esptool.exe.')
      }

      const qemuRoot = resolve(foundQemu, '..', '..')
      const esptoolRoot = resolve(foundEsptool, '..')
      await fs.mkdir(staging, { recursive: true })
      await fs.cp(qemuRoot, join(staging, 'qemu'), { recursive: true })
      await fs.cp(esptoolRoot, join(staging, 'esptool-windows-amd64'), { recursive: true })

      stage('Verifying QEMU binaries and ESP32 ROMs')
      await this.inspectRuntimeRoot(staging)

      await this.stop()
      const backup = join(this.runtimeBaseDir, 'qemu-runtime.prev-' + Date.now())
      let movedOld = false
      try {
        await fs.access(this.runtimeDir)
        await fs.rename(this.runtimeDir, backup)
        movedOld = true
      } catch {}
      try {
        await fs.rename(staging, this.runtimeDir)
        if (movedOld) await fs.rm(backup, { recursive: true, force: true })
      } catch (err) {
        if (movedOld) {
          try {
            await fs.rename(backup, this.runtimeDir)
          } catch {}
        }
        throw err
      }
      return this.discoverRuntime()
    } finally {
      await fs.rm(staging, { recursive: true, force: true }).catch(() => {})
    }
  }

  async readMeta() {
    try {
      const raw = JSON.parse(await fs.readFile(this.metaPath, 'utf8'))
      return raw && typeof raw === 'object' ? raw : {}
    } catch {
      return {}
    }
  }

  async writeMeta(meta) {
    await fs.mkdir(this.deviceDir, { recursive: true })
    const tmp = this.metaPath + '.tmp'
    await fs.writeFile(tmp, JSON.stringify(meta, null, 2))
    await fs.rename(tmp, this.metaPath)
  }

  async inspectDevice() {
    await fs.mkdir(this.deviceDir, { recursive: true })
    const meta = await this.readMeta()
    let flashExists = false
    let flashSize = 0
    let flashCorrupt = false
    try {
      const st = await fs.stat(this.flashPath)
      flashExists = st.isFile()
      flashSize = st.size
      flashCorrupt = flashSize !== FLASH_SIZE
    } catch {}
    let candidateStale = false
    try {
      await fs.access(this.candidatePath)
      candidateStale = true
    } catch {}
    return {
      flashExists,
      flashSize,
      flashCorrupt,
      candidateStale,
      flashed: Boolean(flashExists && !flashCorrupt && meta.flashedAt && meta.profile),
      profile: meta.profile || '',
      sketchHash: meta.sketchHash || '',
      firmwareLabel: meta.firmwareLabel || '',
      flashedAt: meta.flashedAt || '',
      verifiedRegions: Array.isArray(meta.verifiedRegions) ? meta.verifiedRegions : [],
      running: Boolean(this.runningProc && this.runningProc.exitCode === null),
      runningInfo: this.runningInfo
    }
  }

  async ensureBlankFlash(targetPath = this.flashPath) {
    await fs.mkdir(this.deviceDir, { recursive: true })
    const tmp = targetPath + '.tmp'
    await fs.writeFile(tmp, Buffer.alloc(FLASH_SIZE, 0xff))
    await fs.rename(tmp, targetPath)
  }

  async createOrRepairDevice() {
    const info = await this.inspectDevice()
    if (!info.flashExists || info.flashCorrupt) {
      await this.ensureBlankFlash(this.flashPath)
      await this.writeMeta({ createdAt: new Date().toISOString() })
    }
    if (info.candidateStale) {
      await fs.rm(this.candidatePath, { force: true }).catch(() => {})
    }
    return this.inspectDevice()
  }

  async resetFlash() {
    await this.stop()
    await this.ensureBlankFlash(this.flashPath)
    await fs.rm(this.candidatePath, { force: true }).catch(() => {})
    await this.writeMeta({ createdAt: new Date().toISOString() })
    return this.inspectDevice()
  }

  async flashFirmware({ regions, profile, sketchHash, label, stage = () => {}, progress = () => {} }) {
    if (!['production', 'virtual'].includes(profile)) {
      throw new Error('Unknown virtual firmware profile.')
    }
    const runtime = await this.discoverRuntime()
    if (!runtime.available) {
      throw new Error('Virtual ESP32 runtime is missing. Install QEMU runtime first.')
    }
    await this.stop()
    await fs.mkdir(this.deviceDir, { recursive: true })

    let dlProc = null
    try {
      // Prepare candidate flash image without risking the last known-good flash.bin
      const current = await this.inspectDevice()
      if (current.flashExists && !current.flashCorrupt) {
        await fs.copyFile(this.flashPath, this.candidatePath)
      } else {
        await this.ensureBlankFlash(this.candidatePath)
      }

      const regionEntries = Object.entries(regions)
        .map(([offset, file]) => ({ offset: Number(offset), file }))
        .sort((a, b) => a.offset - b.offset)

      const regionBuffers = []
      for (const item of regionEntries) {
        const buf = await fs.readFile(item.file)
        if (!buf.length || item.offset + buf.length > FLASH_SIZE) {
          throw new Error(`Firmware binary out of 4 MB flash bounds at 0x${item.offset.toString(16)}.`)
        }
        regionBuffers.push({ ...item, buf, name: item.file.split(/[\\/]/).pop() })
      }

      const port = await freeLoopbackPort()
      stage('Starting QEMU ESP32 in download mode')
      const qArgs = [
        '-M', 'esp32',
        '-display', 'none',
        '-monitor', 'none',
        '-nic', 'none',
        '-L', runtime.romDir,
        '-drive', `file=${this.candidatePath},if=mtd,format=raw`,
        '-global', 'driver=esp32.gpio,property=strap_mode,value=0x0f',
        '-serial', `tcp:127.0.0.1:${port},server=on,wait=off`
      ]
      dlProc = spawn(runtime.qemuExe, qArgs, {
        cwd: this.deviceDir,
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
      dlProc.stderr.on('data', d => this.log(d.toString()))
      await waitForPort(port, dlProc, 6000)

      stage('Flashing 4 MB virtual SPI flash via esptool 5.7.0')
      progress({ percent: 0, phase: 'flashing', label: `Connecting esptool 5.7.0 to 127.0.0.1:${port}` })
      const esptoolArgs = [
        '--chip', 'esp32',
        '--port', `socket://127.0.0.1:${port}`,
        '--before', 'no-reset',
        '--after', 'no-reset',
        '--no-stub',
        'write-flash',
        '--no-compress'
      ]
      for (const item of regionBuffers) {
        esptoolArgs.push('0x' + item.offset.toString(16), item.file)
      }
      const trackFlash = createEsptoolProgressTracker(regionBuffers, progress)
      const uploadOut = await this.run(
        runtime.esptoolExe,
        esptoolArgs,
        this.deviceDir,
        chunk => {
          this.log(chunk)
          trackFlash(chunk)
        },
        150000
      )
      if (!uploadOut.includes('Connected to ESP32 on socket://')) {
        throw new Error('Virtual ESP32 upload did not confirm ESP32 socket connection.')
      }
      if (dlProc.exitCode !== null) {
        throw new Error('QEMU stopped unexpectedly during flashing.')
      }
      await stopChildProcess(dlProc)
      dlProc = null

      stage('Verifying flashed regions byte-for-byte')
      const memory = await fs.readFile(this.candidatePath)
      if (memory.length !== FLASH_SIZE) {
        throw new Error('Candidate virtual flash size check failed.')
      }
      const verified = []
      for (let idx = 0; idx < regionBuffers.length; idx++) {
        const item = regionBuffers[idx]
        const slice = memory.subarray(item.offset, item.offset + item.buf.length)
        if (!slice.equals(item.buf)) {
          throw new Error(`Byte-for-byte verification failed at 0x${item.offset.toString(16)}.`)
        }
        const sha256 = bufferSha256(item.buf)
        verified.push({
          name: item.name,
          offset: '0x' + item.offset.toString(16),
          size: item.buf.length,
          sha256
        })
        this.log(`\nVerified 0x${item.offset.toString(16)} ${item.name} (${item.buf.length} bytes)`)
        progress({
          percent: Math.round(((idx + 1) / regionBuffers.length) * 100),
          phase: 'verifying',
          label: `Verified ${idx + 1}/${regionBuffers.length} · ${item.name}`
        })
      }

      await fs.rename(this.candidatePath, this.flashPath)
      await this.writeMeta({
        createdAt: current.flashedAt || new Date().toISOString(),
        flashedAt: new Date().toISOString(),
        profile,
        sketchHash,
        firmwareLabel: label || (profile === 'virtual' ? 'Virtual sensor circuit' : 'Production firmware'),
        verifiedRegions: verified
      })
      return this.inspectDevice()
    } finally {
      if (dlProc) await stopChildProcess(dlProc)
      await fs.rm(this.candidatePath, { force: true }).catch(() => {})
    }
  }

  async start({ stage = () => {} } = {}) {
    const runtime = await this.discoverRuntime()
    if (!runtime.available) {
      throw new Error('Virtual ESP32 runtime is missing. Install QEMU runtime first.')
    }
    const dev = await this.inspectDevice()
    if (dev.flashCorrupt || !dev.flashExists) {
      throw new Error('Virtual flash image is missing or corrupted. Reset or reflash Virtual ESP32.')
    }
    if (!dev.flashed) {
      throw new Error('Virtual ESP32 flash is blank. Compile and flash firmware first.')
    }
    await this.stop()

    const uart0Port = await freeLoopbackPort()
    const uart1Port = dev.profile === 'virtual' ? await freeLoopbackPort() : 0

    stage(`Booting Virtual ESP32 (${dev.profile === 'virtual' ? 'virtual sensor circuit' : 'bare production board'})`)
    const qArgs = [
      '-M', 'esp32',
      '-display', 'none',
      '-monitor', 'none',
      '-nic', 'none',
      '-L', runtime.romDir,
      '-drive', `file=${this.flashPath},if=mtd,format=raw`,
      '-serial', `tcp:127.0.0.1:${uart0Port},server=on,wait=off`
    ]
    if (uart1Port) {
      qArgs.push('-serial', `tcp:127.0.0.1:${uart1Port},server=on,wait=off`)
    }

    const proc = spawn(runtime.qemuExe, qArgs, {
      cwd: this.deviceDir,
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    })
    proc.stdout.on('data', d => this.log(d.toString()))
    proc.stderr.on('data', d => this.log(d.toString()))
    proc.once('exit', () => {
      if (this.runningProc === proc) {
        this.runningProc = null
        this.runningInfo = null
      }
    })

    try {
      await waitForPort(uart0Port, proc, 6000)
      if (uart1Port) await waitForPort(uart1Port, proc, 6000)
    } catch (err) {
      await stopChildProcess(proc)
      throw err
    }

    this.runningProc = proc
    this.runningInfo = {
      profile: dev.profile,
      uart0Port,
      uart1Port,
      startedAt: new Date().toISOString()
    }
    return this.runningInfo
  }

  async stop() {
    const proc = this.runningProc
    this.runningProc = null
    this.runningInfo = null
    if (proc) await stopChildProcess(proc)
  }
}

module.exports = {
  QemuManager,
  QEMU_URL,
  QEMU_ARCHIVE_SHA,
  QEMU_EXE_SHA,
  ESPTOOL_URL,
  ESPTOOL_ARCHIVE_SHA,
  ESPTOOL_EXE_SHA,
  FLASH_SIZE,
  freeLoopbackPort,
  fileSha256,
  createEsptoolProgressTracker
}
