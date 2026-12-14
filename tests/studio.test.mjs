import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile,mkdtemp,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join as path} from 'node:path'
import {complete,blank,layout,wires,join,normalize,ready,VirtualBoard,validateRig} from '../src/virtual.js'
import {train,votes,samples} from '../src/experiment.js'
import frozen from '../src/forestData.json' with {type:'json'}
import boardTools from '../desktop/BoardTools.cjs'
const {Tools,validPort}=boardTools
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
async function fixture(t,chip='ESP32-D0WD-V3'){
 const dir=await mkdtemp(path(tmpdir(),'bms-tools-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 const calls=[]
 const tools=new Tools(dir,{run:async(file,args)=>{
   calls.push(args)
   if(args[0]==='compile')for(const suffix of ['bin','bootloader.bin','partitions.bin'])await writeFile(path(dir,'out','BMS_Monitor.ino.'+suffix),'fixture')
   if(args.includes('chip_id'))return 'Chip is '+chip+' (revision v3.1)'
 }})
 await tools.compile(sketch)
 return {tools,calls,dir}
}
test('upload refuses Bluetooth, stale builds, busy ports, cancellation and chip mismatches',async t=>{
 const {tools,calls}=await fixture(t,'ESP32-S3')
 for(const port of ['COM7','COM1','COM22 /other'])assert.ok(!validPort(port,ports))
 await assert.rejects(tools.upload(sketch,'COM7',inspect,yes),/USB serial/)
 await assert.rejects(tools.upload(sketch+' ','COM22',inspect,yes),/changed/)
 await assert.rejects(tools.upload(sketch,'COM22',async()=>({ports,connected:'COM22'}),yes),/Disconnect/)
 assert.equal(await tools.upload(sketch,'COM22',inspect,async()=>false),false)
 assert.equal(calls.length,1)
 await assert.rejects(tools.upload(sketch,'COM22',inspect,yes),/classic/)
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
 assert.ok(calls[1].includes('chip_id'))
 assert.deepEqual(calls[2].slice(0,5),['upload','-p','COM22','--fqbn','esp32:esp32:esp32'])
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
