// Desktop-only. No serial or process-launch endpoint is exposed over HTTP.
const {join}=require('node:path')
const fs=require('node:fs/promises')
const {createHash}=require('node:crypto')
const {spawn}=require('node:child_process')
const target='esp32:esp32:esp32'
const core='esp32:esp32@2.0.17'
const index='https://espressif.github.io/arduino-esp32/package_esp32_index.json'
const libs=['OneWire@2.3.8','DallasTemperature@3.11.0','Adafruit BusIO@1.17.2','Adafruit GFX Library@1.12.1','Adafruit SSD1306@2.5.15']
const cliURL='https://github.com/arduino/arduino-cli/releases/download/v1.5.1/arduino-cli_1.5.1_Windows_64bit.zip'
const sha='fabe42e0eb04d00e776a66178299ff95a46c623dbc260f997e58fd514853dd40'
const hash=data=>createHash('sha256').update(data).digest('hex')
const recipe=hash([sha,core,...libs].join('|'))
const readyFiles=['bootloader.bin','partitions.bin','bin'].map(s=>'BMS_Monitor.ino.'+s)
function processRun(exe,args,log,timeout=1200000){
  return new Promise((resolve,reject)=>{
    const child=spawn(exe,args,{shell:false,windowsHide:true,timeout,stdio:['ignore','pipe','pipe']})
    let tail=''
    for(const stream of [child.stdout,child.stderr])stream.on('data',chunk=>{
      const text=chunk.toString().replace(/\x1b\[[0-9;]*m/g,'')
      tail=(tail+text).slice(-12000)
      log(text)
    })
    child.once('error',reject)
    child.once('close',code=>code===0?resolve(tail):reject(new Error(tail.trim().slice(-1000)||'Tool stopped. Check installation and retry.')))
  })
}
function validPort(name,ports){
  return /^COM[1-9]\d{0,3}$/.test(name)&&ports.some(p=>p.port===name&&p.usb===true&&p.kind==='usb')
}
class Tools {
  constructor(root,{run=processRun,request=fetch,log=()=>{}}={}){
    this.root=root;this.run=run;this.request=request;this.log=log
    this.exe=join(root,'arduino-cli.exe')
    this.config=join(root,'arduino-cli.yaml')
    this.done=join(root,'installed.json')
    this.sketch=join(root,'BMS_Monitor')
    this.output=join(root,'out')
    this.probe=join(root,'data','packages','esp32','tools','esptool_py','4.5.1','esptool.exe')
  }
  async available(){
    try{
      const r=JSON.parse(await fs.readFile(this.done,'utf8'))
      await fs.access(this.probe)
      return r.recipe===recipe && hash(await fs.readFile(this.exe))===r.cli
    }catch{return false}
  }
  cli(args){
    return this.run(this.exe,[...args,'--config-file',this.config,'--no-color'],this.log)
  }
  async install(stage){
    await fs.mkdir(this.root,{recursive:true})
    const dir=await fs.mkdtemp(join(this.root,'cli-'))
    stage('Downloading Arduino CLI')
    const res=await this.request(cliURL,{signal:AbortSignal.timeout(180000)})
    if(!res.ok)throw Error('Cannot download Arduino CLI. Check your internet connection.')
    const archive=Buffer.from(await res.arrayBuffer())
    if(hash(archive)!==sha)throw Error('Arduino CLI verification failed. Retry the download.')
    const zip=join(dir,'tools.zip')
    await fs.writeFile(zip,archive)
    await this.run(join(process.env.SystemRoot,'System32','tar.exe'),['-xf',zip,'-C',dir],this.log)
    await fs.copyFile(join(dir,'arduino-cli.exe'),this.exe)
    await fs.unlink(zip)
    await fs.writeFile(this.config,JSON.stringify({
      board_manager:{additional_urls:[index]},network:{connection_timeout:'180s'},
      directories:{data:join(this.root,'data'),downloads:join(this.root,'downloads'),user:join(this.root,'user')},
      build_cache:{path:join(this.root,'cache')}
    }))
    stage('Checking board and library indexes')
    await this.cli(['core','update-index'])
    stage('Installing the classic ESP32 compiler')
    await this.cli(['core','install',core])
    stage('Installing the sensor and OLED libraries')
    await this.cli(['lib','install','--no-deps',...libs])
    await fs.access(this.probe)
    await fs.writeFile(this.done,JSON.stringify({recipe,cli:hash(await fs.readFile(this.exe))}))
  }
  async fingerprints(){
    return Promise.all(readyFiles.map(async f=>hash(await fs.readFile(join(this.output,f)))))
  }
  async compile(source){
    this.build=null
    if(!source||source.length>140000||source.includes('\0'))throw Error('Choose a single non-empty sketch under 140,000 characters.')
    await fs.mkdir(this.sketch,{recursive:true})
    await fs.mkdir(this.output,{recursive:true})
    await fs.writeFile(join(this.sketch,'BMS_Monitor.ino'),source)
    await this.cli(['compile','--fqbn',target,'--output-dir',this.output,'--jobs','2',this.sketch])
    this.build={source,files:await this.fingerprints()}
  }
  async upload(source,port,inspect,confirm){
    if(!this.build||this.build.source!==source)throw Error('The sketch changed. Compile this version first.')
    if(!/^#define\s+BENCH_OUTPUTS\s+0\s*$/m.test(source))throw Error('Restore the monitor-only sketch before uploading.')
    const verify=async()=>{
      const {ports,connected}=await inspect()
      if(connected)throw Error('Disconnect the serial monitor before flashing.')
      if(!validPort(port,ports))throw Error('Select a connected USB serial port first.')
      if((await this.fingerprints()).some((h,i)=>h!==this.build.files[i]))throw Error('Build files changed. Compile again.')
    }
    await verify()
    if(!await confirm(port))return false
    await verify()
    const result=await this.run(this.probe,['--chip','auto','--port',port,'chip_id'],this.log,30000)
    if(!/Chip is ESP32(?:-D|-U|-P|-S0|\s|\(|$)/mi.test(result))throw Error('Expected a classic ESP32. No firmware was written.')
    await verify()
    await this.cli(['upload','-p',port,'--fqbn',target,'--input-dir',this.output,this.sketch])
    return true
  }
}
async function bindBoardTools({app,ipcMain,view,dialog,home,uiUrl,token,folder,smoke}){
  let state={busy:false,stage:'Ready to prepare',tools:false,compiled:'',log:'',error:'',uploaded:''}
  const tools=new Tools(join(folder,'tools'),{log:s=>{state.log=(state.log+s).slice(-16000)}})
  state.tools=await tools.available()
  if(state.tools)state.stage='Compiler ready'
  const get=async route=>{
    const res=await fetch(home+route,{headers:{'X-Lab-Session':token},redirect:'error',signal:AbortSignal.timeout(3000)})
    if(!res.ok)throw Error('Monitor unavailable. Reopen Studio.')
    return res.json()
  }
  const inspect=async()=>({ports:await get('api/ports'),connected:(await get('api/state')).port})
  const trusted=e=>e.sender===view.webContents && e.senderFrame===view.webContents.mainFrame &&
    [home,uiUrl].some(u=>new URL(u).origin===new URL(e.senderFrame.url).origin)
  const stage=text=>{state.stage=text;tools.log('\n'+text+'\n')}
  const ask=async(message,detail,accept)=>(await dialog.showMessageBox(view,{type:'warning',title:'ESP32 Studio',
    message,detail,buttons:['Cancel',accept],cancelId:0,defaultId:0,noLink:true})).response===1
  // Electron chooses a fresh private port each launch, so localStorage alone
  // cannot persist the assembly and editor between desktop sessions.
  const workspace=join(folder,'studio.json')
  const keys=new Set(['bms-assembly-v1','bms-check','bms-sketch-1','bms-hw-auto'])
  let snapshot={}
  try{
    const data=JSON.parse(await fs.readFile(workspace,'utf8'))
    for(const key of keys)if(typeof data[key]==='string')snapshot[key]=data[key]
  }catch{}
  ipcMain.on('board:load',event=>{event.returnValue=trusted(event)?snapshot:{}})
  ipcMain.on('board:save',(event,key,value)=>{
    if(!trusted(event)||!keys.has(key)||!(value===null||(typeof value==='string'&&value.length<=140000)))return
    if(value===null)delete snapshot[key];else snapshot[key]=value
    try{
      const file=require('node:fs')
      file.writeFileSync(workspace+'.tmp',JSON.stringify(snapshot))
      file.renameSync(workspace+'.tmp',workspace)
    }catch{view.webContents.send('board:storage-failed')}
  })
  ipcMain.handle('board:status',e=>trusted(e)?state:null)
  ipcMain.handle('board:run',async(e,action,source,port)=>{
    if(smoke||!trusted(e)||state.busy||!['compile','upload','repair'].includes(action)||
       typeof source!=='string'||source.length>140000||typeof port!=='string')return null
    state={...state,busy:true,log:'',error:'',uploaded:''}
    try{
      state.tools=await tools.available()
      if(action==='upload'){
        if(!state.tools)throw Error('Prepare the tools and compile first.')
        stage('Check the selected USB board')
        const ok=await tools.upload(source,port,inspect,async p=>{
          const yes=await ask('Replace the firmware on '+p+'?',
            'This resets the board and overwrites its current program. Use only your bare classic ESP32, USB only. Disconnect the cell, motor driver and all modules. Keep the cable connected until verification finishes. Upload only code you trust.',
            'Upload to '+p)
          if(yes)stage('Identifying the chip and uploading')
          return yes
        })
        state.uploaded=ok?port:''
        stage(ok?'Upload verified on '+port:'Upload cancelled')
      }else{
        const provision=!state.tools||action==='repair'
        if(!await ask(provision?'Set up ESP32 tools and compile?':'Compile this sketch?',
          (provision?'The initial setup downloads Arduino CLI, the ESP32 core and libraries into your private app folder. Allow several GB of disk space. ':'')+
          'Only compile code you trust. No firmware will be written to the board.',provision?'Prepare and compile':'Compile')){
          stage('Cancelled');return state
        }
        state.compiled=''
        if(provision){state.tools=false;await tools.install(stage);state.tools=true}
        stage('Compiling for ESP32 Dev Module')
        await tools.compile(source)
        state.compiled=source
        stage('Build passed')
      }
    }catch(err){state.error=String(err.message||err).slice(-1400);stage('Needs attention')}
    finally{state.busy=false}
    return state
  })
  view.on('close',e=>{if(state.busy){e.preventDefault();view.show()}})
  return ()=>state.busy
}
module.exports={Tools,validPort,bindBoardTools}
