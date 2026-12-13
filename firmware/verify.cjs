// The same tool installation and compilation path used by the packaged Windows app.
const {Tools}=require('../desktop/BoardTools.cjs')
const fs=require('node:fs/promises')
const {join}=require('node:path')
const {createHash}=require('node:crypto')
async function main(){
  const source=(await fs.readFile(join(__dirname,'BMS_Monitor','BMS_Monitor.ino'),'utf8')).replaceAll('\r\n','\n')
  if(require('../src/monitor.json').sourceHash!==createHash('sha256').update(source).digest('hex'))throw Error('Regenerate the virtual sketch after firmware changes')
  if(process.argv[2]){
    const t=new Tools(process.argv[2],{log:s=>process.stdout.write(s)})
    if(!await t.available())await t.install(console.log)
    await t.compile(source)
    console.log('Classic ESP32 build verified',t.build.files)
  }
}
main().catch(e=>{console.error(e);process.exitCode=1})
