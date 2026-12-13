const { app, BrowserWindow, dialog, session, shell } = require('electron')
const { spawn } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { join } = require('node:path')
const { once } = require('node:events')

const smoke = process.argv.includes('--smoke-test')
const release = 'https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention/releases/latest'
const resources = app.isPackaged ? process.resourcesPath : join(__dirname, '..')
const backend = app.isPackaged ? join(resources, 'backend') : resources
const python = app.isPackaged ? join(resources, 'python', 'python.exe') : 'python'
let child, view, updates, quitting = false
app.setName('ESP32 BMS Lab')
const folder = smoke ? join(app.getPath('temp'), 'BMS-smoke-' + process.pid) : join(app.getPath('appData'),app.getName())
require('node:fs').mkdirSync(folder,{recursive:true})
app.setPath('userData',folder)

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
  const token = randomBytes(32).toString('hex')
  const args = ['-E', '-s', '-B', '-u', join(backend,'server.py'), '--port', '0',
    '--desktop-data', app.getPath('userData')]
  if (smoke) args.push('--demo')
  child = spawn(python,args,{cwd:backend,windowsHide:true,stdio:['pipe','pipe','pipe'],
    env:{...process.env,BMS_SESSION:token}})
  let output = '', errors = ''
  child.stderr.on('data', data => { errors = (errors + data).slice(-2000) })
  child.on('exit',()=>{ if (!quitting) fail(errors || 'The local monitor stopped. Please restart BMS Lab.') })
  child.stdin.on('error', e=>{ if (!quitting) fail(e) })
  const home = await new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error(errors || 'The local monitor did not start.')),20000)
    child.once('error',reject)
    child.stdout.on('data', data=>{
      output=(output+data).slice(-512)
      const match=output.match(/BMS Lab is ready at (http:\/\/127\.0\.0\.1:\d+\/)/)
      if (match) { clearTimeout(timer); resolve(match[1]) }
    })
  })
  const local = url => url.startsWith(home)
  const ses = session.defaultSession
  ses.setPermissionCheckHandler(()=>false)
  ses.setPermissionRequestHandler((_win,_permission,respond)=>respond(false))
  ses.webRequest.onBeforeSendHeaders((details,done)=>{
    if (local(details.url)) details.requestHeaders['X-Lab-Session']=token
    done({requestHeaders:details.requestHeaders})
  })
  view = new BrowserWindow({width:1390,height:940,minWidth:360,minHeight:540,
    autoHideMenuBar:true,backgroundColor:'#121212',show:false,
    webPreferences:{preload:join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false,webSecurity:true}})
  view.removeMenu()
  view.webContents.setWindowOpenHandler(({url})=>{
    if(url===release) shell.openExternal(url)
    return {action:'deny'}
  })
  view.webContents.on('will-navigate',(event,url)=>{ if (!local(url)) event.preventDefault() })
  view.webContents.on('render-process-gone',(_e,details)=>{ if(!quitting)fail('Renderer stopped: '+details.reason) })
  if(app.isPackaged) {
    updates=require('./UpdateManager.cjs').createUpdater({app,view,dialog,ipcMain:require('electron').ipcMain,home})
    if(!smoke)updates.start()
  }
  await view.loadURL(home)
  if (smoke) {
    const status=await view.webContents.executeJavaScript("fetch('/api/project-check').then(r=>r.json())")
    const page=await view.webContents.executeJavaScript(`(async()=>{
      for(let n=0;n<80;n++){
        if(document.querySelector('.source-switch')&&document.querySelector('#arm')&&window.bmsUpdates)return true
        await new Promise(r=>setTimeout(r,100))
      }
      return false
    })()`)
    if (!page || !status.passed) throw Error('Desktop startup test failed')
    console.log('BMS desktop check passed')
    app.quit()
  } else view.show()
}

if (!smoke && !app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance',()=>{if(view){view.restore();view.show();view.focus()}})
  app.on('window-all-closed',()=>app.quit())
  app.on('before-quit',event=>{
    if(quitting || !child || child.exitCode!==null)return
    event.preventDefault()
    quitting=true
    once(child,'exit').then(async()=>{
      try {await updates?.applyOnExit()}
      catch {dialog.showErrorBox('BMS Lab','Update failed verification or could not start. Your installation is unchanged.')}
      app.quit()
    })
    child.stdin.end()
    setTimeout(()=>child.kill(),3000).unref()
  })
  app.whenReady().then(start).catch(fail)
}
