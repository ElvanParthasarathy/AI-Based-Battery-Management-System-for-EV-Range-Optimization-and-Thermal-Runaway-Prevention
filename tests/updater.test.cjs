const test=require('node:test')
const assert=require('node:assert/strict')
const {join}=require('node:path')
const {tmpdir}=require('node:os')
const fs=require('node:fs/promises')
const {createHash}=require('node:crypto')
const {EventEmitter}=require('node:events')
const {candidate,createUpdater,newer,download}=require('../desktop/UpdateManager.cjs')
const bytes=Buffer.from('simulated release artifact')
const repo='ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention'
const asset={name:'BMS-Lab-Setup-x64.exe',state:'uploaded',size:bytes.length,
  digest:'sha256:'+createHash('sha256').update(bytes).digest('hex'),
  browser_download_url:'https://github.com/'+repo+'/releases/download/v1.2.10/BMS-Lab-Setup-x64.exe'}
const release={tag_name:'v1.2.10',assets:[asset]}
async function environment(t,answers){
  const dir=await fs.mkdtemp(join(tmpdir(),'bms-test-'))
  t.after(()=>fs.rm(dir,{recursive:true,force:true}))
  let now=1000
  const meta={calls:0,questions:0,quit:0,launch:[],progress:[]}
  const app={getVersion:()=>'1.2.9', getPath:()=>dir, quit:()=>meta.quit++}
  const view={isDestroyed:()=>false,setProgressBar:n=>meta.progress.push(n)}
  const dialog={showMessageBox:async()=>({response:answers[meta.questions++]})}
  const request=async url=>{
    if(url.startsWith('https://api.github.com/')){meta.calls++;return Response.json(release)}
    assert.equal(url,asset.browser_download_url)
    return new Response(bytes)
  }
  const launch=(path,args)=>{
    meta.launch.push({path,args})
    const child=new EventEmitter()
    child.unref=()=>{}
    process.nextTick(()=>child.emit('spawn'))
    return child
  }
  return {dir,meta,manager:createUpdater({app,view,dialog,request,clock:()=>now}),launch,tick:n=>{now+=n}}
}
test('only a newer, stable release from the BMS repository is eligible',()=>{
  assert.ok(newer('1.2.10','1.2.9'))
  for(const v of ['1.2.9','1.2.8','0.9.188','1.2.10-rc','1.x.2','2.0'])assert.ok(!newer(v,'1.2.9'))
  for(const flag of ['draft','prerelease'])assert.equal(candidate({...release,[flag]:true},'1.0.0'),null)
  for(const patch of [{digest:''},{browser_download_url:'https://example.com/other.exe'},{name:'other.exe'},{size:0}]){
    assert.throws(()=>candidate({...release,assets:[{...asset,...patch}]},'1.0.0'))
  }
})
test('focus is throttled, Later suppresses automatic repeat, manual check works',async t=>{
  const {manager,tick,meta}=await environment(t,[1,1])
  await manager.check()
  tick(899999)
  await manager.check()
  assert.equal(meta.calls,1)
  tick(1)
  await manager.check()
  assert.equal(meta.calls,2)
  assert.equal(meta.questions,1)
  await manager.check(true)
  assert.equal(meta.questions,2)
  assert.equal(meta.quit,0)
})
test('verified download, restart and exactly one Inno launch',async t=>{
  const {manager,meta,launch}=await environment(t,[0,0])
  const [result]=await Promise.all([manager.check(),manager.check()])
  assert.equal(result.status,'ready')
  assert.equal(meta.calls,1)
  assert.equal(meta.quit,1)
  assert.ok(meta.progress.includes(1))
  assert.equal(meta.launch.length,0)
  await manager.applyOnExit(launch)
  await manager.applyOnExit(launch)
  assert.equal(meta.launch.length,1)
  assert.ok(meta.launch[0].args.includes('/SILENT'))
  assert.ok(meta.launch[0].args.includes('/BMSRESTART=1'))
})
test('deferred install waits for normal quit and stays closed',async t=>{
  const {manager,meta,launch}=await environment(t,[0,1])
  await manager.check()
  assert.equal(meta.quit,0)
  await manager.applyOnExit(launch)
  assert.equal(meta.launch.length,1)
  assert.ok(!meta.launch[0].args.includes('/BMSRESTART=1'))
})
test('reject altered downloads, unsafe redirects and modified cached installers',async t=>{
  const {manager,meta,launch,dir}=await environment(t,[0,1])
  const info=candidate(release,'1.0.0')
  await assert.rejects(download(info,dir,()=>{},async()=>Response.redirect('https://example.com/setup.exe')))
  await assert.rejects(download(info,dir,()=>{},async()=>new Response(Buffer.alloc(bytes.length))),/checksum/)
  await manager.check()
  const base=join(dir,'updates')
  const path=join(base,(await fs.readdir(base))[0],asset.name)
  await fs.writeFile(path,Buffer.alloc(bytes.length))
  await assert.rejects(manager.applyOnExit(launch),/checksum/)
  assert.equal(meta.launch.length,0)
})
