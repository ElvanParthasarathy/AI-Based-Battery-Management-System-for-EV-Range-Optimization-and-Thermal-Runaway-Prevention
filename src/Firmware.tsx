import React,{useState,useEffect,useRef} from 'react'
import {CheckCircle,Code2,Download,RefreshCw,Usb,Upload,Play,RotateCcw,Terminal,ArrowRight,FileCode2,Cpu} from 'lucide-react'
import {Picker} from './Picker'
import {verified,saveFile,panel} from './Workshop'
// @ts-ignore Vite loads the actual Arduino source as plain text.
import sketchText from '../firmware/BMS_Monitor/BMS_Monitor.ino?raw'
const stock:string=sketchText.replaceAll('\r\n','\n')
const localKey='bms-sketch-1', stockKey='bms-base-1'
type Status={busy:boolean,tools:boolean,stage:string,compiled:string,error:string,log:string,uploaded:string}
type Port={port:string,kind:string,label:string,usb:boolean}
declare global{interface Window{bmsBoard?:{status():Promise<Status>,run:(action:string,s:string,port:string)=>Promise<Status>}}}
const draft=()=>{try{return localStorage.getItem(localKey)??stock}catch{return stock}}
export function Firmware({s,go,act,download}:{s:{port:string,source:string,link:boolean,current:any,stale:boolean,total:number,bad:number},go:(i:number)=>void,act:(cmd:string,value?:any)=>Promise<boolean>,download:()=>void}){
 const tool=window.bmsBoard
 const [status,set]=useState<Status>(),[ports,devices]=useState<Port[]>([]),[port,pick]=useState('')
 const [source,edit]=useState(draft),[notice,note]=useState(''),[waiting,wait]=useState(false)
 const [backup,save]=useState<string|null>(null),[raw,stream]=useState<any[]>([])
 const area=useRef<HTMLTextAreaElement>(null)
 const [position,locate]=useState(1)
 const compiled=!!status?.compiled&&status.compiled===source&&status.tools
 const custom=source!==stock
 const busy=!!status?.busy||waiting
 const selected=ports.find(x=>x.port===port)
 const ok=verified()
 const scan=async()=>{
   if(!tool)return
   try{
    const found:Port[]=(await (await fetch('/api/ports')).json()).filter((x:Port)=>x.usb&&x.kind==='usb')
    devices(found)
    pick(old=>found.find(x=>x.port===old)?.port||found.find(x=>x.port===s.port)?.port||(found.length===1?found[0].port:''))
   }catch{devices([]);pick('')}
 }
 useEffect(()=>{
   if(!tool)return
   let live=true
   const read=()=>tool.status().then(q=>{if(live&&q)set(q)}).catch(()=>{if(live)note('Studio connection interrupted. Reopen this page.')})
   read();scan()
   const tick=setInterval(read,800),usb=setInterval(scan,2000)
   return ()=>{live=false;clearInterval(tick);clearInterval(usb)}
 },[s.port])
 useEffect(()=>{stream([])},[s.port])
 useEffect(()=>{if(s.port&&s.current)stream(prev=>[...prev.slice(-59),s.current])},[s.port,s.current?.seq])
 function write(v:string){
   edit(v);note('')
   try{if(v===stock){localStorage.removeItem(localKey);localStorage.removeItem(stockKey)}else localStorage.setItem(localKey,v)}
   catch{note('Draft storage unavailable. Save the sketch to keep your edits.')}
 }
 async function run(action:string){
  if(!tool||busy)return
  note('');wait(true)
  try{const r=await tool.run(action,source,port);if(r)set(r);else note('Studio busy. Try again.')}
  catch{note('Could not start this task. Check your installation and try again.')}
  finally{wait(false)}
 }
 const uploadReady=compiled&&!!selected&&!busy&&!s.port&&ok
 const message=!tool?'Install the Windows app to compile and flash. You can edit and save the sketch here.':
    busy?'Keep BMS Lab open while this task runs.':
    !ok?'Run all six virtual checks in Build before uploading.':
    s.port?'Disconnect the monitor before uploading.':
    !compiled?'Compile the current sketch first.':
    !selected?ports.length?'Choose the correct USB port.':'No USB board detected. Connect the bare ESP32 with a data cable.':'Review the port and the firmware before you confirm.'
 const rows=source.split('\n').length
 return <div className="workgrid workshop studio-tools">
  <div className="stack">
   <section className={panel+' editor'}>
    <div className="panelhead"><h2 className="cat-title"><FileCode2/>BMS_Monitor.ino</h2><span className="status">{custom?'Local draft':'Bundled sketch'}</span></div>
    <p>Classic ESP32 · CP2102 · 115200 baud. The bundled program reads sensors with both motors disabled.</p>
    <textarea aria-label="Arduino sketch" ref={area} wrap="off" spellCheck={false} autoCorrect="off" autoCapitalize="off" readOnly={busy}
     value={source} maxLength={140000} onSelect={e=>locate(source.slice(0,e.currentTarget.selectionStart).split('\n').length)}
     onChange={e=>write(e.target.value)} onKeyDown={e=>{if(e.key==='Tab'&&!e.shiftKey&&!busy&&e.ctrlKey){e.preventDefault();const a=e.currentTarget;a.setRangeText('  ',a.selectionStart,a.selectionEnd,'end');write(a.value)}}}/>
    <div className="between"><small>Line {position} of {rows}</small><div className="lab-actions compact">
      <button onClick={()=>saveFile('BMS_Monitor.ino',source)}><Download/>Save</button>
      <button disabled={busy||(!custom&&!backup)} onClick={()=>{if(custom){save(source);write(stock)}else if(backup){write(backup);save(null)}}}><RotateCcw/>{!custom&&backup?'Undo':'Restore'}</button></div></div>
    {custom&&<div className="notice amber">Virtual tests cover the bundled sketch only. They cannot verify your changes. Review edited code independently before upload.</div>}
   </section>
   {tool&&<section className={panel+' serial'}><div className="panelhead"><h2 className="cat-title"><Terminal/>Serial monitor</h2><span className="status">{s.port||'Offline'}</span></div>
    {s.port?<><p>{s.stale?'Waiting for fresh telemetry':s.current?.valid?'Receiving sensor readings':s.current?.reason||'Check sensors'} · {s.total} accepted · {s.bad} rejected</p>
      <pre className="lab-log">{raw.slice().reverse().map(r=>JSON.stringify(r)).join('\n')||'Listening at 115200 baud…'}</pre>
      <button onClick={()=>act('disconnect',s.port)}>Disconnect monitor</button></>:<p>Open Hardware on Bench after uploading. The last 60 decoded readings appear here.</p>}
    <button disabled={busy} onClick={()=>go(0)}>Open Bench<ArrowRight/></button>
   </section>}
  </div>
  <div className="stack">
   <section className={panel+' setup'}>
    <div className="panelhead"><h2 className="cat-title"><Cpu/>Set up your board</h2></div>
    <div className="studio-step"><b>{ok?'✓':'1'}</b><div><strong>Check the example</strong><p>{ok?'Six virtual checks passed.':'No board needed for this step.'}</p></div></div>
    <button onClick={()=>go(5)}>Open virtual lab <ArrowRight/></button>
    <div className="studio-step"><b>{compiled?'✓':'2'}</b><div><strong>Prepare and compile</strong>
      <p>{compiled?'Build verified for ESP32 Dev Module.':status?.tools?'Compiler and libraries installed.':'First setup downloads Arduino CLI, the ESP32 core and four sensor and display libraries plus BusIO. Allow several GB of space.'}</p>
    </div></div>
    {tool?<button className="primary full" disabled={busy||!source.trim()} onClick={()=>run('compile')}><Play/>{busy?'Working…':status?.tools?'Compile sketch':'Prepare and compile'}</button>:<button className="primary full" onClick={download}><Download/>Get Windows app</button>}
    <div className="studio-step"><b>3</b><div><strong>Connect and upload</strong><p>USB only. Disconnect the cell, driver and modules. Upload replaces the board’s existing program.</p></div></div>
    {tool&&<><div className="row"><Picker className="port" label="Upload port" value={port} disabled={busy||!ports.length||!!s.port} onChange={pick}
      options={[{value:'',label:ports.length?'Choose USB port':'Waiting for USB'},...ports.map(p=>({value:p.port,label:p.port+' · '+p.label}))]}/>
      <button className="icon" disabled={busy} onClick={scan} aria-label="Refresh USB ports"><RefreshCw/></button></div>
      {s.port?<button disabled={busy} onClick={()=>act('disconnect',s.port)}>Disconnect {s.port}</button>:
      <button disabled={!uploadReady} onClick={()=>run('upload')}><Upload/>Upload{selected?' to '+selected.port:''}</button>}
      {status?.uploaded&&<button className="primary" disabled={busy} onClick={async()=>{if(s.source==='hardware'||await act('source','hardware'))go(0)}}>Open Hardware on Bench <ArrowRight/></button>}
    </>}
    <p>{message}</p>
   </section>
   {tool&&<section className={panel+' build-log'}><strong role="status">{status?.stage||'Starting Studio…'}</strong>
     {status?.busy&&<progress aria-label="Studio task in progress"/>}
     {status?.error&&<><p role="alert">Check the internet connection, available space and USB port. See the details below.</p><pre className="lab-log">{status.error}</pre></>}
     {status?.log&&<details open={!!status.busy}><summary>Build output</summary><pre className="lab-log">{status.log.slice(-3200)}</pre></details>}
     <details><summary>Tools and libraries</summary><p>Arduino CLI 1.5.1 · ESP32 2.0.17 · OneWire · DallasTemperature · Adafruit BusIO, GFX and SSD1306.</p>
      <button disabled={busy} onClick={()=>run('repair')}>Repair and recompile</button></details>
   </section>}
   {notice&&<p role="alert">{notice}</p>}
   <button onClick={()=>go(7)}>Setup guide<ArrowRight/></button>
  </div>
 </div>
}
