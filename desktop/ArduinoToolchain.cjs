// Read-only local Arduino discovery and Jekel-managed Board/Library CLI wrappers.
const { join, basename } = require('node:path')
const fs = require('node:fs/promises')
const fsSync = require('node:fs')

const PINNED_ESP32_CORE = 'esp32:esp32@2.0.17'
const REQUIRED_LIBRARIES = [
  'OneWire@2.3.8',
  'DallasTemperature@3.9.0',
  'Adafruit BusIO@1.17.2',
  'Adafruit GFX Library@1.12.1',
  'Adafruit SSD1306@2.5.15'
]

function isValidCoreSpec(spec) {
  return typeof spec === 'string' && /^[a-z0-9_-]+:[a-z0-9_-]+(@[a-z0-9._+-]+)?$/i.test(spec.trim())
}

function isValidLibSpec(spec) {
  return (
    typeof spec === 'string' &&
    spec.trim().length >= 1 &&
    spec.trim().length <= 100 &&
    /^[a-z0-9][a-z0-9 ._+@-]*$/i.test(spec.trim())
  )
}

async function existsFile(p) {
  try {
    const st = await fs.stat(p)
    return st.isFile()
  } catch {
    return false
  }
}

async function existsDir(p) {
  try {
    const st = await fs.stat(p)
    return st.isDirectory()
  } catch {
    return false
  }
}

async function listDirs(dir) {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true })
    return entries.filter(e => e.isDirectory()).map(e => e.name)
  } catch {
    return []
  }
}

/**
 * Inspect standard Windows Arduino IDE & user directories without modifying them.
 */
async function discoverLocalArduino(opts = {}) {
  const env = opts.env || process.env
  const localAppData = env.LOCALAPPDATA || ''
  const appData = env.APPDATA || ''
  const userProfile = env.USERPROFILE || ''

  const ideCandidates = [
    localAppData ? join(localAppData, 'Programs', 'Arduino IDE') : '',
    'C:\\Program Files\\Arduino IDE',
    'C:\\Program Files (x86)\\Arduino IDE'
  ].filter(Boolean)

  let ideDir = ''
  let ideCliPath = ''
  for (const dir of ideCandidates) {
    if (await existsFile(join(dir, 'Arduino IDE.exe'))) {
      ideDir = dir
      const cli = join(dir, 'resources', 'app', 'lib', 'backend', 'resources', 'arduino-cli.exe')
      if (await existsFile(cli)) ideCliPath = cli
      break
    }
  }

  const arduino15 = localAppData ? join(localAppData, 'Arduino15') : ''
  const arduino15Exists = arduino15 ? await existsDir(arduino15) : false
  const packageIndexPath = arduino15Exists ? join(arduino15, 'package_index.json') : ''
  const libraryIndexPath = arduino15Exists ? join(arduino15, 'library_index.json') : ''

  const installedPackages = []
  if (arduino15Exists) {
    const pkgRoot = join(arduino15, 'packages')
    for (const vendor of await listDirs(pkgRoot)) {
      for (const arch of await listDirs(join(pkgRoot, vendor, 'hardware'))) {
        const vers = await listDirs(join(pkgRoot, vendor, 'hardware', arch))
        for (const ver of vers) installedPackages.push({ id: `${vendor}:${arch}`, version: ver })
      }
    }
  }

  const esp32ToolsDir = arduino15Exists ? join(arduino15, 'packages', 'esp32', 'tools') : ''
  const hasLocalEsp32 = installedPackages.some(p => p.id === 'esp32:esp32')
  const esp32CoreVersions = installedPackages.filter(p => p.id === 'esp32:esp32').map(p => p.version)

  const builtinToolsDir = arduino15Exists ? join(arduino15, 'packages', 'builtin', 'tools') : ''
  const builtinTools = {}
  for (const toolName of ['serial-discovery', 'serial-monitor', 'mdns-discovery', 'ctags']) {
    const vers = await listDirs(join(builtinToolsDir, toolName))
    if (vers.length) builtinTools[toolName] = vers
  }

  const userLibsCandidates = [
    userProfile ? join(userProfile, 'Documents', 'Arduino', 'libraries') : '',
    arduino15Exists ? join(arduino15, 'libraries') : ''
  ].filter(Boolean)

  const userLibraries = []
  for (const libRoot of userLibsCandidates) {
    for (const libName of await listDirs(libRoot)) {
      if (!userLibraries.some(x => x.name === libName)) {
        userLibraries.push({ name: libName, path: join(libRoot, libName) })
      }
    }
  }

  return {
    checkedAt: new Date().toISOString(),
    arduinoIdeInstalled: Boolean(ideDir),
    arduinoIdeDir: ideDir,
    arduinoCliPath: ideCliPath,
    arduino15Dir: arduino15Exists ? arduino15 : '',
    arduinoConfigDir: userProfile && (await existsDir(join(userProfile, '.arduinoIDE'))) ? join(userProfile, '.arduinoIDE') : '',
    arduinoDataDir: appData && (await existsDir(join(appData, 'arduino-ide'))) ? join(appData, 'arduino-ide') : '',
    hasPackageIndex: Boolean(packageIndexPath && (await existsFile(packageIndexPath))),
    packageIndexPath: (packageIndexPath && (await existsFile(packageIndexPath))) ? packageIndexPath : '',
    hasLibraryIndex: Boolean(libraryIndexPath && (await existsFile(libraryIndexPath))),
    libraryIndexPath: (libraryIndexPath && (await existsFile(libraryIndexPath))) ? libraryIndexPath : '',
    installedPackages,
    hasLocalEsp32,
    esp32CoreVersions,
    hasLocalEsp32Tools: Boolean(esp32ToolsDir && (await existsDir(esp32ToolsDir))),
    builtinTools,
    userLibraries
  }
}

/**
 * Reuse compatible local Arduino CLI and cached indexes into Jekel's independent folder
 * without symlinking or mutating Arduino IDE's installation.
 */
async function reuseLocalIndexesAndCli(tools, localInfo, stage = () => {}) {
  if (!localInfo) return { copiedCli: false, copiedIndexes: [] }
  await fs.mkdir(tools.root, { recursive: true })
  await fs.mkdir(join(tools.root, 'data'), { recursive: true })
  await fs.mkdir(join(tools.root, 'user', 'libraries'), { recursive: true })

  let copiedCli = false
  if (localInfo.arduinoCliPath && !(await existsFile(tools.exe))) {
    try {
      const verOut = await tools.run(localInfo.arduinoCliPath, ['version', '--no-color'], () => {}, 10000)
      if (/Version:\s*1\.\d+\.\d+/i.test(verOut)) {
        stage('Reusing compatible Arduino CLI from local Arduino IDE')
        await fs.copyFile(localInfo.arduinoCliPath, tools.exe)
        copiedCli = true
      }
    } catch {}
  }

  const copiedIndexes = []
  for (const [hasKey, pathKey, destName] of [
    ['hasPackageIndex', 'packageIndexPath', 'package_index.json'],
    ['hasLibraryIndex', 'libraryIndexPath', 'library_index.json']
  ]) {
    if (!localInfo[hasKey] || !localInfo[pathKey]) continue
    const dst = join(tools.root, 'data', destName)
    let shouldCopy = !(await existsFile(dst))
    if (!shouldCopy) {
      try {
        const [srcSt, dstSt] = await Promise.all([fs.stat(localInfo[pathKey]), fs.stat(dst)])
        if (srcSt.mtimeMs > dstSt.mtimeMs + 60000 && srcSt.size > 1000) shouldCopy = true
      } catch {}
    }
    if (shouldCopy) {
      await fs.copyFile(localInfo[pathKey], dst)
      const sigSrc = localInfo[pathKey] + '.sig'
      if (await existsFile(sigSrc)) {
        await fs.copyFile(sigSrc, dst + '.sig').catch(() => {})
      }
      copiedIndexes.push(destName)
    }
  }

  // Copy matching Jekel required libraries from Documents/Arduino/libraries if not already in Jekel user/libraries
  const requiredNames = new Map([
    ['OneWire', 'OneWire'],
    ['DallasTemperature', 'DallasTemperature'],
    ['Adafruit_BusIO', 'Adafruit_BusIO'],
    ['Adafruit BusIO', 'Adafruit_BusIO'],
    ['Adafruit-GFX-Library', 'Adafruit_GFX_Library'],
    ['Adafruit_GFX_Library', 'Adafruit_GFX_Library'],
    ['Adafruit_SSD1306', 'Adafruit_SSD1306']
  ])
  const copiedLibs = []
  for (const lib of localInfo.userLibraries || []) {
    const destFolderName = requiredNames.get(lib.name)
    if (!destFolderName) continue
    const targetDir = join(tools.root, 'user', 'libraries', destFolderName)
    if (!(await existsDir(targetDir))) {
      try {
        await fs.cp(lib.path, targetDir, { recursive: true })
        copiedLibs.push(destFolderName)
      } catch {}
    }
  }

  return { copiedCli, copiedIndexes, copiedLibs }
}

/**
 * Clean up stale temporary extraction folders left in tools.root from previous interrupted installs.
 */
async function cleanupTempCliDirs(root) {
  let removed = 0
  try {
    const entries = await fs.readdir(root, { withFileTypes: true })
    for (const entry of entries) {
      if (entry.isDirectory() && entry.name.startsWith('cli-')) {
        await fs.rm(join(root, entry.name), { recursive: true, force: true }).catch(() => {})
        removed++
      }
    }
  } catch {}
  return removed
}

function parseJsonSafe(raw, fallback) {
  try {
    return JSON.parse(String(raw || '').trim())
  } catch {
    return fallback
  }
}

/**
 * Parse gcc/arduino-cli compiler errors and warnings for editor navigation.
 */
function parseCompilerDiagnostics(logText) {
  const items = []
  const seen = new Set()
  const lines = String(logText || '').split(/\r?\n/)
  const re = /(?:^|[\\/])([^\\/:]+\.(?:ino|cpp|c|h|hpp)):(\d+):(\d+):\s*(fatal error|error|warning|note):\s*(.+)$/i
  for (const raw of lines) {
    const m = re.exec(raw.trim())
    if (!m) continue
    const severity = m[4].toLowerCase()
    if (severity === 'note') continue
    const line = Number(m[2])
    const col = Number(m[3])
    const message = m[5].trim()
    const key = `${m[1]}:${line}:${col}:${message}`
    if (seen.has(key)) continue
    seen.add(key)
    items.push({
      file: m[1],
      line,
      col,
      severity: severity.includes('error') ? 'error' : 'warning',
      message
    })
    if (items.length >= 40) break
  }
  return items
}

module.exports = {
  PINNED_ESP32_CORE,
  REQUIRED_LIBRARIES,
  isValidCoreSpec,
  isValidLibSpec,
  discoverLocalArduino,
  reuseLocalIndexesAndCli,
  cleanupTempCliDirs,
  parseJsonSafe,
  parseCompilerDiagnostics,
  basename
}
