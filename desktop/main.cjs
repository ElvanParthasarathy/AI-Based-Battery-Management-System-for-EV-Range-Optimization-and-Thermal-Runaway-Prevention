const { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, session, shell } = require('electron')
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const { join } = require('node:path')
const { once } = require('node:events')

const smoke = process.argv.includes('--smoke-test')
const release = 'https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention/releases/latest'
const allowedExternal = [
  release,
  'https://elvannavil.vercel.app',
  'https://jaiprakashpartha.vercel.app/',
  'https://www.linkedin.com/in/jaiprakashpartha',
  'https://github.com/elvanparthasarathy',
  'https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention',
  'mailto:elvanpartha@gmail.com'
]
function readDevConfig() {
  try { return JSON.parse(fs.readFileSync(join(__dirname, 'dev-config.json'), 'utf8')) || null } catch { return null }
}
const devConfig = readDevConfig()
const explicitDevUrl = process.env.VITE_DEV_SERVER_URL || ''
const workspaceDir = process.env.BMS_DEV_WORKSPACE || devConfig?.workspace || ''
const isDev = Boolean(explicitDevUrl || workspaceDir)
const resources = app.isPackaged ? process.resourcesPath : join(__dirname, '..')
const backend = workspaceDir && fs.existsSync(join(workspaceDir, 'server.py'))
  ? workspaceDir
  : (app.isPackaged ? join(resources, 'backend') : resources)
const python = app.isPackaged ? join(resources, 'python', 'python.exe') : 'python'
let child, devServer, view, updates, quitting = false, board = { isBusy: () => false, isQemuRunning: () => false, cleanup: async () => {} }
const appName = isDev ? 'Jekel BMS Dev' : 'Jekel BMS'
const legacyAppNames = isDev ? ['EJK BMS Dev', 'ESP32 BMS Lab Dev'] : ['EJK BMS', 'ESP32 BMS Lab']
app.setName(appName)
if (process.platform === 'win32') {
  app.setAppUserModelId(isDev ? 'com.elvannavil.jekelbms.dev' : 'com.elvannavil.jekelbms')
}
const appDataRoot = app.getPath('appData')
const folder = smoke ? join(app.getPath('temp'), 'BMS-smoke-' + process.pid) : join(appDataRoot, appName)
const sharedFolder = smoke ? folder : join(appDataRoot, 'Jekel BMS Shared')
if (!smoke) {
  fs.mkdirSync(folder, { recursive: true })
  fs.mkdirSync(sharedFolder, { recursive: true })
  for (const oldName of ['EJK BMS', 'ESP32 BMS Lab', 'EJK BMS Dev', 'ESP32 BMS Lab Dev']) {
    const oldRoot = join(appDataRoot, oldName)
    if (!fs.existsSync(oldRoot)) continue
    for (const sharedItem of ['qemu-runtime', 'tools']) {
      const srcPath = join(oldRoot, sharedItem)
      const dstPath = join(sharedFolder, sharedItem)
      if (fs.existsSync(srcPath) && !fs.existsSync(dstPath)) {
        try { fs.renameSync(srcPath, dstPath) } catch {
          try { fs.cpSync(srcPath, dstPath, { recursive: true }) } catch {}
        }
      }
    }
  }
  for (const oldName of legacyAppNames) {
    const oldRoot = join(appDataRoot, oldName)
    if (!fs.existsSync(oldRoot)) continue
    for (const item of ['bms.sqlite3', 'desktop-prefs.json', 'studio.json', 'virtual-esp32']) {
      const srcPath = join(oldRoot, item)
      const dstPath = join(folder, item)
      if (fs.existsSync(srcPath) && !fs.existsSync(dstPath)) {
        try { fs.cpSync(srcPath, dstPath, { recursive: true }) } catch {}
      }
    }
  }
}
fs.mkdirSync(folder, { recursive: true })
app.setPath('userData', folder)
const prefsFile = join(folder, 'desktop-prefs.json')

function readPrefs() {
  try { return JSON.parse(fs.readFileSync(prefsFile, 'utf8')) || {} } catch { return {} }
}
function savePrefs(patch) {
  try {
    const next = { ...readPrefs(), ...patch }
    fs.writeFileSync(prefsFile, JSON.stringify(next))
  } catch {}
}
function resolveIsDark(effective) {
  if (effective === 'dark') return true
  if (effective === 'light') return false
  return nativeTheme.shouldUseDarkColors
}
function applyTitleBarTheme(effective) {
  if (!view || view.isDestroyed()) return
  const dark = resolveIsDark(effective)
  try {
    view.setBackgroundColor(dark ? '#000000' : '#F5F5F7')
    view.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: dark ? '#e9edef' : '#111b21',
      height: 40
    })
  } catch {}
}

function fail(reason) {
  if (quitting) return
  quitting = true
  const message = String(reason?.message || reason)
  if (smoke) console.error(message)
  else dialog.showErrorBox(appName, message)
  devServer?.stdin?.end()
  child?.stdin?.end()
  app.exit(1)
}

async function start() {
  const prefs = readPrefs()
  const initialDark = resolveIsDark(prefs.theme)

  view = new BrowserWindow({
    width: 1390,
    height: 940,
    minWidth: 360,
    minHeight: 540,
    center: true,
    autoHideMenuBar: true,
    backgroundColor: initialDark ? '#000000' : '#F5F5F7',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: initialDark ? '#e9edef' : '#111b21',
      height: 40
    },
    show: false,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true
    }
  })
  view.removeMenu()
  view.webContents.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown' || input.alt) return
    const key = String(input.key || '').toLowerCase()
    const mod = input.control || input.meta
    if ((mod && key === 'r') || key === 'f5') {
      event.preventDefault()
      if (input.shift || (key === 'f5' && mod)) view.webContents.reloadIgnoringCache()
      else view.webContents.reload()
    } else if (isDev && ((mod && input.shift && key === 'i') || key === 'f12')) {
      event.preventDefault()
      view.webContents.toggleDevTools()
    }
  })
  view.webContents.setWindowOpenHandler(({ url }) => {
    if (allowedExternal.some(prefix => url === prefix || url.startsWith(prefix + '/'))) shell.openExternal(url)
    return { action: 'deny' }
  })
  view.webContents.on('render-process-gone', (_e, details) => { if (!quitting) fail('Renderer stopped: ' + details.reason) })

  ipcMain.on('bms:theme', (event, effective) => {
    if (!view || event.sender !== view.webContents || (effective !== 'light' && effective !== 'dark')) return
    savePrefs({ theme: effective })
    applyTitleBarTheme(effective)
  })
  nativeTheme.on('updated', () => {
    const saved = readPrefs().theme
    if (!saved) applyTitleBarTheme()
  })

  const splashShownAt = Date.now()
  if (!smoke) {
    view.once('ready-to-show', () => {
      if (view && !view.isDestroyed()) view.show()
    })
    void view.loadFile(join(__dirname, 'splash.html'), {
      query: { theme: initialDark ? 'dark' : 'light' }
    })
  }

  let savedTarget = 'qemu'
  try {
    const snap = JSON.parse(fs.readFileSync(join(folder, 'studio.json'), 'utf8'))
    if (snap && snap['bms-hw-target'] === 'usb') savedTarget = 'hardware'
  } catch {}
  const token = randomBytes(32).toString('hex')
  const args = ['-E', '-s', '-B', '-u', join(backend, 'server.py'), '--port', '0',
    '--desktop-data', app.getPath('userData'), '--default-source', savedTarget]
  if (smoke) args.push('--demo')
  child = spawn(python, args, {
    cwd: backend,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, BMS_SESSION: token }
  })
  let output = '', errors = ''
  child.stderr.on('data', data => { errors = (errors + data).slice(-2000) })
  child.on('exit', () => { if (!quitting) fail(errors || 'The local monitor stopped. Please restart Jekel BMS.') })
  child.stdin.on('error', e => { if (!quitting) fail(e) })
  const home = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(errors || 'The local monitor did not start.')), 20000)
    child.once('error', reject)
    child.stdout.on('data', data => {
      output = (output + data).slice(-512)
      const match = output.match(/BMS Lab is ready at (http:\/\/127\.0\.0\.1:\d+\/)/)
      if (match) { clearTimeout(timer); resolve(match[1]) }
    })
  })
  let uiUrl = home
  if (explicitDevUrl) {
    uiUrl = explicitDevUrl
  } else if (isDev && fs.existsSync(join(backend, 'desktop', 'dev-server.mjs'))) {
    const nodeBin = devConfig?.node || 'node'
    devServer = spawn(nodeBin, [join(backend, 'desktop', 'dev-server.mjs')], {
      cwd: backend,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, BMS_BACKEND_URL: home }
    })
    let devOut = '', devErr = ''
    devServer.stderr.on('data', data => { devErr = (devErr + data).slice(-2000) })
    devServer.on('exit', () => { if (!quitting) fail(devErr || 'The dev UI server stopped. Please restart Jekel BMS Dev.') })
    devServer.stdin.on('error', e => { if (!quitting) fail(e) })
    uiUrl = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(devErr || 'The dev UI server did not start.')), 25000)
      devServer.once('error', reject)
      devServer.stdout.on('data', data => {
        devOut = (devOut + data).slice(-1024)
        const match = devOut.match(/BMS Dev UI ready at (http:\/\/127\.0\.0\.1:\d+\/)/)
        if (match) { clearTimeout(timer); resolve(match[1]) }
      })
    })
  }
  const local = url => url.startsWith(home) || (uiUrl && url.startsWith(uiUrl))
  const splashFile = 'file://'
  const ses = session.defaultSession
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_win, _permission, respond) => respond(false))
  board = await require('./BoardTools.cjs').bindBoardTools({
    app,
    ipcMain,
    view,
    dialog,
    home,
    uiUrl,
    token,
    folder,
    toolsRoot: join(sharedFolder, 'tools'),
    runtimeBaseDir: sharedFolder,
    smoke,
    isDev,
    resourcesDir: resources,
    devWorkspace: workspaceDir || (isDev ? join(__dirname, '..') : ''),
    request: net?.fetch ? net.fetch.bind(net) : fetch
  })
  ses.webRequest.onBeforeSendHeaders((details, done) => {
    if (local(details.url) && new URL(details.url).pathname === '/api/action' && details.method === 'POST') {
      const body = details.uploadData?.[0]?.bytes?.toString()
      try {
        const parsed = body ? JSON.parse(body) : null
        if (board.isBusy() && (!parsed || parsed.cmd === 'connect')) return done({ cancel: true })
        if (board.isQemuRunning() && parsed?.cmd === 'connect') return done({ cancel: true })
      } catch {
        if (board.isBusy()) return done({ cancel: true })
      }
    }
    if (local(details.url)) details.requestHeaders['X-Lab-Session'] = token
    done({ requestHeaders: details.requestHeaders })
  })
  view.webContents.on('will-navigate', (event, url) => {
    if (!local(url) && !url.startsWith(splashFile)) event.preventDefault()
  })

  if (app.isPackaged && !isDev) {
    updates = require('./UpdateManager.cjs').createUpdater({
      app,
      view,
      dialog,
      ipcMain,
      home,
      request: net?.fetch ? net.fetch.bind(net) : fetch,
      canUpdate: () => !board.isBusy()
    })
    if (!smoke) updates.start()
  } else {
    ipcMain.handle('bms:update-status', () => ({ installed: app.getVersion(), status: 'idle' }))
    ipcMain.handle('bms:update-check', () => ({ installed: app.getVersion(), status: 'idle' }))
    ipcMain.handle('bms:update-restart', () => false)
  }

  if (!smoke) {
    const elapsed = Date.now() - splashShownAt
    if (elapsed < 1450) await new Promise(r => setTimeout(r, 1450 - elapsed))
  }

  await view.loadURL(uiUrl)
  if (smoke) {
    const status = await view.webContents.executeJavaScript("fetch('/api/project-check').then(r=>r.json())")
    const page = await view.webContents.executeJavaScript(`(async()=>{
      for(let n=0;n<80;n++){
        if(document.querySelector('.hw-target-switch')&&document.querySelector('.electron-topbar')&&window.bmsDesktop&&(isDev||window.bmsUpdates))return true
        await new Promise(r=>setTimeout(r,100))
      }
      return false
    })()`.replace('isDev', JSON.stringify(isDev)))
    const studio=await view.webContents.executeJavaScript("window.bmsBoard.status().then(s=>!!s && !s.busy)")
    const lab=await view.webContents.executeJavaScript(`(async()=>{
      document.querySelector('[data-tool="5"]').click()
      const wait=async selector=>{for(let n=0;n<80;n++){const el=document.querySelector(selector);if(el)return el;await new Promise(r=>setTimeout(r,80))}throw Error('Missing '+selector)}
      ;(await wait('.rig button.primary')).click()
      if(!(await wait('.checks')).textContent.includes('six checks passed'))return false
      document.querySelector('[data-tool="6"]').click()
      if(!(await wait('.editor textarea')).value.includes('#define BENCH_OUTPUTS 0'))return false
      await wait('.build-log')
      return true
    })()`)
    if (!page || !lab || !studio || !status.passed) throw Error('Desktop startup test failed')
    console.log(isDev ? 'BMS dev desktop check passed' : 'BMS desktop check passed')
    app.quit()
  } else if (!view.isVisible()) {
    view.show()
  }
}

if (!smoke && !app.requestSingleInstanceLock({ mode: isDev ? 'dev' : 'release' })) app.quit()
else {
  app.on('second-instance', () => { if (view) { if (view.isMinimized()) view.restore(); view.show(); view.focus() } })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    if (board.isBusy()){event.preventDefault();return}
    const hasChild = child && child.exitCode === null
    const hasDev = devServer && devServer.exitCode === null
    const hasQemu = board.isQemuRunning()
    if (quitting || (!hasChild && !hasDev && !hasQemu)) return
    event.preventDefault()
    quitting = true
    const waiters = []
    if (hasQemu) waiters.push(board.cleanup())
    if (hasChild) {
      waiters.push(once(child, 'exit'))
      child.stdin.end()
      setTimeout(() => child.kill(), 3000).unref()
    }
    if (hasDev) {
      waiters.push(once(devServer, 'exit'))
      devServer.stdin.end()
      setTimeout(() => devServer.kill(), 3000).unref()
    }
    Promise.allSettled(waiters).then(async () => {
      if (board.isBusy()) return
      try { await updates?.applyOnExit() }
      catch { dialog.showErrorBox(appName, 'Update failed verification or could not start. Your installation is unchanged.') }
      app.quit()
    })
  })
  app.whenReady().then(start).catch(fail)
}
