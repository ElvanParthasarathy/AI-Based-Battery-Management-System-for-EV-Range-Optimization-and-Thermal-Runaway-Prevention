const { app, BrowserWindow, dialog, ipcMain, nativeTheme, session, shell } = require('electron')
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
const resources = app.isPackaged ? process.resourcesPath : join(__dirname, '..')
const backend = app.isPackaged ? join(resources, 'backend') : resources
const python = app.isPackaged ? join(resources, 'python', 'python.exe') : 'python'
let child, view, updates, quitting = false
app.setName('ESP32 BMS Lab')
const folder = smoke ? join(app.getPath('temp'), 'BMS-smoke-' + process.pid) : join(app.getPath('appData'), app.getName())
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
    view.setBackgroundColor(dark ? '#0A0A0A' : '#FAFAFA')
    view.setTitleBarOverlay({
      color: '#00000000',
      symbolColor: dark ? '#e9edef' : '#111b21',
      height: 48
    })
  } catch {}
}

function fail(reason) {
  if (quitting) return
  quitting = true
  const message = String(reason?.message || reason)
  if (smoke) console.error(message)
  else dialog.showErrorBox('BMS Lab', message)
  child?.stdin?.end()
  app.exit(1)
}

async function start() {
  const prefs = readPrefs()
  const initialDark = resolveIsDark(prefs.theme)
  const initialLang = prefs.language === 'ta' ? 'ta' : 'en'

  view = new BrowserWindow({
    width: 1390,
    height: 940,
    minWidth: 360,
    minHeight: 540,
    center: true,
    autoHideMenuBar: true,
    backgroundColor: initialDark ? '#0A0A0A' : '#FAFAFA',
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#00000000',
      symbolColor: initialDark ? '#e9edef' : '#111b21',
      height: 48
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
  ipcMain.on('bms:language', (event, language) => {
    if (!view || event.sender !== view.webContents || (language !== 'en' && language !== 'ta')) return
    savePrefs({ language })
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
      query: { theme: initialDark ? 'dark' : 'light', lang: initialLang }
    })
  }

  const token = randomBytes(32).toString('hex')
  const args = ['-E', '-s', '-B', '-u', join(backend, 'server.py'), '--port', '0',
    '--desktop-data', app.getPath('userData')]
  if (smoke) args.push('--demo')
  child = spawn(python, args, {
    cwd: backend,
    windowsHide: true,
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, BMS_SESSION: token }
  })
  let output = '', errors = ''
  child.stderr.on('data', data => { errors = (errors + data).slice(-2000) })
  child.on('exit', () => { if (!quitting) fail(errors || 'The local monitor stopped. Please restart BMS Lab.') })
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
  const local = url => url.startsWith(home)
  const splashFile = 'file://'
  const ses = session.defaultSession
  ses.setPermissionCheckHandler(() => false)
  ses.setPermissionRequestHandler((_win, _permission, respond) => respond(false))
  ses.webRequest.onBeforeSendHeaders((details, done) => {
    if (local(details.url)) details.requestHeaders['X-Lab-Session'] = token
    done({ requestHeaders: details.requestHeaders })
  })
  view.webContents.on('will-navigate', (event, url) => {
    if (!local(url) && !url.startsWith(splashFile)) event.preventDefault()
  })

  if (app.isPackaged) {
    updates = require('./UpdateManager.cjs').createUpdater({ app, view, dialog, ipcMain, home })
    if (!smoke) updates.start()
  }

  if (!smoke) {
    const elapsed = Date.now() - splashShownAt
    if (elapsed < 750) await new Promise(r => setTimeout(r, 750 - elapsed))
  }

  await view.loadURL(home)
  if (smoke) {
    const status = await view.webContents.executeJavaScript("fetch('/api/project-check').then(r=>r.json())")
    const page = await view.webContents.executeJavaScript(`(async()=>{
      for(let n=0;n<80;n++){
        if(document.querySelector('.source-switch')&&document.querySelector('#arm')&&document.querySelector('.electron-topbar')&&window.bmsUpdates&&window.bmsDesktop)return true
        await new Promise(r=>setTimeout(r,100))
      }
      return false
    })()`)
    if (!page || !status.passed) throw Error('Desktop startup test failed')
    console.log('BMS desktop check passed')
    app.quit()
  } else if (!view.isVisible()) {
    view.show()
  }
}

if (!smoke && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => { if (view) { if (view.isMinimized()) view.restore(); view.show(); view.focus() } })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', event => {
    if (quitting || !child || child.exitCode !== null) return
    event.preventDefault()
    quitting = true
    once(child, 'exit').then(async () => {
      try { await updates?.applyOnExit() }
      catch { dialog.showErrorBox('BMS Lab', 'Update failed verification or could not start. Your installation is unchanged.') }
      app.quit()
    })
    child.stdin.end()
    setTimeout(() => child.kill(), 3000).unref()
  })
  app.whenReady().then(start).catch(fail)
}
