try { require('node:dns').setDefaultResultOrder('ipv4first') } catch {}
const { app, BrowserWindow, dialog, ipcMain, nativeTheme, net, screen, session, shell } = require('electron')
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const fs = require('node:fs')
const { join } = require('node:path')
const { once } = require('node:events')

const smoke = process.argv.includes('--smoke-test')
const release = 'https://github.com/ElvanParthasarathy/JekelBMS/releases/latest'
const allowedExternal = [
  release,
  'https://jaiprakashpartha.vercel.app/',
  'https://www.linkedin.com/in/jaiprakashpartha',
  'https://github.com/elvanparthasarathy',
  'https://github.com/ElvanParthasarathy/JekelBMS',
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
let child, devServer, view, aboutWin = null, updates, quitting = false
let board = { isBusy: () => false, isQemuRunning: () => false, cleanup: async () => {} }
let terminal = { cleanupAll: () => {} }
const appName = isDev ? 'Jeison BMS Dev' : 'Jeison BMS'
const legacyAppNames = isDev ? ['Jekel BMS Dev', 'EJK BMS Dev', 'ESP32 BMS Lab Dev'] : ['Jekel BMS', 'EJK BMS', 'ESP32 BMS Lab']
app.setName(appName)
if (process.platform === 'win32') {
  app.setAppUserModelId(isDev ? 'com.jai.jeisonbms.dev' : 'com.jai.jeisonbms')
}
const appDataRoot = app.getPath('appData')
const folder = smoke ? join(app.getPath('temp'), 'BMS-smoke-' + process.pid) : join(appDataRoot, appName)
const sharedFolder = smoke ? folder : join(appDataRoot, 'Jeison BMS Shared')
if (!smoke) {
  fs.mkdirSync(folder, { recursive: true })
  fs.mkdirSync(sharedFolder, { recursive: true })
  for (const oldName of ['Jekel BMS', 'Jekel BMS Dev', 'EJK BMS', 'ESP32 BMS Lab', 'EJK BMS Dev', 'ESP32 BMS Lab Dev']) {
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
  const dark = resolveIsDark(effective)
  const bg = dark ? '#000000' : '#F5F5F7'
  const fg = dark ? '#e9edef' : '#111b21'
  for (const win of [view, aboutWin]) {
    if (!win || win.isDestroyed()) continue
    try {
      win.setBackgroundColor(bg)
      win.setTitleBarOverlay({ color: '#00000000', symbolColor: fg, height: 40 })
    } catch {}
  }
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
  const workArea = screen.getPrimaryDisplay().workAreaSize

  view = new BrowserWindow({
    width: Math.min(1360, workArea.width),
    height: Math.min(880, workArea.height),
    // Keep the full sidebar and the two workspace columns visible.
    minWidth: Math.min(1240, workArea.width),
    minHeight: Math.min(700, workArea.height),
    icon: join(__dirname, 'app.ico'),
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
      // Fit unusually small Windows work areas without switching layouts.
      zoomFactor: Math.min(1, workArea.width / 1040, workArea.height / 670),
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
    const allowed = [view?.webContents, aboutWin?.webContents].filter(Boolean)
    if (!allowed.includes(event.sender) || (effective !== 'light' && effective !== 'dark')) return
    savePrefs({ theme: effective })
    applyTitleBarTheme(effective)
    for (const win of [view, aboutWin]) {
      if (win && !win.isDestroyed() && win.webContents !== event.sender) {
        win.webContents.send('bms:theme-changed', effective)
      }
    }
  })
  view.on('closed', () => {
    if (aboutWin && !aboutWin.isDestroyed()) aboutWin.close()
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
  child.on('exit', () => { if (!quitting) fail(errors || 'The local monitor stopped. Please restart Jeison BMS.') })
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
    devServer.on('exit', () => { if (!quitting) fail(devErr || 'The dev UI server stopped. Please restart Jeison BMS Dev.') })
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
  const legacyToolsRoot = join(sharedFolder, 'tools')
  let toolsRoot = smoke ? join(folder, 'tools') : legacyToolsRoot
  if (!smoke && process.platform === 'win32') {
    const shortToolsRoot = join(process.env.PUBLIC || 'C:\\Users\\Public', '.jbms-t')
    try {
      fs.mkdirSync(join(process.env.PUBLIC || 'C:\\Users\\Public'), { recursive: true })
      if (fs.existsSync(legacyToolsRoot) && !fs.existsSync(shortToolsRoot)) {
        fs.renameSync(legacyToolsRoot, shortToolsRoot)
      }
      if (!fs.existsSync(legacyToolsRoot) || fs.existsSync(shortToolsRoot)) {
        toolsRoot = shortToolsRoot
      }
    } catch {}
  }
  board = await require('./BoardTools.cjs').bindBoardTools({
    app,
    ipcMain,
    view,
    dialog,
    home,
    uiUrl,
    token,
    folder,
    toolsRoot,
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
  terminal = require('./TerminalManager.cjs').bindTerminalTools({
    ipcMain,
    getAllowedSender: () => view?.webContents,
    defaultCwd: workspaceDir && fs.existsSync(workspaceDir) ? workspaceDir : folder
  })
  view.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
    if (isMainFrame && !isInPlace) terminal.cleanupAll()
  })
  ipcMain.handle('bms:open-about', event => {
    if (!view || event.sender !== view.webContents) return false
    if (aboutWin && !aboutWin.isDestroyed()) {
      if (aboutWin.isMinimized()) aboutWin.restore()
      aboutWin.show()
      aboutWin.focus()
      return true
    }
    const dark = resolveIsDark(readPrefs().theme)
    const wa = screen.getPrimaryDisplay().workAreaSize
    aboutWin = new BrowserWindow({
      width: Math.min(760, wa.width),
      height: Math.min(620, wa.height),
      icon: join(__dirname, 'app.ico'),
      show: !smoke,
      resizable: false,
      maximizable: false,
      minimizable: false,
      parent: view,
      center: true,
      autoHideMenuBar: true,
      backgroundColor: dark ? '#000000' : '#F5F5F7',
      titleBarStyle: 'hidden',
      titleBarOverlay: {
        color: '#00000000',
        symbolColor: dark ? '#e9edef' : '#111b21',
        height: 40
      },
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
        webSecurity: true
      }
    })
    aboutWin.removeMenu()
    aboutWin.webContents.setWindowOpenHandler(({ url }) => {
      if (allowedExternal.some(prefix => url === prefix || url.startsWith(prefix + '/'))) shell.openExternal(url)
      return { action: 'deny' }
    })
    aboutWin.webContents.on('will-navigate', (e, url) => {
      if (!local(url)) e.preventDefault()
    })
    aboutWin.on('closed', () => {
      aboutWin = null
    })
    const targetUrl = uiUrl + (uiUrl.includes('?') ? '&' : '?') + 'about=1'
    void aboutWin.loadURL(targetUrl)
    return true
  })
  view.webContents.on('will-navigate', (event, url) => {
    if (!local(url) && !url.startsWith(splashFile)) event.preventDefault()
  })

  if (app.isPackaged && !isDev && !smoke) {
    const { createUpdater, createElectronRequest } = require('./UpdateManager.cjs')
    updates = createUpdater({
      app,
      view,
      dialog,
      ipcMain,
      home,
      request: createElectronRequest(net),
      canUpdate: () => !board.isBusy(),
      extraWindows: () => (aboutWin && !aboutWin.isDestroyed() ? [aboutWin] : [])
    })
    updates.start()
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
    const [minWidth, minHeight] = view.getMinimumSize()
    if (minWidth < Math.min(1240, workArea.width) || minHeight < Math.min(700, workArea.height)) {
      throw Error('Desktop window limits were not applied')
    }
    view.setSize(minWidth, minHeight)
    const status = await view.webContents.executeJavaScript("fetch('/api/project-check').then(r=>r.json())")
    const page = await view.webContents.executeJavaScript(`(async()=>{
      for(let n=0;n<80;n++){
        if(document.querySelector('.hw-target-picker')&&document.querySelector('.electron-topbar')&&window.bmsDesktop&&window.bmsTerminal&&(isDev||window.bmsUpdates))return true
        await new Promise(r=>setTimeout(r,100))
      }
      return false
    })()`.replace('isDev', JSON.stringify(isDev)))
    const studio=await view.webContents.executeJavaScript("window.bmsBoard.status().then(s=>!!s && !s.busy)")
    const lab=await view.webContents.executeJavaScript(`(async()=>{
      const wait=async selector=>{for(let n=0;n<80;n++){const el=document.querySelector(selector);if(el)return el;await new Promise(r=>setTimeout(r,80))}throw Error('Missing '+selector)}
      document.querySelector('[data-tool="5"]').click()
      ;(await wait('.rig button.primary')).click()
      if(!(await wait('.checks')).textContent.includes('six checks passed'))return 'checks-failed'
      document.querySelector('[data-tool="6"]').click()
      if(!(await wait('.editor .sr-only-sync')).value.includes('#define BENCH_OUTPUTS 0'))return 'editor-failed'
      await wait('.monaco-editor')
      await wait('.build-log')
      const shellTab=[...document.querySelectorAll('.build-log button')].find(b=>/shell/i.test(b.textContent||''))
      if(!shellTab)return 'no-shell-tab:'+([...document.querySelectorAll('.build-log button')].map(b=>b.textContent).join(','))
      shellTab.click()
      await wait('.xterm')
      const pty=await window.bmsTerminal.create('cmd')
      if(!pty?.id)return 'pty-create-failed:'+JSON.stringify(pty)
      let out='';const off=window.bmsTerminal.onData(p=>{if(p?.id===pty.id)out+=p.data})
      window.bmsTerminal.write(pty.id,'echo SMOKE_PTY_OK\\r\\nexit\\r\\n')
      for(let n=0;n<60&&!out.includes('SMOKE_PTY_OK');n++)await new Promise(r=>setTimeout(r,80))
      off();await window.bmsTerminal.kill(pty.id)
      if(!out.includes('SMOKE_PTY_OK'))return 'pty-no-output:'+out.slice(0,120)
      const ps=await window.bmsTerminal.create('powershell')
      if(!ps?.id)return 'ps-create-failed:'+JSON.stringify(ps)
      let psOut='';const offPs=window.bmsTerminal.onData(p=>{if(p?.id===ps.id)psOut+=p.data})
      window.bmsTerminal.write(ps.id,'Write-Output SMOKE_PS_OK; exit\\r\\n')
      for(let n=0;n<100&&!psOut.includes('SMOKE_PS_OK');n++)await new Promise(r=>setTimeout(r,80))
      offPs();await window.bmsTerminal.kill(ps.id)
      if(!psOut.includes('SMOKE_PS_OK'))return 'ps-no-output:'+psOut.slice(0,120)
      return 'ok'
    })()`).catch(e=>'js-err:'+e.message)
    const aboutOk=await (async()=>{
      await view.webContents.executeJavaScript("(()=>{const el=[...document.querySelectorAll('button,a')].find(x=>/about/i.test(x.textContent||'')||x.getAttribute('aria-label')==='About'||x.getAttribute('title')==='About'); if(!el) throw Error('Missing About nav'); el.click()})()")
      for(let n=0;n<60;n++){
        if(aboutWin&&!aboutWin.isDestroyed()&&aboutWin.webContents.getURL().includes('about=1')){
          try{
            const ok=await aboutWin.webContents.executeJavaScript("Boolean(document.querySelector('.about-win-root')&&!document.querySelector('#app-sidebar'))")
            if(ok){const fixed=!aboutWin.isResizable()&&!aboutWin.isMaximizable()&&!aboutWin.isMinimizable();aboutWin.close();return fixed}
          }catch{}
        }
        await new Promise(r=>setTimeout(r,100))
      }
      return false
    })()
    if (!page || lab !== 'ok' || !aboutOk || !studio || !status.passed) throw Error('Desktop startup test failed: ' + JSON.stringify({ page, lab, aboutOk, studio, statusPassed: status.passed }))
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
    terminal.cleanupAll()
    const hasChild = child && child.exitCode === null
    const hasDev = devServer && devServer.exitCode === null
    const hasQemu = board.isQemuRunning()
    const hasUpdate = Boolean(updates?.hasReady?.())
    if (quitting || (!hasChild && !hasDev && !hasQemu && !hasUpdate)) return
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
      try {
        if (aboutWin && !aboutWin.isDestroyed()) aboutWin.close()
        await updates?.applyOnExit()
      }
      catch { dialog.showErrorBox(appName, 'Update failed verification or could not start. Your installation is unchanged.') }
      app.quit()
    })
  })
  app.whenReady().then(start).catch(fail)
}
