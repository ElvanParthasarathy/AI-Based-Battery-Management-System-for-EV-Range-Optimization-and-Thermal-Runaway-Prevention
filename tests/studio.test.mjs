import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {complete,blank,layout,wires,join,normalize,ready,VirtualBoard,validateRig} from '../src/virtual.js'
import {train,votes,samples} from '../src/experiment.js'
import frozen from '../src/forestData.json' with {type:'json'}
import boardTools from '../desktop/BoardTools.cjs'
import arduinoToolchain from '../desktop/ArduinoToolchain.cjs'
const {Tools,validPort,CLASSIC_BOARD,bindBoardTools}=boardTools
const {discoverLocalArduino,reuseLocalIndexesAndCli,cleanupTempCliDirs,parseCompilerDiagnostics,isValidCoreSpec,isValidLibSpec}=arduinoToolchain
const sketch=await readFile('firmware/BMS_Monitor/BMS_Monitor.ino','utf8')
const infer=(a,b)=>({votes:votes(frozen.trees,[b.v,b.i,b.tc,b.ta,b.tc-b.ta,(b.tc-a.tc)*1000/(b.ms-a.ms),b.w]),trees:100})
test('build all 41 wires manually, reject wrong pins, missing parts and duplicates',()=>{
 let b=blank()
 assert.equal(join(b,'esp','GPIO21','ina','SDA'),null)
 b.at={...layout}
 assert.equal(join(b,'esp','GPIO22','ina','SDA'),null)
 for(const w of wires){
   assert.ok(!ready(b))
   b=join(b,w.b,w.q,w.a,w.p)
   const count=b.links.length
   assert.equal(join(b,w.a,w.p,w.b,w.q).links.length,count)
 }
 assert.equal(b.links.length,41)
 assert.ok(ready(b))
 delete b.at.ina
 assert.ok(!ready(normalize(b)))
 assert.throws(()=>new VirtualBoard(b))
})
test('real monitor sketch accepts virtual readings and keeps hardware load commands off',()=>{
 const m=new VirtualBoard(complete(),false)
 m.press('arm')
 const r=m.tick()
 assert.equal(r.state,'MONITOR')
 assert.equal(r.motor_a||r.motor_b,false)
 assert.ok(Math.abs(r.v-3.948)<.003)
 assert.equal(r.tc,29)
 assert.equal(r.ta,27)
 assert.equal(m.tick('oled').display,false)
 assert.equal(m.tick('battery').v,0)
 assert.equal(m.tick('probe').valid,false)
})
test('simulated button debounce, cutoff and deliberate two-step restart',()=>{
 const m=new VirtualBoard(complete())
 m.press('arm')
 assert.ok(m.tick().motor_b)
 m.press('eco')
 assert.ok(!m.tick().motor_b)
 assert.equal(m.tick('over').state,'FAULT')
 assert.ok(!m.tick().motor_a)
 m.press('arm')
 assert.equal(m.tick().state,'READY')
 m.press('arm')
 assert.equal(m.tick().state,'RUNNING')
 assert.equal(m.tick('freeze').state,'FAULT')
})
test('virtual fault checks use actual sketch and shared forest',()=>{
 assert.ok(validateRig(complete(),infer).passed)
 for(const f of ['probe','air','battery','ina','freeze','over']){
   const m=new VirtualBoard(complete())
   m.press('arm');m.tick()
   const r=m.tick(f)
   assert.ok(r.state==='FAULT'&&!r.motor_a&&!r.motor_b,f)
 }
})
test('independent training and test runs, reproducible model and confusion counts',()=>{
 const a=train(1977),b=train(1977)
 assert.deepEqual(a,b)
 assert.equal(a.trees.length,100)
 assert.equal(a.report.test,280)
 assert.equal(a.report.train,1120)
 assert.notDeepEqual(samples(1977)[0],samples(1978)[0])
 for(const n of ['forest','rule'])assert.equal(Object.values(a.report[n]).reduce((s,v)=>s+v),280)
})
const ports=[{kind:'usb',port:'COM22',usb:true},{kind:'bluetooth',port:'COM7',usb:false}]
const inspect=async()=>({ports,connected:''})
const yes=async()=>true
async function fixture(t,chip='ESP32-D0WD-V3',flash='4MB'){
 const dir=await mkdtemp(path(tmpdir(),'bms-tools-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const calls=[]
 const tools=new Tools(dir,{run:async(file,args)=>{
   calls.push(args)
   if(args[0]==='compile')for(const suffix of ['bin','bootloader.bin','partitions.bin'])await writeFile(path(dir,'out','BMS_Monitor.ino.'+suffix),'fixture')
   if(args.includes('flash_id'))return 'Chip is '+chip+' (revision v3.1)\n'+(flash === null ? '' : 'Detected flash size: '+flash)
 }})
 const {mkdir}=await import('node:fs/promises')
 await mkdir(path(tools.probe,'..'),{recursive:true})
 await writeFile(tools.probe,'test-only probe')
 const build=await tools.compile(sketch)
 return {tools,calls,dir,build}
}
test('upload refuses Bluetooth, stale builds, busy ports, cancellation and chip mismatches',async t=>{
 const {tools,calls}=await fixture(t,'ESP32-S3')
 for(const port of ['COM7','COM1','COM22 /other'])assert.ok(!validPort(port,ports))
 await assert.rejects(tools.upload(sketch,'COM7',inspect,yes),/USB serial/)
 await assert.rejects(tools.upload(sketch+' ','COM22',inspect,yes),/changed/)
 await assert.rejects(tools.upload(sketch,'COM22',async()=>({ports,connected:'COM22'}),yes),/Disconnect/)
 assert.equal(await tools.upload(sketch,'COM22',inspect,async()=>false),false)
 assert.equal(calls.length,1)
 await assert.rejects(tools.upload(sketch,'COM22',inspect,yes),/classic/i)
 assert.ok(!calls.some(a=>a[0]==='upload'))
})
test('upload rechecks the board after confirmation and verifies local binaries',async t=>{
 const {tools,dir,calls}=await fixture(t)
 let active=true
 await assert.rejects(tools.upload(sketch,'COM22',async()=>({ports:active?ports:[]}),async()=>{active=false;return true}),/USB serial/)
 await writeFile(path(dir,'out','BMS_Monitor.ino.bin'),'changed')
 await assert.rejects(tools.upload(sketch,'COM22',inspect,yes),/Build files changed/)
 assert.equal(calls.length,1)
})
test('mock a confirmed classic chip and use the compiled binary set on the selected port',async t=>{
 const {tools,calls}=await fixture(t)
 assert.equal(await tools.upload(sketch,'COM22',inspect,yes),true)
 assert.ok(calls[1].includes('flash_id'))
 assert.deepEqual(calls[2].slice(0,5),['upload','-p','COM22','--fqbn',CLASSIC_BOARD.fqbn])
 assert.ok(calls[2].includes(tools.output))
})
test('tool installation rejects an unexpected archive before extracting or executing',async t=>{
 const {tools,calls}=await fixture(t)
 tools.request=async()=>new Response('corrupt')
 await assert.rejects(tools.install(()=>{}),/verification/)
 assert.equal(calls.length,1)
})

test('desktop restores the circuit, check result and sketch across ports and excludes other origins',async t=>{
 const folder=await mkdtemp(path(tmpdir(),'bms-workspace-'))
 t.after(()=>rm(folder,{recursive:true,force:true}))
 async function launch(port){
   const home='http://127.0.0.1:'+port+'/'
   const mainFrame={url:home+'lab'}
   const webContents={mainFrame,send:()=>assert.fail('storage failed')}
   const events={}
   const ipcMain={on:(key,fn)=>events[key]=fn,handle:()=>{}}
   await boardTools.bindBoardTools({ipcMain,view:{webContents,on:()=>{}},home,uiUrl:home,folder})
   const event={sender:webContents,senderFrame:mainFrame}
   return {load:()=>{events['board:load'](event);return event.returnValue},
    save:(k,v)=>events['board:save'](event,k,v),mainFrame}
 }
 const first=await launch(11111)
 const saved={'bms-assembly-v1':JSON.stringify(complete()),'bms-sketch-1':sketch+' // draft','bms-check':'passed'}
 for(const [key,value] of Object.entries(saved))first.save(key,value)
 first.save('unrelated','ignored')
 first.mainFrame.url='https://example.invalid/'
 first.save('bms-check',null)
 assert.deepEqual(first.load(),{})
 const second=await launch(22222)
 assert.deepEqual(second.load(),saved)
 second.save('bms-sketch-1',null)
 assert.equal((await launch(33333)).load()['bms-sketch-1'],undefined)
})

test('embedded C Random Forest and EKF SoC match host model and suspend cleanly on sensor faults',()=>{
 assert.ok(/^#define BENCH_OUTPUTS 0$/m.test(sketch),'physical sketch must ship with BENCH_OUTPUTS 0')
 assert.ok(sketch.length<140000,'sketch stays within Firmware Studio size bound')
 const m=new VirtualBoard(complete())
 // Cold start (first tick inside constructor) suspends AI until two valid readings exist
 assert.equal(m.row.aiValid,false)
 m.press('arm')
 let prev=m.tick()
 assert.equal(prev.aiValid,true)
 assert.ok(prev.socEkf!=null&&prev.socConf>0)
 let checkedVotes=0
 for(let step=0;step<8;step++){
   const cur=m.tick('heat')
   assert.equal(cur.aiValid,true)
   const hostAi=infer(prev,cur)
   assert.equal(cur.aiVotes,hostAi.votes,`step ${step} embedded C RF-100 votes must match host JS model`)
   checkedVotes++
   prev=cur
 }
 assert.equal(checkedVotes,8)
 // Any sensor failure (INA219 loss, DS18B20 85C POR or -127C probe loss, air probe loss, or freeze) invalidates AI & EKF confidence
 for(const fault of ['ina','probe','por85','air','freeze']){
   const b=new VirtualBoard(complete())
   b.press('arm');b.tick();b.tick()
   const r=b.tick(fault)
   assert.equal(r.valid,false,fault)
   assert.equal(r.aiValid,false,fault)
   assert.equal(r.socConf,0,fault)
 }
 for(const fault of ['sag','high','ambient']){
   const b=new VirtualBoard(complete())
   b.press('arm');b.tick()
   const r=b.tick(fault)
   assert.equal(r.state,'FAULT',fault)
   assert.equal(r.motor_a,false,fault)
   assert.equal(r.motor_b,false,fault)
 }
 const chk=new VirtualBoard(complete())
 chk.press('arm');const r1=chk.tick()
 assert.equal(r1.calOk,true)
 assert.ok(Number.isFinite(r1.ekfBiasMa))
})

test('physical build targets DevKit V1 and checks independently detected flash capacity',async t=>{
 const {tools,calls,build}=await fixture(t,'ESP32-D0WDQ6','8 MB')
 assert.equal(CLASSIC_BOARD.fqbn,'esp32:esp32:esp32doit-devkit-v1:FlashFreq=40,UploadSpeed=115200')
 assert.equal(calls[0][calls[0].indexOf('--fqbn')+1],CLASSIC_BOARD.fqbn)
 assert.deepEqual(Object.keys(build.regions).map(Number),[0x1000,0x8000,0xe000,0x10000])
 const probe=await tools.probeBoard('COM22',inspect)
 assert.equal(probe.flashMb,8)
 assert.equal(probe.port,'COM22')
 assert.ok(!calls.some(a=>a[0]==='upload'))
 assert.equal(await tools.upload(sketch,'COM22',inspect,yes),true)
})

test('upload blocks unknown or undersized physical flash capacity',async t=>{
 for(const flash of [null,'2048KB']){
   const {tools,calls}=await fixture(t,'ESP32-D0WDQ6',flash)
   const detected=await tools.probeBoard('COM22',inspect)
   assert.equal(detected.flashMb,flash===null?null:2)
   await assert.rejects(tools.upload(sketch,'COM22',inspect,yes),/requires at least 4 MB/)
   assert.ok(!calls.some(a=>a[0]==='upload'))
 }
})

test('local Arduino discovery reuses CLI/indexes independently and Board/Library parsers validate specs',async t=>{
 assert.ok(isValidCoreSpec('esp32:esp32@2.0.17'))
 assert.ok(!isValidCoreSpec('esp32;calc'))
 assert.ok(isValidLibSpec('Adafruit GFX Library@1.12.1'))
 assert.ok(!isValidLibSpec('foo && rm -rf /'))

 const diags=parseCompilerDiagnostics(
   'C:\\Users\\Public\\.jbms-t\\BMS_Monitor\\BMS_Monitor\\BMS_Monitor.ino:42:9: error: expected \';\' before \'}\'\n' +
   'C:\\foo\\BMS_Monitor.ino:18:3: warning: unused variable \'x\''
 )
 assert.equal(diags.length,2)
 assert.deepEqual(diags[0],{file:'BMS_Monitor.ino',line:42,col:9,severity:'error',message:"expected ';' before '}'"})
 assert.equal(diags[1].severity,'warning')

 const {mkdir}=await import('node:fs/promises')
 const fakeBase=await mkdtemp(path(tmpdir(),'bms-local-ard-'))
 t.after(()=>rm(fakeBase,{recursive:true,force:true}))
 const localApp=path(fakeBase,'LocalAppData')
 const userProf=path(fakeBase,'UserProfile')
 const ideCliDir=path(localApp,'Programs','Arduino IDE','resources','app','lib','backend','resources')
 await mkdir(ideCliDir,{recursive:true})
 await writeFile(path(localApp,'Programs','Arduino IDE','Arduino IDE.exe'),'stub-ide')
 await writeFile(path(ideCliDir,'arduino-cli.exe'),'stub-cli-bin')
 await mkdir(path(localApp,'Arduino15','packages','arduino','hardware','avr','1.8.8'),{recursive:true})
 await writeFile(path(localApp,'Arduino15','package_index.json'),'{"packages":[]}')
 await writeFile(path(localApp,'Arduino15','library_index.json'),'{"libraries":[]}')
 await mkdir(path(userProf,'Documents','Arduino','libraries','OneWire'),{recursive:true})
 await writeFile(path(userProf,'Documents','Arduino','libraries','OneWire','OneWire.h'),'// ow')

 const discovered=await discoverLocalArduino({env:{LOCALAPPDATA:localApp,USERPROFILE:userProf}})
 assert.equal(discovered.arduinoIdeInstalled,true)
 assert.equal(discovered.hasPackageIndex,true)
 assert.equal(discovered.hasLibraryIndex,true)
 assert.equal(discovered.installedPackages[0].id,'arduino:avr')

 const jekelRoot=path(fakeBase,'JekelTools')
 const stubTools=new Tools(jekelRoot,{run:async(_exe,args)=>{
   if(args.includes('version'))return 'arduino-cli  Version: 1.6.0 Commit: test'
   if(args.includes('core')&&args.includes('list'))return JSON.stringify({platforms:[{id:'esp32:esp32',installed_version:'2.0.17',latest_version:'4.0.0',name:'esp32'}]})
   if(args.includes('lib')&&args.includes('list'))return JSON.stringify({installed_libraries:[{library:{name:'OneWire',version:'2.3.8'}}]})
   if(args.includes('lib')&&args.includes('search'))return JSON.stringify({libraries:[{name:'Adafruit INA219',latest:{version:'1.2.3',author:'Adafruit'}}]})
   return ''
 }})
 const reused=await reuseLocalIndexesAndCli(stubTools,discovered,()=>{})
 assert.equal(reused.copiedCli,true)
 assert.deepEqual(reused.copiedIndexes.sort(),['library_index.json','package_index.json'])
 assert.deepEqual(reused.copiedLibs,['OneWire'])

 // Original IDE folder remains untouched while Jekel folder works independently
 await mkdir(path(jekelRoot,'cli-stale1'),{recursive:true})
 assert.equal(await cleanupTempCliDirs(jekelRoot),1)

 const hc=await stubTools.healthCheck(discovered)
 assert.equal(hc.cliExists,true)
 assert.equal(hc.cliVersion,'1.6.0')
 assert.equal(hc.espCore.installed,'2.0.17')
 assert.equal(hc.requiredMissing.length,4)

 const searchRes=await stubTools.searchLibs('INA219')
 assert.equal(searchRes[0].name,'Adafruit INA219')

 const installRoot=path(fakeBase,'FreshJekel')
 const installer=new Tools(installRoot,{
   request:()=>assert.fail('A compatible local CLI should bypass the archive download'),
   run:stubTools.run
 })
 await mkdir(path(installer.probe,'..'),{recursive:true})
 await writeFile(installer.probe,'stub-flasher')
 await installer.install(()=>{}, undefined, {reuseLocal:true,discoveryEnv:{LOCALAPPDATA:localApp,USERPROFILE:userProf}})
 assert.equal(await installer.available(),true)
 assert.equal(await readFile(installer.exe,'utf8'),'stub-cli-bin')
 assert.equal(await readFile(path(ideCliDir,'arduino-cli.exe'),'utf8'),'stub-cli-bin')
})

test('Board and Library Managers can search cached indexes without a network',async t=>{
 const {mkdir}=await import('node:fs/promises')
 const root=await mkdtemp(path(tmpdir(),'bms-offline-index-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 const tools=new Tools(root,{run:async(_exe,args)=>{
   if(args.includes('list'))return '{"platforms":[]}'
   throw Error('Index download failed')
 }})
 await mkdir(path(root,'data'))
 await writeFile(tools.exe,'stub-cli')
 await assert.rejects(tools.searchCores('esp32'),/board index unavailable/)
 await assert.rejects(tools.searchLibs('INA219'),/library index unavailable/)
 await writeFile(path(root,'data','package_esp32_index.json'),JSON.stringify({packages:[{name:'esp32',platforms:[{architecture:'esp32',name:'ESP32 Arduino',version:'2.0.17'}]}]}))
 await writeFile(path(root,'data','library_index.json'),JSON.stringify({libraries:[{name:'Adafruit INA219',version:'1.2.3'}]}))
 assert.equal((await tools.searchCores('esp32'))[0].id,'esp32:esp32')
 assert.equal((await tools.searchLibs('INA219'))[0].version,'1.2.3')
})

test('Studio cancel interrupts the running process and permits retry',async t=>{
 const root=await mkdtemp(path(tmpdir(),'bms-cancel-'))
 t.after(()=>rm(root,{recursive:true,force:true}))
 let pending
 const started=new Promise(resolve=>{pending=resolve})
 let retry=false
 t.mock.method(Tools.prototype,'healthCheck',async function(){
   if(!this._activeRunOpts||retry)return {ok:true}
   await this.run(process.execPath,['-e','console.log("started"); setInterval(()=>{},1000)'],pending,5000,this._activeRunOpts)
 })
 const handlers=new Map(), home='http://127.0.0.1:8765/'
 const mainFrame={url:home}, webContents={mainFrame}
 await bindBoardTools({
   ipcMain:{handle:(name,fn)=>handlers.set(name,fn),on(){}},
   view:{webContents,on(){}},home,uiUrl:home,folder:root
 })
 const run=action=>handlers.get('board:run')({sender:webContents,senderFrame:mainFrame},action)
 const work=run('toolchain:health')
 await Promise.race([started,work.then(()=>assert.fail('Process exited before cancellation'))])
 await run('task:cancel')
 const cancelled=await work
 assert.equal(cancelled.stage,'Cancelled')
 assert.equal(cancelled.busy,false)
 retry=true
 assert.equal((await run('toolchain:health')).stage,'Toolchain healthy')
})
