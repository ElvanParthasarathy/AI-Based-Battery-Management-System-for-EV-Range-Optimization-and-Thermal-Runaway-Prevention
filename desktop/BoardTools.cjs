// Desktop-only. No serial or process-launch endpoint is exposed over HTTP.
const { join, resolve, basename } = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { QemuManager, createEsptoolProgressTracker } = require('./QemuManager.cjs')
const {
  PINNED_ESP32_CORE,
  REQUIRED_LIBRARIES,
  isValidCoreSpec,
  isValidLibSpec,
  discoverLocalArduino,
  reuseLocalIndexesAndCli,
  cleanupTempCliDirs,
  parseJsonSafe,
  parseCompilerDiagnostics
} = require('./ArduinoToolchain.cjs')

const CLASSIC_BOARD = {
  label: 'ESP32 DevKit V1 (30-pin)',
  fqbn: 'esp32:esp32:esp32doit-devkit-v1:FlashFreq=40,UploadSpeed=115200',
  bootloaderOffset: 0x1000,
  minimumFlashMb: 4,
  partitions: 'default 4 MB partition layout'
}
const target = 'esp32:esp32:esp32'
const classicChip = /^ESP32(?:-(?:D0WD\w*|D2WD\w*|U4WD\w*|PICO-\w+|S0WD)(?:-[a-z0-9]+)*)?(?:\s|\(|$)/i
const core = 'esp32:esp32@2.0.17'
const index = 'https://espressif.github.io/arduino-esp32/package_esp32_index.json'
const libs = [
  'OneWire@2.3.8',
  'DallasTemperature@3.9.0',
  'Adafruit BusIO@1.17.2',
  'Adafruit GFX Library@1.12.1',
  'Adafruit SSD1306@2.5.15'
]
const cliURL = 'https://github.com/arduino/arduino-cli/releases/download/v1.5.1/arduino-cli_1.5.1_Windows_64bit.zip'
const sha = 'fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'
const hash = data => createHash('sha256').update(data).digest('hex')
const recipe = hash([sha, core, ...libs].join('|'))
const readyFiles = ['bootloader.bin', 'partitions.bin', 'bin'].map(s => 'BMS_Monitor.ino.' + s)

function processRun(exe, args, log, timeout = 1200000, runOpts = {}) {
  return new Promise((resolveRun, reject) => {
    if (runOpts.signal?.aborted) return reject(new Error('Task cancelled.'))
    let cancelled = false
    const spawnOpts = {
      shell: false,
      windowsHide: true,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe']
    }
    if (runOpts && runOpts.env) spawnOpts.env = { ...process.env, ...runOpts.env }
    const child = spawn(exe, args, spawnOpts)
    const onAbort = () => {
      cancelled = true
      try { child.kill() } catch {}
    }
    if (runOpts && runOpts.signal) {
      if (runOpts.signal.aborted) {
        onAbort()
      } else {
        runOpts.signal.addEventListener('abort', onAbort, { once: true })
      }
    }
    let tail = ''
    let json = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => {
        const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        if (runOpts.captureJson && stream === child.stdout) {
          json += text
        } else {
          tail = (tail + text).slice(-12000)
          log(text)
        }
      })
    }
    child.once('error', err => {
      runOpts?.signal?.removeEventListener?.('abort', onAbort)
      reject(cancelled ? new Error('Task cancelled.') : err)
    })
    child.once('close', code => {
      runOpts?.signal?.removeEventListener?.('abort', onAbort)
      if (cancelled) return reject(new Error('Task cancelled.'))
      return code === 0
        ? resolveRun(runOpts.captureJson ? json : tail)
        : reject(new Error(tail.trim().slice(-1000) || 'Tool stopped. Check installation and retry.'))
    })
  })
}

function validPort(name, ports) {
  return /^COM[1-9]\d{0,3}$/.test(name) && ports.some(p => p.port === name && p.usb === true && p.kind === 'usb')
}

function validateSketchSource(source) {
  if (!source || typeof source !== 'string' || source.length > 140000 || source.includes('\0')) {
    throw Error('Choose a single non-empty sketch under 140,000 characters.')
  }
  if (!/\bvoid\s+setup\s*\(/.test(source) || !/\bvoid\s+loop\s*\(/.test(source)) {
    throw Error('Sketch must define both setup() and loop() functions for ESP32.')
  }
}

function transformForVirtualQemu(source) {
  let patched = source.replace(
    /^#include\s+<(?:Wire|OneWire|DallasTemperature|Adafruit_GFX|Adafruit_SSD1306)\.h>[ \t]*\r?\n?/gm,
    ''
  )
  if (/#include\s+<Arduino\.h>/.test(patched)) {
    patched = patched.replace('#include <Arduino.h>', '#include <Arduino.h>\n#include "bms_qemu_hal.h"')
  } else {
    patched = '#include "bms_qemu_hal.h"\n' + patched
  }
  if (/^#define\s+BENCH_OUTPUTS\s+\d+\s*$/m.test(patched)) {
    patched = patched.replace(/^#define\s+BENCH_OUTPUTS\s+\d+\s*$/m, '#define BENCH_OUTPUTS bmsQemuDrive')
  } else {
    patched = '#define BENCH_OUTPUTS bmsQemuDrive\n' + patched
  }
  return patched
}

function createCliProgressTracker(stageLabel, progress = () => {}) {
  let lineBuf = ''
  return chunk => {
    lineBuf += String(chunk).replace(/\r/g, '\n')
    const parts = lineBuf.split('\n')
    lineBuf = parts.pop() || ''
    for (const raw of parts) {
      const line = raw.trim()
      if (!line) continue
      const m = /^(\S+)\s+[\d.]+\s+\w+\s*\/\s*[\d.]+\s+\w+\s+(\d+(?:\.\d+)?)%/.exec(line)
      if (!m) continue
      const pct = Math.max(0, Math.min(100, Math.round(Number(m[2]))))
      progress({ percent: pct, phase: 'downloading', label: `${stageLabel} · ${m[1]} (${pct}%)` })
    }
  }
}

class Tools {
  constructor(root, { run = processRun, request = fetch, log = () => {} } = {}) {
    this.root = root
    this.run = run
    this.request = request
    this.log = log
    this.exe = join(root, 'arduino-cli.exe')
    this.config = join(root, 'arduino-cli.yaml')
    this.done = join(root, 'installed.json')
    this.sketch = join(root, 'BMS_Monitor')
    this.output = join(root, 'out')
    this.virtualSketch = join(root, 'virtual-sketch', 'BMS_Monitor')
    this.virtualOutput = join(root, 'out-qemu')
    this.probe = join(root, 'data', 'packages', 'esp32', 'tools', 'esptool_py', '4.5.1', 'esptool.exe')
    this.bootApp0 = join(
      root,
      'data',
      'packages',
      'esp32',
      'hardware',
      'esp32',
      '2.0.17',
      'tools',
      'partitions',
      'boot_app0.bin'
    )
    this.builds = { production: null, virtual: null }
  }

  async available() {
    try {
      const r = JSON.parse(await fs.readFile(this.done, 'utf8'))
      await fs.access(this.probe)
      return r.recipe === recipe && hash(await fs.readFile(this.exe)) === r.cli
    } catch {
      return false
    }
  }

  syncConfig() {
    if (!fsSync.existsSync(this.root)) return
    const expected = JSON.stringify({
      board_manager: { additional_urls: [index] },
      network: { connection_timeout: '180s' },
      directories: { data: join(this.root, 'data'), downloads: join(this.root, 'downloads'), user: join(this.root, 'user') },
      build_cache: { path: join(this.root, 'cache') }
    })
    try {
      if (fsSync.readFileSync(this.config, 'utf8') === expected) return
    } catch {}
    fsSync.writeFileSync(this.config, expected)
  }

  cli(args, onChunk, runOpts = null) {
    this.syncConfig()
    const logFn = onChunk ? chunk => { this.log(chunk); onChunk(chunk) } : this.log
    const effectiveOpts = runOpts ? { ...this._activeRunOpts, ...runOpts } : this._activeRunOpts
    const fullArgs = [...args, '--config-file', this.config, '--no-color']
    if (effectiveOpts) return this.run(this.exe, fullArgs, logFn, 1200000, effectiveOpts)
    return this.run(this.exe, fullArgs, logFn)
  }

  async install(stage, progress = () => {}, opts = {}) {
    await fs.mkdir(this.root, { recursive: true })
    await cleanupTempCliDirs(this.root)
    let dir = ''
    try {
      let haveCli = false
      let localInfo = null
      if (opts && opts.reuseLocal) {
        localInfo = await discoverLocalArduino({ env: opts.discoveryEnv })
        const reused = await reuseLocalIndexesAndCli(this, localInfo, stage)
        haveCli = reused.copiedCli || fsSync.existsSync(this.exe)
      }
      if (!haveCli) {
        dir = await fs.mkdtemp(join(this.root, 'cli-'))
        stage('Downloading Arduino CLI')
        const fetchSignal = opts?.signal
          ? AbortSignal.any([AbortSignal.timeout(180000), opts.signal])
          : AbortSignal.timeout(180000)
        const res = await this.request(cliURL, { signal: fetchSignal })
        if (!res.ok) throw Error('Cannot download Arduino CLI. Check your internet connection.')
        const total = Number(res.headers?.get?.('content-length') || 0)
        let archive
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
                  label: `Downloading Arduino CLI · ${(received / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB`
                })
              }
            }
          }
          archive = Buffer.concat(chunks)
        } else {
          archive = Buffer.from(await res.arrayBuffer())
        }
        if (hash(archive) !== sha) throw Error('Arduino CLI verification failed. Retry the download.')
        const zip = join(dir, 'tools.zip')
        await fs.writeFile(zip, archive)
        await this.run(join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-xf', zip, '-C', dir], this.log)
        await fs.copyFile(join(dir, 'arduino-cli.exe'), this.exe)
        await fs.unlink(zip)
      }
      this.syncConfig()
      const pkgIdxExists = fsSync.existsSync(join(this.root, 'data', 'package_index.json'))
      if (!pkgIdxExists) {
        stage('Checking board and library indexes')
        await this.cli(['core', 'update-index'], createCliProgressTracker('Updating board index', progress))
      } else {
        stage('Refreshing board and library indexes')
        try {
          await this.cli(['core', 'update-index'], createCliProgressTracker('Updating board index', progress))
        } catch {}
      }
      stage('Installing ESP32 compiler package')
      await this.cli(['core', 'install', core], createCliProgressTracker('Installing ESP32 compiler', progress))
      stage('Installing the sensor and OLED libraries')
      await this.cli(['lib', 'install', '--no-deps', ...libs], createCliProgressTracker('Installing ESP32 libraries', progress))
      await fs.access(this.probe)
      await fs.writeFile(this.done, JSON.stringify({ recipe, cli: hash(await fs.readFile(this.exe)) }))
    } finally {
      if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {})
      await cleanupTempCliDirs(this.root)
    }
  }

  async inspectArtifacts() {
    const out = {}
    for (const [key, dir] of [
      ['esp32', this.output],
      ['virtual', this.virtualOutput]
    ]) {
      const files = []
      for (const name of readyFiles) {
        try {
          const st = await fs.stat(join(dir, name))
          files.push({ name, size: st.size, mtime: st.mtime.toISOString() })
        } catch {}
      }
      out[key] = { dir, ready: files.length === readyFiles.length, files }
    }
    return out
  }

  async listCores() {
    if (!fsSync.existsSync(this.exe)) return []
    const raw = await this.cli(['core', 'list', '--format', 'json'], () => {}, { captureJson: true })
    const parsed = parseJsonSafe(raw, {})
    const list = Array.isArray(parsed) ? parsed : (parsed.platforms || [])
    return list.map(p => ({
      id: p.id || '',
      installed: p.installed_version || p.installed || '',
      latest: p.latest_version || p.latest || '',
      name: p.name || p.id || ''
    }))
  }

  async searchCores(query = 'esp32') {
    if (!fsSync.existsSync(this.exe)) return []
    const q = isValidCoreSpec(query) || isValidLibSpec(query) ? query.trim() : 'esp32'
    const parsed = await this.searchIndex(['core', 'search', q], 'board', async () => {
      const dataDir = join(this.root, 'data')
      const indexes = (await fs.readdir(dataDir)).filter(name => /^package(?:_[\w-]+)?_index\.json$/.test(name))
      if (!indexes.length) throw Error('Missing board index')
      const installed = new Map((await this.listCores()).map(core => [core.id, core.installed]))
      const platforms = new Map()
      for (const name of indexes) {
        const { packages } = JSON.parse(await fs.readFile(join(dataDir, name), 'utf8'))
        for (const pkg of packages) for (const platform of pkg.platforms || []) {
          const id = `${pkg.name}:${platform.architecture}`
          const searchable = [id, platform.name, ...(platform.boards || []).map(board => board.name)].join(' ').toLowerCase()
          if (!searchable.includes(q.toLowerCase())) continue
          const entry = platforms.get(id) || { id, name: platform.name, installed_version: installed.get(id), releases: {} }
          entry.releases[platform.version] = true
          entry.latest_version ||= platform.version
          platforms.set(id, entry)
        }
      }
      return { platforms: [...platforms.values()] }
    })
    const list = Array.isArray(parsed) ? parsed : (parsed.platforms || [])
    return list.slice(0, 20).map(p => ({
      id: p.id || '',
      latest: p.latest_version || p.latest || '',
      installed: p.installed_version || '',
      name: p.name || p.id || '',
      releases: Object.keys(p.releases || {}).slice(-8)
    }))
  }

  async installCore(spec, progress = () => {}) {
    if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
    await this.cli(['core', 'install', spec.trim()], createCliProgressTracker(`Installing ${spec.trim()}`, progress))
    await fs.writeFile(this.done, JSON.stringify({ recipe, cli: hash(await fs.readFile(this.exe)) })).catch(() => {})
  }

  async upgradeCore(spec, progress = () => {}) {
    if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
    await this.cli(['core', 'upgrade', spec.trim()], createCliProgressTracker(`Upgrading ${spec.trim()}`, progress))
  }

  async removeCore(spec) {
    if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
    await this.cli(['core', 'uninstall', spec.trim()])
  }

  async listLibs() {
    if (!fsSync.existsSync(this.exe)) return []
    const raw = await this.cli(['lib', 'list', '--format', 'json'], () => {}, { captureJson: true })
    const parsed = parseJsonSafe(raw, {})
    const list = Array.isArray(parsed) ? parsed : (parsed.installed_libraries || [])
    return list.map(item => {
      const lib = item.library || item
      const rel = item.release || {}
      return {
        name: lib.name || '',
        version: lib.version || '',
        latest: rel.version || lib.version || '',
        author: lib.author || '',
        category: lib.category || '',
        website: lib.website || '',
        sentence: lib.sentence || '',
        location: lib.location || ''
      }
    })
  }

  async searchLibs(query) {
    if (!fsSync.existsSync(this.exe)) return []
    if (!isValidLibSpec(query)) throw Error('Enter a valid library name to search.')
    const q = query.trim()
    const parsed = await this.searchIndex(['lib', 'search', '--omit-releases-details', `name:"${q}"`], 'library', async () => {
      const { libraries } = JSON.parse(await fs.readFile(join(this.root, 'data', 'library_index.json'), 'utf8'))
      const matches = new Map()
      for (const entry of libraries) {
        if (entry.name.toLowerCase().includes(q.toLowerCase())) matches.set(entry.name, { name: entry.name, latest: entry })
      }
      return { libraries: [...matches.values()] }
    })
    const list = Array.isArray(parsed) ? parsed : (parsed.libraries || [])
    return list.slice(0, 24).map(lib => ({
      name: lib.name || '',
      version: lib.latest?.version || '',
      author: lib.latest?.author || '',
      category: lib.latest?.category || '',
      sentence: lib.latest?.sentence || ''
    }))
  }

  async searchIndex(args, label, readCache) {
    try {
      const raw = await this.cli([...args, '--format', 'json'], () => {}, {
        captureJson: true,
        env: { ARDUINO_NETWORK_CONNECTION_TIMEOUT: '5s' }
      })
      return JSON.parse(raw)
    } catch (err) {
      if (this._activeRunOpts?.signal.aborted) throw err
      try {
        const cached = await readCache()
        this.log(`Using the cached Arduino ${label} index.\n`)
        return cached
      } catch {
        throw Error(`Arduino ${label} index unavailable. Connect to the internet and retry. ${err.message}`)
      }
    }
  }

  async installLib(spec, progress = () => {}) {
    if (!isValidLibSpec(spec)) throw Error('Invalid library name or version.')
    await this.cli(['lib', 'install', spec.trim()], createCliProgressTracker(`Installing library ${spec.trim()}`, progress))
  }

  async upgradeLib(name, progress = () => {}) {
    if (!isValidLibSpec(name)) throw Error('Invalid library name.')
    await this.cli(['lib', 'upgrade', name.trim()], createCliProgressTracker(`Upgrading ${name.trim()}`, progress))
  }

  async removeLib(name) {
    if (!isValidLibSpec(name)) throw Error('Invalid library name.')
    await this.cli(['lib', 'uninstall', name.trim()])
  }

  async importLibZip(zipPath) {
    await fs.access(zipPath)
    await this.cli(['lib', 'install', '--zip-path', zipPath], null, { env: { ARDUINO_LIBRARY_ENABLE_UNSAFE_INSTALL: 'true' } })
  }

  async importLibFolder(dirPath) {
    const props = join(dirPath, 'library.properties')
    let libName = basename(dirPath).replace(/[^a-z0-9 ._-]/gi, '_')
    try {
      const txt = await fs.readFile(props, 'utf8')
      const m = /^name=(.+)$/m.exec(txt)
      if (m) libName = m[1].trim().replace(/[^a-z0-9 ._-]/gi, '_')
    } catch {}
    if (!libName) throw Error('Selected folder is missing a valid library name.')
    const targetDir = join(this.root, 'user', 'libraries', libName)
    await fs.mkdir(join(this.root, 'user', 'libraries'), { recursive: true })
    await fs.cp(dirPath, targetDir, { recursive: true })
    return libName
  }

  async healthCheck(localOverride = null) {
    const cliExists = fsSync.existsSync(this.exe)
    let cliVersion = ''
    if (cliExists) {
      try {
        const out = await this.run(this.exe, ['version', '--no-color'], () => {}, 10000)
        const m = /Version:\s*([^\s]+)/i.exec(out)
        cliVersion = m ? m[1] : out.trim().slice(0, 40)
      } catch {}
    }
    const [esptoolOk, bootApp0Ok, cores, libraries, artifacts, localArduino] = await Promise.all([
      fs.access(this.probe).then(() => true).catch(() => false),
      fs.access(this.bootApp0).then(() => true).catch(() => false),
      cliExists ? this.listCores().catch(() => []) : [],
      cliExists ? this.listLibs().catch(() => []) : [],
      this.inspectArtifacts(),
      localOverride ? Promise.resolve(localOverride) : discoverLocalArduino()
    ])
    const installedLibNames = new Set(libraries.map(l => l.name))
    const requiredMissing = REQUIRED_LIBRARIES.filter(spec => !installedLibNames.has(spec.split('@')[0]))
    const espCore = cores.find(c => c.id === 'esp32:esp32') || null
    const ok = Boolean(cliExists && cliVersion && esptoolOk && bootApp0Ok && espCore && requiredMissing.length === 0)
    return {
      ok,
      root: this.root,
      cliExists,
      cliVersion,
      esptoolOk,
      bootApp0Ok,
      pinnedCore: PINNED_ESP32_CORE,
      espCore,
      cores,
      libraries,
      requiredMissing,
      artifacts,
      localArduino,
      checkedAt: new Date().toISOString()
    }
  }

  async fingerprints(outputDir = this.output) {
    return Promise.all(readyFiles.map(async f => hash(await fs.readFile(join(outputDir, f)))))
  }

  regionPaths(outputDir = this.output) {
    const bootOff = CLASSIC_BOARD.bootloaderOffset
    return {
      [bootOff]: join(outputDir, 'BMS_Monitor.ino.bootloader.bin'),
      0x8000: join(outputDir, 'BMS_Monitor.ino.partitions.bin'),
      0xe000: this.bootApp0,
      0x10000: join(outputDir, 'BMS_Monitor.ino.bin')
    }
  }

  async compile(source) {
    this.builds.production = null
    if (!source || source.length > 140000 || source.includes('\0')) {
      throw Error('Choose a single non-empty sketch under 140,000 characters.')
    }
    await fs.mkdir(this.sketch, { recursive: true })
    await fs.mkdir(this.output, { recursive: true })
    await fs.writeFile(join(this.sketch, 'BMS_Monitor.ino'), source)
    await this.cli(['compile', '--fqbn', CLASSIC_BOARD.fqbn, '--output-dir', this.output, '--jobs', '1', this.sketch])
    const entry = {
      profile: 'production',
      source,
      sketchHash: hash(source),
      files: await this.fingerprints(this.output),
      sketchDir: this.sketch,
      outputDir: this.output,
      regions: this.regionPaths()
    }
    this.builds.production = entry
    return entry
  }

  async compileVirtual(source, halHeaderPath) {
    this.builds.virtual = null
    validateSketchSource(source)
    const halCode = await fs.readFile(halHeaderPath, 'utf8')
    const patched = transformForVirtualQemu(source)
    await fs.mkdir(this.virtualSketch, { recursive: true })
    await fs.mkdir(this.virtualOutput, { recursive: true })
    await fs.writeFile(join(this.virtualSketch, 'BMS_Monitor.ino'), patched)
    await fs.writeFile(join(this.virtualSketch, 'bms_qemu_hal.h'), halCode)
    await this.cli([
      'compile',
      '--fqbn',
      target,
      '--output-dir',
      this.virtualOutput,
      '--jobs',
      '1',
      this.virtualSketch
    ])
    const files = await this.fingerprints(this.virtualOutput)
    this.builds.virtual = {
      profile: 'virtual',
      source,
      sketchHash: hash(source),
      files,
      outputDir: this.virtualOutput,
      regions: this.regionPaths(this.virtualOutput)
    }
    return this.builds.virtual
  }

  async verifyBuild(profile, source) {
    const build = profile === 'virtual' ? this.builds.virtual : this.builds.production
    if (!build || build.source !== source) {
      throw Error('The sketch changed. Compile this version first.')
    }
    const outputDir = build.outputDir || this.output
    if ((await this.fingerprints(outputDir)).some((h, i) => h !== build.files[i])) {
      throw Error('Build files changed. Compile again.')
    }
    if (profile === 'virtual') {
      await fs.access(build.regions?.[0xe000] || this.bootApp0)
    }
    return build
  }

  async probeBoard(port, inspect, fallbackProbe = '') {
    const { ports, connected } = await inspect()
    if (connected) {
      throw Error('Disconnect the serial monitor before probing.')
    }
    if (!validPort(port, ports)) {
      throw Error('Select a connected USB serial port first.')
    }
    let exe = this.probe
    try {
      await fs.access(exe)
    } catch {
      if (fallbackProbe) {
        try {
          await fs.access(fallbackProbe)
          exe = fallbackProbe
        } catch {
          exe = ''
        }
      } else {
        exe = ''
      }
    }
    if (!exe) {
      throw Error('Chip probe tool (esptool) not installed yet. Click Prepare tools or Install QEMU first.')
    }
    let out = ''
    try {
      out = await this.run(exe, ['--chip', 'auto', '--port', port, 'flash_id'], this.log, 30000, this._activeRunOpts)
    } catch (err) {
      const msg = String(err?.message || err)
      if (/access is denied|could not open port|busy/i.test(msg)) {
        throw Error(`${port} is occupied by another program or serial monitor. Close it and retry.`)
      }
      if (/failed to connect|timed out|no serial data/i.test(msg)) {
        throw Error(
          `No response from bootloader on ${port}. Check that your cable carries data (not charge-only), or hold BOOT, tap RST, then release BOOT.`
        )
      }
      throw err
    }
    const chipMatch = /(?:Chip is\s+|Chip type:\s*)([^\r\n]+)/i.exec(out)
    const chip = chipMatch ? chipMatch[1].trim() : 'Unknown'
    if (!classicChip.test(chip)) {
      throw Error('Unsupported chip on ' + port + ': ' + chip + '. Expected a classic ESP32. No firmware was written.')
    }
    const flashMatch = /Detected flash size:\s*(\d+)\s*(KB|MB)\b/i.exec(out)
    const flashMb = flashMatch
      ? Number(flashMatch[1]) / (flashMatch[2].toUpperCase() === 'KB' ? 1024 : 1)
      : null
    return {
      ok: true,
      port,
      chip,
      flashMb,
      checkedAt: new Date().toISOString()
    }
  }

  async upload(source, port, inspect, confirm, progress = () => {}) {
    const profile = CLASSIC_BOARD
    const { sketch: sketchDir, output: outputDir } = this
    const built = this.builds.production
    if (!built || built.source !== source) throw Error('The sketch changed. Compile for ' + profile.label + ' first.')
    if (!/^#define\s+BENCH_OUTPUTS\s+0\s*$/m.test(source)) throw Error('Restore the monitor-only sketch before uploading.')
    const verify = async () => {
      const { ports, connected } = await inspect()
      if (connected) throw Error('Disconnect the serial monitor before flashing.')
      if (!validPort(port, ports)) throw Error('Select a connected USB serial port first.')
      if ((await this.fingerprints(outputDir)).some((h, i) => h !== built.files[i])) {
        throw Error('Build files changed. Compile again.')
      }
    }
    await verify()
    if (!(await confirm(port, profile))) return false
    await verify()
    const { flashMb } = await this.probeBoard(port, inspect)
    if (flashMb === null || flashMb < profile.minimumFlashMb) {
      const detected = flashMb === null ? 'unknown' : flashMb + ' MB'
      throw Error('Physical flash capacity is ' + detected + '. This build requires at least ' + profile.minimumFlashMb + ' MB. No firmware was written.')
    }
    await verify()
    const regions = []
    for (const [offset, file] of Object.entries(this.regionPaths(outputDir))) {
      try {
        const st = await fs.stat(file)
        regions.push({ offset: Number(offset), name: file.split(/[\\/]/).pop(), size: st.size })
      } catch {}
    }
    const trackUpload = createEsptoolProgressTracker(regions, progress)
    progress({ percent: 0, phase: 'flashing', label: `Uploading ${profile.label} via ${port}` })
    await this.run(
      this.exe,
      ['upload', '-p', port, '--fqbn', profile.fqbn, '--input-dir', outputDir, sketchDir, '--config-file', this.config, '--no-color'],
      chunk => {
        this.log(chunk)
        trackUpload(chunk)
      }
    )
    return true
  }
}

function resolveFirmwareAsset(relPath, { devWorkspace, resourcesDir }) {
  const candidates = []
  if (devWorkspace) candidates.push(join(devWorkspace, relPath))
  if (resourcesDir) {
    candidates.push(join(resourcesDir, 'backend', relPath))
    candidates.push(join(resourcesDir, relPath))
  }
  candidates.push(resolve(__dirname, '..', relPath))
  for (const candidate of candidates) {
    if (fsSync.existsSync(candidate)) return candidate
  }
  return candidates[0]
}

async function loadVerifiedPrebuilt(profile, bundledSketchPath, halHeaderPath, assetOpts) {
  try {
    const manifestPath = resolveFirmwareAsset(join('firmware', 'prebuilt', profile, 'manifest.json'), assetOpts)
    const dir = resolve(manifestPath, '..')
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'))
    if (manifest?.profile !== profile || !manifest.files) return null
    const bundled = (await fs.readFile(bundledSketchPath, 'utf8')).replaceAll('\r\n', '\n')
    if (manifest.sketchSha256 !== hash(bundled)) return null
    if (profile === 'virtual') {
      const hal = await fs.readFile(halHeaderPath, 'utf8')
      if (manifest.halSha256 !== hash(hal)) return null
    }
    const regions = {}
    const offsets = {
      'BMS_Monitor.ino.bootloader.bin': 0x1000,
      'BMS_Monitor.ino.partitions.bin': 0x8000,
      'boot_app0.bin': 0xe000,
      'BMS_Monitor.ino.bin': 0x10000
    }
    for (const [name, offset] of Object.entries(offsets)) {
      const entry = manifest.files[name]
      const file = join(dir, name)
      if (!entry?.sha256) return null
      const buf = await fs.readFile(file)
      if (hash(buf) !== entry.sha256) return null
      regions[offset] = file
    }
    return {
      profile,
      source: bundled,
      sketchHash: manifest.sketchSha256,
      files: readyFiles.map(name => manifest.files[name].sha256),
      outputDir: dir,
      regions
    }
  } catch {
    return null
  }
}

async function bindBoardTools({
  app,
  ipcMain,
  view,
  dialog,
  home,
  uiUrl,
  token,
  folder,
  toolsRoot = '',
  runtimeBaseDir = '',
  smoke,
  isDev = false,
  resourcesDir = '',
  devWorkspace = '',
  request = fetch
}) {
  let state = {
    busy: false,
    stage: 'Ready to prepare',
    progress: null,
    tools: false,
    prebuilt: { virtual: false, production: false },
    compiled: '',
    compiledVirtual: '',
    compiledProfile: 'production',
    probe: null,
    toolchain: null,
    diagnostics: [],
    coreResults: [],
    libResults: [],
    log: '',
    error: '',
    uploaded: '',
    target: 'virtual',
    qemu: { runtime: { available: false }, device: { flashed: false, running: false } }
  }
  let activeAbort = null
  let pushTimer = null
  const pushNow = () => {
    if (pushTimer) {
      clearTimeout(pushTimer)
      pushTimer = null
    }
    try {
      if (view && !view.isDestroyed?.() && view.webContents?.send) {
        view.webContents.send('board:status-changed', { ...state })
      }
    } catch {}
  }
  const emitState = (immediate = false) => {
    if (immediate) return pushNow()
    if (pushTimer) return
    pushTimer = setTimeout(pushNow, 65)
    pushTimer.unref?.()
  }
  const appendLog = s => {
    const clean = String(s).replace(/\r\n/g, '\n').replace(/\r/g, '\n')
    state.log = (state.log + clean).slice(-16000)
    emitState(false)
  }
  const setProgress = next => {
    state.progress = next
    emitState(true)
  }
  const tools = new Tools(toolsRoot || join(folder, 'tools'), { request, log: appendLog })
  const qemu = new QemuManager({
    userDataDir: folder,
    runtimeBaseDir: runtimeBaseDir || folder,
    resourcesDir,
    devWorkspace,
    isDev,
    request,
    log: appendLog
  })

  const refreshQemuState = async () => {
    const [runtime, device] = await Promise.all([qemu.discoverRuntime(), qemu.inspectDevice()])
    state.qemu = { runtime, device }
  }

  const halHeaderPath = resolveFirmwareAsset(join('firmware', 'virtual', 'bms_qemu_hal.h'), {
    devWorkspace,
    resourcesDir
  })
  const bundledSketchPath = resolveFirmwareAsset(join('firmware', 'BMS_Monitor', 'BMS_Monitor.ino'), {
    devWorkspace,
    resourcesDir
  })
  const assetOpts = { devWorkspace, resourcesDir }
  const refreshPrebuilt = async () => {
    const [virt, prod] = await Promise.all([
      loadVerifiedPrebuilt('virtual', bundledSketchPath, halHeaderPath, assetOpts),
      loadVerifiedPrebuilt('production', bundledSketchPath, halHeaderPath, assetOpts)
    ])
    state.prebuilt = { virtual: Boolean(virt), production: Boolean(prod) }
  }

  state.tools = await tools.available()
  await refreshQemuState()
  await refreshPrebuilt()
  if (state.tools) state.stage = 'Compiler ready'
  else if (state.prebuilt.virtual) state.stage = 'Plug-and-play Virtual ESP32 ready'
  tools.healthCheck().then(hc => {
    state.toolchain = hc
    emitState(false)
  }).catch(() => {})

  const requestBackend = async (route, opts = {}) => {
    const res = await fetch(home + route, {
      ...opts,
      headers: {
        'X-Lab-Session': token,
        ...(opts.headers || {})
      },
      redirect: 'error',
      signal: AbortSignal.timeout(5000)
    })
    if (!res.ok) {
      let msg = 'Monitor unavailable. Reopen Studio.'
      try {
        const body = await res.json()
        if (body?.error) msg = body.error
      } catch {}
      throw Error(msg)
    }
    return res.json()
  }

  const get = route => requestBackend(route)
  const postAction = async (cmd, value, id) => {
    let sessionId = id
    if (!sessionId) {
      sessionId = (await get('api/state')).id
    }
    return requestBackend('api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-BMS': 'local' },
      body: JSON.stringify({ cmd, value, id: sessionId })
    })
  }
  const inspect = async () => ({ ports: await get('api/ports'), connected: (await get('api/state')).port })
  const trusted = e =>
    e.sender === view.webContents &&
    e.senderFrame === view.webContents.mainFrame &&
    [home, uiUrl].some(u => new URL(u).origin === new URL(e.senderFrame.url).origin)
  const stage = text => {
    state.stage = text
    appendLog('\n' + text + '\n')
    emitState(true)
  }
  const ask = async (message, detail, accept) => {
    if (!dialog) return false
    return (
      (
        await dialog.showMessageBox(view, {
          type: 'warning',
          title: 'Jeison Studio',
          message,
          detail,
          buttons: ['Cancel', accept],
          cancelId: 0,
          defaultId: 0,
          noLink: true
        })
      ).response === 1
    )
  }

  const workspace = join(folder, 'studio.json')
  const keys = new Set(['bms-assembly-v1', 'bms-check', 'bms-sketch-1', 'bms-hw-auto', 'bms-hw-target', 'bms-qemu-profile'])
  let snapshot = {}
  try {
    const data = JSON.parse(await fs.readFile(workspace, 'utf8'))
    for (const key of keys) if (typeof data[key] === 'string') snapshot[key] = data[key]
  } catch {}
  if (snapshot['bms-hw-target'] === 'usb' || snapshot['bms-hw-target'] === 'virtual') {
    state.target = snapshot['bms-hw-target']
  }

  const persistSnapshot = () => {
    try {
      fsSync.writeFileSync(workspace + '.tmp', JSON.stringify(snapshot))
      fsSync.renameSync(workspace + '.tmp', workspace)
    } catch {
      view.webContents.send('board:storage-failed')
    }
  }

  ipcMain.on('board:load', event => {
    event.returnValue = trusted(event) ? snapshot : {}
  })
  ipcMain.on('board:save', (event, key, value) => {
    if (!trusted(event) || !keys.has(key) || !(value === null || (typeof value === 'string' && value.length <= 140000))) {
      return
    }
    if (value === null) delete snapshot[key]
    else snapshot[key] = value
    if (key === 'bms-hw-target' && (value === 'usb' || value === 'virtual')) {
      state.target = value
    }
    persistSnapshot()
  })

  const ensureCompilerInstalled = async (confirmNeeded, reasonLabel) => {
    state.tools = await tools.available()
    if (state.tools) return true
    if (confirmNeeded) {
      const ok = await ask(
        'Set up ESP32 tools and compile?',
        reasonLabel +
          ' Jeison BMS reuses any compatible local Arduino CLI / indexes first without altering Arduino IDE, and installs only missing ESP32 tools and libraries into its own folder. Only compile code you trust.',
        'Prepare and compile'
      )
      if (!ok) return false
    }
    await tools.install(stage, setProgress, { reuseLocal: true, signal: activeAbort?.signal })
    state.tools = true
    return true
  }

  const ensureQemuInstalled = async () => {
    const rt = await qemu.discoverRuntime()
    if (rt.available) return rt
    const ok = await ask(
      'Install Virtual ESP32 Runtime?',
      'Jeison BMS will download Espressif QEMU 9.2.2 and esptool 5.7.0 from official Espressif GitHub releases, verify SHA-256 checksums, and install them in your shared app data folder.',
      'Install Virtual ESP32'
    )
    if (!ok) return null
    return qemu.installRuntime(stage, setProgress)
  }

  const stopQemuAndDisconnect = async () => {
    try {
      const current = await get('api/state')
      if (current.source === 'qemu' && current.port) {
        await postAction('disconnect', current.port, current.id)
      }
    } catch {}
    await qemu.stop()
  }

  const connectQemuToBackend = async (info, options = {}) => {
    let backend = await get('api/state')
    if (backend.source !== 'qemu') {
      backend = await postAction('source', 'qemu', backend.id)
    }
    const openWires = Array.isArray(options.wires) ? options.wires : []
    const initial = Number.isFinite(options.initial) ? options.initial : 80
    const load = Number.isFinite(options.load) ? options.load : 50
    const drive = typeof options.drive === 'boolean' ? options.drive : info.profile === 'virtual'
    await postAction(
      'connect_qemu',
      {
        port: info.uart0Port,
        bridgePort: info.uart1Port || null,
        profile: info.profile,
        initial,
        load,
        drive,
        wires: openWires
      },
      backend.id
    )
  }

  ipcMain.handle('board:status', async e => {
    if (!trusted(e)) return null
    await refreshQemuState()
    return state
  })

  ipcMain.handle('board:import-ino', async e => {
    if (smoke || !trusted(e) || state.busy || !dialog) return null
    const picked = await dialog.showOpenDialog(view, {
      title: 'Import Source File',
      filters: [
        { name: 'Arduino Sketch', extensions: ['ino'] },
        { name: 'Code & Text Files', extensions: ['ino', 'cpp', 'c', 'h', 'hpp', 'py', 'js', 'ts', 'tsx', 'json', 'md', 'ps1', 'bat', 'html', 'css', 'txt'] }
      ],
      properties: ['openFile']
    })
    if (picked.canceled || !picked.filePaths?.[0]) return null
    const text = await fs.readFile(picked.filePaths[0], 'utf8')
    if (!text || text.length > 140000 || text.includes('\0')) {
      throw Error('Imported file must be valid UTF-8 text under 140,000 characters.')
    }
    return { name: picked.filePaths[0].split(/[\\/]/).pop(), content: text.replaceAll('\r\n', '\n') }
  })

  ipcMain.handle('board:export-ino', async (e, source, suggestedName = 'BMS_Monitor.ino') => {
    if (smoke || !trusted(e) || typeof source !== 'string' || source.length > 140000 || !dialog) return false
    const safeName = String(suggestedName).replace(/[^a-zA-Z0-9._-]/g, '_') || 'BMS_Monitor.ino'
    const saved = await dialog.showSaveDialog(view, {
      title: 'Export Source File',
      defaultPath: safeName.includes('.') ? safeName : safeName + '.ino',
      filters: [
        { name: 'Arduino Sketch', extensions: ['ino'] },
        { name: 'Code & Text Files', extensions: ['ino', 'cpp', 'c', 'h', 'py', 'js', 'ts', 'json', 'md', 'ps1', 'bat', 'html', 'css', 'txt'] }
      ]
    })
    if (saved.canceled || !saved.filePath) return false
    await fs.writeFile(saved.filePath, source, 'utf8')
    return true
  })

  ipcMain.handle('board:run', async (e, action, source = '', port = '', options = {}) => {
    const allowed = [
      'compile',
      'upload',
      'probe',
      'repair',
      'task:cancel',
      'toolchain:health',
      'toolchain:reuse',
      'core:search',
      'core:install',
      'core:upgrade',
      'core:remove',
      'lib:search',
      'lib:install',
      'lib:upgrade',
      'lib:remove',
      'lib:prepare-jekel',
      'lib:import-local',
      'qemu:install',
      'qemu:import-local',
      'qemu:create',
      'qemu:compile',
      'qemu:flash',
      'qemu:start',
      'qemu:stop',
      'qemu:restart',
      'qemu:reset-flash',
      'qemu:restore-bundled',
      'target:set'
    ]
    if (
      smoke ||
      !trusted(e) ||
      !allowed.includes(action) ||
      typeof source !== 'string' ||
      source.length > 140000 ||
      typeof port !== 'string'
    ) {
      return null
    }
    if (action === 'task:cancel') {
      if (state.busy && activeAbort) {
        activeAbort.abort()
        stage('Cancelling active task…')
      }
      return state
    }
    if (action === 'target:set') {
      if (options?.target === 'virtual' || options?.target === 'usb') {
        state.target = options.target
        snapshot['bms-hw-target'] = options.target
        persistSnapshot()
      }
      await refreshQemuState()
      return state
    }
    if (state.busy) return null
    activeAbort = new AbortController()
    tools._activeRunOpts = { signal: activeAbort.signal }
    state = { ...state, busy: true, progress: null, log: '', error: '', uploaded: '', diagnostics: [] }
    emitState(true)
    try {
      state.tools = await tools.available()
      const profile = options?.profile === 'production' ? 'production' : 'virtual'

      if (action === 'toolchain:health') {
        stage('Checking Jeison toolchain & local Arduino installation')
        state.toolchain = await tools.healthCheck()
        stage(state.toolchain.ok ? 'Toolchain healthy' : 'Toolchain needs preparation')
      } else if (action === 'toolchain:reuse') {
        stage('Inspecting local Arduino IDE & importing compatible tools')
        const localInfo = await discoverLocalArduino()
        const reused = await reuseLocalIndexesAndCli(tools, localInfo, stage)
        if (!state.tools && (reused.copiedCli || fsSync.existsSync(tools.exe))) {
          await tools.install(stage, setProgress, { reuseLocal: true, signal: activeAbort.signal })
          state.tools = await tools.available()
        }
        state.toolchain = await tools.healthCheck(localInfo)
        stage(
          reused.copiedCli || reused.copiedIndexes.length || reused.copiedLibs?.length
            ? `Reused local Arduino components (${[
                reused.copiedCli ? 'CLI' : '',
                reused.copiedIndexes.length ? `${reused.copiedIndexes.length} index(es)` : '',
                reused.copiedLibs?.length ? `${reused.copiedLibs.length} library(s)` : ''
              ]
                .filter(Boolean)
                .join(', ')})`
            : 'Local Arduino inspection complete'
        )
      } else if (action === 'core:search') {
        stage('Searching board packages')
        state.coreResults = await tools.searchCores(options?.query || 'esp32')
        stage(`Found ${state.coreResults.length} board platform(s)`)
      } else if (action === 'core:install') {
        const spec = String(options?.core || PINNED_ESP32_CORE).trim()
        if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
        if (!(await ask(`Install board package ${spec}?`, 'Downloads official compiler & SDK files into Jeison BMS toolchain storage.', 'Install core'))) {
          stage('Cancelled')
          return state
        }
        stage(`Installing board package ${spec}`)
        await tools.installCore(spec, setProgress)
        state.tools = await tools.available()
        state.toolchain = await tools.healthCheck()
        stage(`Installed ${spec}`)
      } else if (action === 'core:upgrade') {
        const spec = String(options?.core || 'esp32:esp32').trim()
        if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
        stage(`Upgrading ${spec}`)
        await tools.upgradeCore(spec, setProgress)
        state.toolchain = await tools.healthCheck()
        stage(`Upgraded ${spec}`)
      } else if (action === 'core:remove') {
        const spec = String(options?.core || '').trim()
        if (!isValidCoreSpec(spec)) throw Error('Invalid board package identifier.')
        if (!(await ask(`Remove board package ${spec}?`, 'This uninstalls the selected platform from Jeison BMS tools. Arduino IDE is unaffected.', 'Remove core'))) {
          stage('Cancelled')
          return state
        }
        stage(`Removing ${spec}`)
        await tools.removeCore(spec)
        state.tools = await tools.available()
        state.toolchain = await tools.healthCheck()
        stage(`Removed ${spec}`)
      } else if (action === 'lib:search') {
        stage(`Searching libraries for "${options?.query || ''}"`)
        state.libResults = await tools.searchLibs(options?.query || '')
        stage(`Found ${state.libResults.length} matching library(s)`)
      } else if (action === 'lib:prepare-jekel') {
        if (!fsSync.existsSync(tools.exe)) await tools.install(stage, setProgress, { reuseLocal: true, signal: activeAbort.signal })
        stage('Preparing required Jeison BMS libraries')
        await tools.cli(['lib', 'install', '--no-deps', ...REQUIRED_LIBRARIES], createCliProgressTracker('Installing Jeison libraries', setProgress))
        state.toolchain = await tools.healthCheck()
        stage('Required Jeison BMS libraries ready')
      } else if (action === 'lib:install') {
        const spec = String(options?.lib || '').trim()
        if (!isValidLibSpec(spec)) throw Error('Invalid library identifier.')
        stage(`Installing library ${spec}`)
        await tools.installLib(spec, setProgress)
        state.toolchain = await tools.healthCheck()
        stage(`Installed library ${spec}`)
      } else if (action === 'lib:upgrade') {
        const name = String(options?.lib || '').trim()
        if (!isValidLibSpec(name)) throw Error('Invalid library name.')
        stage(`Upgrading library ${name}`)
        await tools.upgradeLib(name, setProgress)
        state.toolchain = await tools.healthCheck()
        stage(`Upgraded ${name}`)
      } else if (action === 'lib:remove') {
        const name = String(options?.lib || '').trim()
        if (!isValidLibSpec(name)) throw Error('Invalid library name.')
        if (!(await ask(`Remove library ${name}?`, 'Removes the library from Jeison BMS tools only. Your existing Arduino IDE libraries are unaffected.', 'Remove library'))) {
          stage('Cancelled')
          return state
        }
        stage(`Removing library ${name}`)
        await tools.removeLib(name)
        state.toolchain = await tools.healthCheck()
        stage(`Removed ${name}`)
      } else if (action === 'lib:import-local') {
        if (!dialog) throw Error('File picker unavailable.')
        const picked = await dialog.showOpenDialog(view, {
          title: 'Import Arduino Library (.zip)',
          filters: [{ name: 'Library Archive', extensions: ['zip'] }],
          properties: ['openFile']
        })
        if (picked.canceled || !picked.filePaths?.[0]) {
          stage('Cancelled')
          return state
        }
        stage(`Importing library from ${basename(picked.filePaths[0])}`)
        await tools.importLibZip(picked.filePaths[0])
        state.toolchain = await tools.healthCheck()
        stage('Library imported into Jeison BMS')
      } else if (action === 'probe') {
        state.probe = null
        await stopQemuAndDisconnect()
        stage(`Checking connected board on ${port}`)
        const rt = await qemu.discoverRuntime()
        const probed = await tools.probeBoard(port, inspect, rt?.esptoolExe || '')
        state.probe = probed
        stage('Detected ' + probed.chip + ' on ' + probed.port +
          (probed.flashMb === null ? ' · flash capacity unavailable' : ' · ' + probed.flashMb + ' MB physical flash'))
      } else if (action === 'upload') {
        if (!state.tools) throw Error('Prepare the tools and compile for ' + CLASSIC_BOARD.label + ' first.')
        await stopQemuAndDisconnect()
        stage('Check the selected USB board')
        const ok = await tools.upload(
          source,
          port,
          inspect,
          async (p, boardProf) => {
            const yes = await ask(
              'Replace the firmware on ' + p + '?',
              'Target: ' + boardProf.label + '. The preflight checks the chip and requires at least 4 MB of detected flash.\n\n' +
                'This resets the physical board and overwrites its current program. Connect ONLY the bare controller over USB data cable. Keep cells, battery modules, and motors disconnected. Upload only code you trust.',
              'Upload to ' + p
            )
            if (yes) stage('Identifying the chip and uploading')
            return yes
          },
          setProgress
        )
        state.uploaded = ok ? port : ''
        stage(ok ? `Upload verified on ${port} (${CLASSIC_BOARD.label})` : 'Upload cancelled')
      } else if (action === 'compile' || action === 'repair') {
        const provision = !state.tools || action === 'repair'
        const targetProfile = CLASSIC_BOARD
        if (
          !(await ask(
            provision ? 'Set up ESP32 tools and compile?' : `Compile for ${targetProfile.label}?`,
            (provision
              ? 'Jeison BMS checks local Arduino CLI/indexes for safe reuse first, then installs or repairs any missing ESP32 tools and libraries into its own folder. '
              : '') + 'Only compile code you trust. No firmware will be written to any board.',
            provision ? 'Prepare and compile' : 'Compile'
          ))
        ) {
          stage('Cancelled')
          return state
        }
        state.compiled = ''
        if (provision) {
          state.tools = false
          await tools.install(stage, setProgress, { reuseLocal: true, signal: activeAbort.signal })
          state.tools = true
        }
        stage(`Compiling for ${targetProfile.label} (${targetProfile.partitions})`)
        await tools.compile(source)
        state.compiled = source
        state.compiledProfile = 'production'
        state.toolchain = await tools.healthCheck().catch(() => state.toolchain)
        stage(`Build passed for ${targetProfile.label}`)
      } else if (action === 'qemu:install') {
        const rt = await ensureQemuInstalled()
        stage(rt ? 'Virtual ESP32 runtime verified' : 'Cancelled')
      } else if (action === 'qemu:import-local') {
        if (!dialog) throw Error('Folder picker unavailable.')
        const picked = await dialog.showOpenDialog(view, {
          title: 'Select Espressif QEMU Folder',
          properties: ['openDirectory']
        })
        if (picked.canceled || !picked.filePaths?.[0]) {
          stage('Cancelled')
          return state
        }
        stage('Verifying local QEMU and esptool 5.7.0 checksums')
        await qemu.importRuntimeFromDir(picked.filePaths[0], stage)
        stage('Local Virtual ESP32 runtime verified and imported')
      } else if (action === 'qemu:create') {
        await qemu.createOrRepairDevice()
        stage('Virtual 4 MB ESP32 flash ready')
      } else if (action === 'qemu:compile') {
        const prebuilt = !state.tools
          ? await loadVerifiedPrebuilt(profile, bundledSketchPath, halHeaderPath, assetOpts)
          : null
        if (prebuilt && source.replaceAll('\r\n', '\n') === prebuilt.source) {
          tools.builds[profile] = prebuilt
          if (profile === 'virtual') state.compiledVirtual = source
          else state.compiled = source
          state.compiledProfile = profile
          stage('Verified precompiled bundled firmware (instant, no compiler download needed)')
          return state
        }
        const readyTools = await ensureCompilerInstalled(true, 'Compiling a custom sketch requires Arduino CLI.')
        if (!readyTools) {
          stage('Cancelled')
          return state
        }
        if (profile === 'virtual') {
          state.compiledVirtual = ''
          stage('Compiling Virtual Sensor Circuit firmware for ESP32 (QEMU)')
          await tools.compileVirtual(source, halHeaderPath)
          state.compiledVirtual = source
          state.compiledProfile = 'virtual'
        } else {
          state.compiled = ''
          stage('Compiling Production firmware for ESP32 (QEMU bare board)')
          await tools.compile(source)
          state.compiled = source
          state.compiledProfile = 'production'
        }
        stage('Virtual ESP32 build verified')
      } else if (action === 'qemu:flash') {
        const rt = await ensureQemuInstalled()
        if (!rt) {
          stage('Cancelled')
          return state
        }
        const build = await tools.verifyBuild(profile, source)
        await stopQemuAndDisconnect()
        const dev = await qemu.flashFirmware({
          regions: build.regions,
          profile,
          sketchHash: build.sketchHash,
          label: profile === 'virtual' ? 'Virtual sensor circuit' : 'Production firmware (bare)',
          stage,
          progress: setProgress
        })
        if (options?.autoStart !== false && dev.flashed) {
          const info = await qemu.start({ stage })
          await connectQemuToBackend(info, options)
          stage('Virtual ESP32 flashed, verified and running')
        } else {
          stage('Virtual flash written and verified byte-for-byte')
        }
      } else if (action === 'qemu:restore-bundled') {
        const rt = await ensureQemuInstalled()
        if (!rt) {
          stage('Cancelled')
          return state
        }
        await stopQemuAndDisconnect()
        let build = await loadVerifiedPrebuilt(profile, bundledSketchPath, halHeaderPath, assetOpts)
        const bundled = build?.source || (await fs.readFile(bundledSketchPath, 'utf8')).replaceAll('\r\n', '\n')
        if (build) {
          tools.builds[profile] = build
          stage(`Using precompiled bundled BMS_Monitor.ino (${profile}, verified SHA-256)`)
        } else {
          const readyTools = await ensureCompilerInstalled(true, 'Restoring bundled monitor firmware requires compiling with Arduino CLI.')
          if (!readyTools) {
            stage('Cancelled')
            return state
          }
          stage(`Compiling bundled BMS_Monitor.ino (${profile})`)
          build =
            profile === 'virtual'
              ? await tools.compileVirtual(bundled, halHeaderPath)
              : await tools.compile(bundled)
        }
        if (profile === 'virtual') state.compiledVirtual = bundled
        else state.compiled = bundled
        state.compiledProfile = profile
        await qemu.flashFirmware({
          regions: build.regions,
          profile,
          sketchHash: build.sketchHash,
          label: profile === 'virtual' ? 'Bundled virtual sensor circuit' : 'Bundled monitor (bare)',
          stage,
          progress: setProgress
        })
        const info = await qemu.start({ stage })
        await connectQemuToBackend(info, options)
        stage('Bundled firmware restored, verified and running')
      } else if (action === 'qemu:reset-flash') {
        if (
          !(await ask(
            'Reset Virtual ESP32 flash?',
            'This erases the 4 MB virtual SPI flash image to blank (0xFF). You will need to flash firmware before booting again. Physical USB boards are unaffected.',
            'Reset virtual flash'
          ))
        ) {
          stage('Cancelled')
          return state
        }
        await stopQemuAndDisconnect()
        await qemu.resetFlash()
        stage('Virtual 4 MB flash reset to blank')
      } else if (action === 'qemu:start') {
        const rt = await ensureQemuInstalled()
        if (!rt) {
          stage('Cancelled')
          return state
        }
        // Disconnect any physical USB port before starting QEMU
        try {
          const current = await get('api/state')
          if (current.source === 'hardware' && current.port) {
            await postAction('disconnect', current.port, current.id)
          }
        } catch {}
        const info = await qemu.start({ stage })
        try {
          await connectQemuToBackend(info, options)
        } catch (err) {
          await qemu.stop()
          throw err
        }
        stage('Virtual ESP32 running on loopback serial')
      } else if (action === 'qemu:stop') {
        await stopQemuAndDisconnect()
        stage('Virtual ESP32 stopped')
      } else if (action === 'qemu:restart') {
        await stopQemuAndDisconnect()
        const info = await qemu.start({ stage })
        try {
          await connectQemuToBackend(info, options)
        } catch (err) {
          await qemu.stop()
          throw err
        }
        stage('Virtual ESP32 restarted')
      }
    } catch (err) {
      state.error = String(err.message || err).slice(-1400)
      state.diagnostics = parseCompilerDiagnostics(state.log + '\n' + state.error)
      stage(state.error.includes('cancelled') ? 'Cancelled' : 'Needs attention')
    } finally {
      activeAbort = null
      tools._activeRunOpts = null
      state.busy = false
      state.progress = null
      await refreshQemuState().catch(() => {})
      emitState(true)
    }
    return state
  })

  view.on('close', e => {
    if (state.busy) {
      e.preventDefault()
      view.show()
    }
  })

  return {
    isBusy: () => state.busy,
    isQemuRunning: () => Boolean(qemu.runningProc && qemu.runningProc.exitCode === null),
    cleanup: () => qemu.stop()
  }
}

module.exports = {
  CLASSIC_BOARD,
  Tools,
  validPort,
  validateSketchSource,
  transformForVirtualQemu,
  createCliProgressTracker,
  loadVerifiedPrebuilt,
  bindBoardTools
}
