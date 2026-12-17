// The GitHub Releases path used by Nammil for Inno Setup packages.
// Keep release URLs, installer verification and process launch in the main process.
const {createHash} = require('node:crypto')
const {createReadStream} = require('node:fs')
const fs = require('node:fs/promises')
const {join, dirname} = require('node:path')
const {spawn} = require('node:child_process')
const {once} = require('node:events')
const repo = 'ElvanParthasarathy/JekelBMS'
const setup = 'BMS-Lab-Setup-x64.exe'
const latest = 'https://api.github.com/repos/' + repo + '/releases/latest'
const prefix = 'https://github.com/' + repo + '/releases/download/'
const semver = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/

function newer(remote,current) {
  if (!semver.test(remote) || !semver.test(current)) return false
  const next=remote.split('.').map(Number), here=current.split('.').map(Number)
  for(let k=0;k<3;k++) if(next[k]!==here[k])return next[k]>here[k]
  return false
}
function candidate(release,current) {
  if (!release || release.draft || release.prerelease || typeof release.tag_name!=='string' || !release.tag_name.startsWith('v')) return null
  const version=release.tag_name.slice(1)
  if(!newer(version,current)) return null
  const asset=release.assets?.find(a=>a.name===setup)
  const url=prefix+release.tag_name+'/'+setup
  if (!asset || asset.browser_download_url!==url || asset.state!=='uploaded' ||
      !Number.isSafeInteger(asset.size) || asset.size<=0 || asset.size>512*1024*1024 ||
      !/^sha256:[a-f0-9]{64}$/.test(asset.digest)) throw Error('Unverified installer')
  return {version,url,bytes:asset.size,sha:asset.digest.slice(7)}
}
async function verify(file,info) {
  const stat=await fs.lstat(file)
  if(!stat.isFile() || stat.size!==info.bytes) throw Error('Invalid installer length')
  const sha=createHash('sha256')
  for await (const block of createReadStream(file)) sha.update(block)
  if(sha.digest('hex')!==info.sha) throw Error('Installer checksum mismatch')
}
const ALLOWED_DOWNLOAD_HOSTS = new Set([
  'github.com',
  'release-assets.githubusercontent.com',
  'objects.githubusercontent.com',
  'github-releases.githubusercontent.com'
])

function assertSafeRedirect(dest) {
  if (
    dest.protocol !== 'https:' ||
    dest.port ||
    dest.username ||
    dest.password ||
    !ALLOWED_DOWNLOAD_HOSTS.has(dest.hostname)
  ) {
    throw Error('Invalid release redirect')
  }
}

async function fetchRetry(fn, attempts = 3) {
  let lastErr
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn()
    } catch (e) {
      lastErr = e
      if (i + 1 < attempts) await new Promise(r => setTimeout(r, 800 * (i + 1)))
    }
  }
  throw lastErr
}

async function download(info,dir,progress,request=fetch){
  const stallMs=90*1000
  const ac=new AbortController()
  let timer=null
  const bump=()=>{
    if(timer)clearTimeout(timer)
    timer=setTimeout(()=>ac.abort(new Error('Download stalled')),stallMs)
  }
  const get=url=>fetchRetry(()=>request(url,{redirect:'manual',signal:ac.signal,headers:{'User-Agent':'ESP32-BMS-Lab'}}), 2)
  bump()
  try {
    let url=info.url
    let response=await get(url)
    for(let hop=0;hop<5 && [301,302,303,307,308].includes(response.status);hop++){
      const loc=response.headers.get('location')
      if(!loc)throw Error('Invalid release redirect')
      const dest=new URL(loc,url)
      assertSafeRedirect(dest)
      await response.body?.cancel?.().catch(()=>{})
      bump()
      url=dest.href
      response=await get(url)
    }
    if(!response.ok || !response.body)throw Error('Download failed ('+response.status+')')
    await fs.mkdir(dir,{recursive:true})
    const folder=await fs.mkdtemp(join(dir,'update-'))
    const file=join(folder,setup)
    try {
      const handle=await fs.open(file,'wx')
      let lastPct=-1
      try {
        let size=0
        for await(const block of response.body){
          bump()
          size+=block.length
          if(size>info.bytes)throw Error('Oversized installer')
          await handle.writeFile(block)
          const pct=Math.min(99,Math.floor(100*size/info.bytes))
          if(pct!==lastPct){lastPct=pct;progress(pct)}
        }
      } finally {await handle.close()}
      await verify(file,info)
      progress(100)
      return file
    } catch(e) {
      await fs.rm(folder,{recursive:true,force:true}).catch(()=>{})
      throw e
    }
  } finally {
    if(timer)clearTimeout(timer)
  }
}

function createUpdater({app,view,dialog,ipcMain,home,request=fetch,clock=Date.now,canUpdate=()=>true,extraWindows=()=>[]}){
  const installed=app.getVersion()
  let state={installed,status:'idle'},lastCheck=null,busy=false,ready=null,dismissed='',restart=false
  const update=(status,fields={})=>{
    state={installed,status,...fields}
    const targets=[view,...(typeof extraWindows==='function'?extraWindows():[])].filter(w=>w&&!w.isDestroyed())
    for(const w of targets) w.webContents?.send?.('bms:update-status-changed',state)
  }
  const ask=async (message,detail,buttons)=>(await dialog.showMessageBox(view,{
    title:'Jeison BMS',type:'info',message,detail,buttons,noLink:true,defaultId:0,cancelId:1
  })).response===0
  function restartAndInstall(){
    if(!ready || !canUpdate())return false
    restart=true
    app.quit()
    return true
  }
  async function promptRestart(){
    if(!canUpdate())return
    if(await ask('Jeison BMS '+ready.info.version+' is ready.',
        'Restart now or install when you close the app. Restarting ends USB monitoring. Your runs will be saved.',
        ['Restart & Install','Later'])){
      restartAndInstall()
    }
  }
  async function check(manual=false){
    if(busy || view.isDestroyed() || !canUpdate())return state
    if(!manual && (ready || (lastCheck!==null && clock()-lastCheck<15*60*1000)))return state
    busy=true
    lastCheck=clock()
    try {
      if(ready){await promptRestart();return state}
      update('checking')
      const res=await fetchRetry(()=>request(latest,{redirect:'error',headers:{'User-Agent':'ESP32-BMS-Lab',
        Accept:'application/vnd.github+json'},signal:AbortSignal.timeout(25000)}), 2)
      if(res.status!==404 && !res.ok)throw Error('Release service unavailable ('+res.status+')')
      const info=res.status===404?null:candidate(await res.json(),installed)
      if(!info){update('current');return state}
      const version=info.version
      update('available',{version})
      if(!manual && dismissed===version)return state
      if(!await ask('Jeison BMS '+version+' is available.',
          'Download the Windows update from GitHub now? It will install on restart or when you close Jeison BMS.',
          ['Update Now','Later'])){
        dismissed=version
        return state
      }
      update('downloading',{version,percent:0})
      const file=await download(info,join(app.getPath('userData'),'updates'),percent=>{
        update('downloading',{version,percent})
        if(!view.isDestroyed())view.setProgressBar(percent/100)
      },request)
      if(!view.isDestroyed())view.setProgressBar(-1)
      ready={info,file}
      update('ready',{version,percent:100})
      await promptRestart()
    } catch (err) {
      const wasDownloading=state.status==='downloading'
      const reason=err?.message?String(err.message):'Unknown error'
      update('error',{error:reason})
      if(!view.isDestroyed()){
        view.setProgressBar(-1)
        if(manual || wasDownloading)await dialog.showMessageBox(view,{
          type:'warning',
          message:'Update unavailable',
          detail:'Jeison BMS could not download or verify the update from GitHub ('+reason+'). Your current version is unchanged. Check your network/VPN or try again from About.'
        })
      }
    } finally {busy=false}
    return state
  }
  function start(){
    const startup=clock()
    const automatic=()=>{if(clock()-startup>=8000)void check()}
    setTimeout(()=>void check(),8000).unref()
    view.on('focus',automatic)
    function trusted(event){
      const allowed=[view,...(typeof extraWindows==='function'?extraWindows():[])].filter(w=>w&&!w.isDestroyed())
      return allowed.some(w=>event.sender===w.webContents && event.senderFrame===w.webContents.mainFrame &&
        event.senderFrame.url.startsWith(home))
    }
    ipcMain.handle('bms:update-status',event=>trusted(event)?state:null)
    ipcMain.handle('bms:update-check',event=>trusted(event)?check(true):null)
    ipcMain.on('bms:restart-and-install',event=>{if(trusted(event))restartAndInstall()})
  }
  async function applyOnExit(launch=spawn){
    if(!ready || !canUpdate())return
    const {file,info}=ready
    ready=null
    await verify(file,info)
    const args=['/SILENT','/SUPPRESSMSGBOXES','/CLOSEAPPLICATIONS','/NORESTART','/SP-','/NOCANCEL']
    if(app.isPackaged && typeof app.getPath==='function'){
      try{
        const exePath=app.getPath('exe')
        if(exePath)args.push('/DIR='+dirname(exePath))
      }catch{}
    }
    if(restart)args.push('/BMSRESTART=1')
    const installer=launch(file,args,{detached:true,stdio:'ignore',windowsHide:true})
    await once(installer,'spawn')
    installer.unref()
  }
  return {start,check,applyOnExit,hasReady:()=>Boolean(ready)}
}
const { Readable } = require('node:stream')

function createElectronRequest(netModule, { fallbackFetch = fetch, attemptTimeoutMs = 12000 } = {}) {
  const netReq = (url, opts = {}, connectSignal = opts.signal) => {
    const bodySignal = opts.signal
    if (!netModule?.request) return fallbackFetch(url, opts)
    return new Promise((resolve, reject) => {
      const req = netModule.request({ url, method: 'GET', redirect: opts.redirect || 'follow' })
      for (const [k, v] of Object.entries(opts.headers || {})) req.setHeader(k, String(v))
      let settled = false
      let activeStream = null
      const cleanupSignals = () => {
        connectSignal?.removeEventListener('abort', onConnectAbort)
        bodySignal?.removeEventListener('abort', onBodyAbort)
      }
      const onConnectAbort = () => {
        if (!settled) {
          settled = true
          cleanupSignals()
          try { req.abort() } catch {}
          reject(connectSignal?.reason || new Error('Aborted'))
        }
      }
      const onBodyAbort = () => {
        try { req.abort() } catch {}
        if (activeStream) activeStream.destroy(bodySignal?.reason || new Error('Aborted'))
      }
      if (connectSignal?.aborted) return onConnectAbort()
      connectSignal?.addEventListener('abort', onConnectAbort, { once: true })
      req.on('redirect', (statusCode, _method, redirectUrl) => {
        if (settled) return
        if (opts.redirect === 'error') {
          settled = true
          try { req.abort() } catch {}
          cleanupSignals()
          reject(new Error('Unexpected redirect'))
          return
        }
        if (opts.redirect === 'manual') {
          settled = true
          try { req.abort() } catch {}
          cleanupSignals()
          resolve(new Response(null, { status: statusCode, headers: { location: redirectUrl } }))
          return
        }
        req.followRedirect()
      })
      req.on('response', res => {
        if (settled) return
        settled = true
        connectSignal?.removeEventListener('abort', onConnectAbort)
        if (bodySignal?.aborted) {
          try { req.abort() } catch {}
          reject(bodySignal.reason || new Error('Aborted'))
          return
        }
        bodySignal?.addEventListener('abort', onBodyAbort, { once: true })
        const nodeStream = new Readable({ read() {} })
        activeStream = nodeStream
        res.on('data', chunk => nodeStream.push(chunk))
        res.on('end', () => { bodySignal?.removeEventListener('abort', onBodyAbort); nodeStream.push(null) })
        res.on('error', err => { bodySignal?.removeEventListener('abort', onBodyAbort); nodeStream.destroy(err) })
        const hdrs = new Headers()
        for (const [k, v] of Object.entries(res.headers || {})) {
          hdrs.set(k, Array.isArray(v) ? v.join(', ') : String(v))
        }
        resolve(new Response(Readable.toWeb(nodeStream), { status: res.statusCode, headers: hdrs }))
      })
      req.on('error', err => {
        if (settled) return
        settled = true
        cleanupSignals()
        reject(err)
      })
      req.end()
    })
  }
  return async (url, opts = {}) => {
    if (!netModule?.request) return fallbackFetch(url, opts)
    const callerSignal = opts?.signal
    const subTimeout = attemptTimeoutMs > 0 ? AbortSignal.timeout(attemptTimeoutMs) : null
    const subSignal = callerSignal && subTimeout && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([callerSignal, subTimeout])
      : (callerSignal || subTimeout)
    try {
      return await netReq(url, opts, subSignal)
    } catch (e) {
      if (callerSignal?.aborted) throw e
      return fallbackFetch(url, opts)
    }
  }
}

module.exports={createUpdater,createElectronRequest,candidate,newer,download,verify}
