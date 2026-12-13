// Desktop-only. No serial or process-launch endpoint is exposed over HTTP.
const { join, resolve } = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')
const { createHash } = require('node:crypto')
const { spawn } = require('node:child_process')
const { QemuManager, createEsptoolProgressTracker } = require('./QemuManager.cjs')

const target = 'esp32:esp32:esp32'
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

function processRun(exe, args, log, timeout = 1200000) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(exe, args, { shell: false, windowsHide: true, timeout, stdio: ['ignore', 'pipe', 'pipe'] })
    let tail = ''
    for (const stream of [child.stdout, child.stderr]) {
      stream.on('data', chunk => {
        const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n')
        tail = (tail + text).slice(-12000)
        log(text)
      })
    }
    child.once('error', reject)
    child.once('close', code =>
      code === 0
        ? resolveRun(tail)
        : reject(new Error(tail.trim().slice(-1000) || 'Tool stopped. Check installation and retry.'))
    )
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
    throw Error('Sketch must define both setup() and loop() functions for classic ESP32.')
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

  cli(args, onChunk) {
    this.syncConfig()
    return this.run(
      this.exe,
      [...args, '--config-file', this.config, '--no-color'],
      onChunk ? chunk => { this.log(chunk); onChunk(chunk) } : this.log
    )
  }

  async install(stage, progress = () => {}) {
    await fs.mkdir(this.root, { recursive: true })
    const dir = await fs.mkdtemp(join(this.root, 'cli-'))
    stage('Downloading Arduino CLI')
    const res = await this.request(cliURL, { signal: AbortSignal.timeout(180000) })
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
    await fs.writeFile(
      this.config,
      JSON.stringify({
        board_manager: { additional_urls: [index] },
        network: { connection_timeout: '180s' },
        directories: { data: join(this.root, 'data'), downloads: join(this.root, 'downloads'), user: join(this.root, 'user') },
        build_cache: { path: join(this.root, 'cache') }
      })
    )
    stage('Checking board and library indexes')
    await this.cli(['core', 'update-index'], createCliProgressTracker('Updating board index', progress))
    stage('Installing the classic ESP32 compiler')
    await this.cli(['core', 'install', core], createCliProgressTracker('Installing classic ESP32 compiler', progress))
    stage('Installing the sensor and OLED libraries')
    await this.cli(['lib', 'install', '--no-deps', ...libs], createCliProgressTracker('Installing ESP32 libraries', progress))
    await fs.access(this.probe)
    await fs.writeFile(this.done, JSON.stringify({ recipe, cli: hash(await fs.readFile(this.exe)) }))
  }

  async fingerprints(outputDir = this.output) {
    return Promise.all(readyFiles.map(async f => hash(await fs.readFile(join(outputDir, f)))))
  }

  regionPaths(outputDir = this.output) {
    return {
      0x1000: join(outputDir, 'BMS_Monitor.ino.bootloader.bin'),
      0x8000: join(outputDir, 'BMS_Monitor.ino.partitions.bin'),
      0xe000: this.bootApp0,
      0x10000: join(outputDir, 'BMS_Monitor.ino.bin')
    }
  }

  async compile(source) {
    this.build = null
    this.builds.production = null
    if (!source || source.length > 140000 || source.includes('\0')) {
      throw Error('Choose a single non-empty sketch under 140,000 characters.')
    }
    await fs.mkdir(this.sketch, { recursive: true })
    await fs.mkdir(this.output, { recursive: true })
    await fs.writeFile(join(this.sketch, 'BMS_Monitor.ino'), source)
    await this.cli(['compile', '--fqbn', target, '--output-dir', this.output, '--jobs', '2', this.sketch])
    const files = await this.fingerprints(this.output)
    this.build = { source, files }
    this.builds.production = {
      profile: 'production',
      source,
      sketchHash: hash(source),
      files,
      outputDir: this.output,
      regions: this.regionPaths(this.output)
    }
    return this.builds.production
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
      '2',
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
    const build = profile === 'virtual' ? this.builds.virtual : this.builds.production || this.build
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

  async upload(source, port, inspect, confirm, progress = () => {}) {
    if (!this.build || this.build.source !== source) throw Error('The sketch changed. Compile this version first.')
    if (!/^#define\s+BENCH_OUTPUTS\s+0\s*$/m.test(source)) throw Error('Restore the monitor-only sketch before uploading.')
    const verify = async () => {
      const { ports, connected } = await inspect()
      if (connected) throw Error('Disconnect the serial monitor before flashing.')
      if (!validPort(port, ports)) throw Error('Select a connected USB serial port first.')
      if ((await this.fingerprints()).some((h, i) => h !== this.build.files[i])) {
        throw Error('Build files changed. Compile again.')
      }
    }
    await verify()
    if (!(await confirm(port))) return false
    await verify()
    const result = await this.run(this.probe, ['--chip', 'auto', '--port', port, 'chip_id'], this.log, 30000)
    if (!/Chip is ESP32(?:-D|-U|-P|-S0|\s|\(|$)/mi.test(result)) {
      throw Error('Expected a classic ESP32. No firmware was written.')
    }
    await verify()
    const regions = []
    for (const [offset, file] of Object.entries(this.regionPaths(this.output))) {
      try {
        const st = await fs.stat(file)
        regions.push({ offset: Number(offset), name: file.split(/[\\/]/).pop(), size: st.size })
      } catch {}
    }
    const trackUpload = createEsptoolProgressTracker(regions, progress)
    progress({ percent: 0, phase: 'flashing', label: 'Uploading via USB serial (' + port + ')' })
    await this.run(
      this.exe,
      ['upload', '-p', port, '--fqbn', target, '--input-dir', this.output, this.sketch, '--config-file', this.config, '--no-color'],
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
    log: '',
    error: '',
    uploaded: '',
    target: 'virtual',
    qemu: { runtime: { available: false }, device: { flashed: false, running: false } }
  }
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
          title: 'Jekel Studio',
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
          ' The initial setup downloads Arduino CLI, the classic ESP32 core, and sensor/display libraries into your private app folder. Allow several GB of disk space. Only compile code you trust.',
        'Prepare and compile'
      )
      if (!ok) return false
    }
    await tools.install(stage, setProgress)
    state.tools = true
    return true
  }

  const ensureQemuInstalled = async () => {
    const rt = await qemu.discoverRuntime()
    if (rt.available) return rt
    const ok = await ask(
      'Install Virtual ESP32 Runtime?',
      'Jekel BMS will download Espressif QEMU 9.2.2 and esptool 5.7.0 from official Espressif GitHub releases, verify SHA-256 checksums, and install them in your shared app data folder.',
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
      'repair',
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
    state = { ...state, busy: true, progress: null, log: '', error: '', uploaded: '' }
    emitState(true)
    try {
      state.tools = await tools.available()
      const profile = options?.profile === 'production' ? 'production' : 'virtual'

      if (action === 'upload') {
        if (!state.tools) throw Error('Prepare the tools and compile first.')
        await stopQemuAndDisconnect()
        stage('Check the selected USB board')
        const ok = await tools.upload(
          source,
          port,
          inspect,
          async p => {
            const yes = await ask(
              'Replace the firmware on ' + p + '?',
              'This resets the physical board and overwrites its current program. Use only your bare classic ESP32, USB only. Disconnect the cell, motor driver and all modules. Keep the cable connected until verification finishes. Upload only code you trust.',
              'Upload to ' + p
            )
            if (yes) stage('Identifying the chip and uploading')
            return yes
          },
          setProgress
        )
        state.uploaded = ok ? port : ''
        stage(ok ? 'Upload verified on ' + port : 'Upload cancelled')
      } else if (action === 'compile' || action === 'repair') {
        const provision = !state.tools || action === 'repair'
        if (
          !(await ask(
            provision ? 'Set up ESP32 tools and compile?' : 'Compile this sketch?',
            (provision
              ? 'The initial setup downloads Arduino CLI, the ESP32 core and libraries into your private app folder. Allow several GB of disk space. '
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
          await tools.install(stage)
          state.tools = true
        }
        stage('Compiling production sketch for ESP32 Dev Module')
        await tools.compile(source)
        state.compiled = source
        state.compiledProfile = 'production'
        stage('Build passed')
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
      stage('Needs attention')
    } finally {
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
  Tools,
  validPort,
  validateSketchSource,
  transformForVirtualQemu,
  createCliProgressTracker,
  loadVerifiedPrebuilt,
  bindBoardTools
}
