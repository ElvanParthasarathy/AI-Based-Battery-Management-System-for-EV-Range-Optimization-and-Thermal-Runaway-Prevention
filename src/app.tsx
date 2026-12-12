import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Zap,Activity,Cpu,History,Play,Pause,RotateCcw,Power,Plug,PlugZap,
  BatteryMedium,Thermometer,Wind,Monitor,Usb,ChevronRight,ChevronLeft,Plus,Minus,Maximize2,
  SlidersHorizontal,ShieldAlert,AlertTriangle,Info,Download,X,RefreshCw,MoveRight,Square,Leaf,
  FlaskConical,ChartSpline,Printer,Unplug,Cable,BrainCircuit,Car,Layers,MousePointer2,SkipForward,
  Database} from 'lucide-react'
import PARTS from '../connections.js'
import drawCircuit from '../circuit.js'
import {StudioShell,useLabPages} from './StudioShell'
import './style.css'

type Sample={seq:number,ms:number,v:number,i:number,w:number,tc:number,ta:number,soc:number|null,ah:number,wh:number,bus:number,shunt_mV:number,
  valid:boolean,state:string,mode:string,warn:boolean,eco:boolean,reason:string,motor_a:boolean,motor_b:boolean,ai:{votes:number,slope:number}|null}
type Lab={id:number,source:string,sec:number,total:number,port:string,bad:number,note:string,link:boolean,stale:boolean,
 current:Sample|null,local:Sample|null,history:Sample[],events:{sec:number,message:string}[],speed:number,paused:boolean,initial:number,
 scenario:string,ready:boolean,wires:string[],nets:string[],load:number,totals:Record<string,{seconds:number,wh:number}>,report:any}
type Command=(cmd:string,value?:any)=>Promise<boolean>
const title='AI-Based Battery Management System for EV Range Optimization and Thermal Runaway Prevention'
const diagram={__html:drawCircuit()}
const cases:Record<string,string>={normal:'Normal inputs',heat:'Heat rise',over:'Overcurrent',sag:'Low voltage',probe:'Probe loss',stall:'Motor overload',
  ambient:'Hot air',ina:'INA219 loss',high:'High voltage',freeze:'Frozen sensors',stop:'Emergency stop'}
const wireNames:Record<string,string>={a:'AIN1',b:'BIN1',stby:'STBY',arm:'ARM',eco:'ECO',ma:'Motor A',mb:'Motor B',sda:'SDA',scl:'SCL',
  cell:'Cell DQ',air:'Air DQ',led:'LED data',alarm:'Alarm',vm:'VM feed',pack:'Cell block',plus:'Source +',usb:'USB data'}
const pinMap:Record<string,number>={sda:21,scl:22,cell:14,air:13,a:25,b:26,stby:27,arm:32,eco:33,led:18,alarm:23}
const fmt=(v:any,n=2)=>Number.isFinite(v)?v.toFixed(n):'—'
const clock=(t:number)=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t%60)].map(x=>String(x).padStart(2,'0')).join(':')
const names=(x:string)=>x?x[0]+x.slice(1).toLowerCase():''
const raw=(s:Lab)=>s.current?.valid?s.current:null
const sim=(s:Lab)=>s.source==='synthetic'
const date=(t:string)=>new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})
const risk=(r:Sample|null)=>!r?'Unavailable':r.state==='FAULT'?'Fault latched':!r.valid?'Unavailable':r.warn?'Temperature warning':!r.ai?'Collecting samples':r.ai.votes>10?'Rapid rise':'Stable trend'
const asNum=(value:string,min:number,max:number)=>Math.min(max,Math.max(min,Number(value)||min))

function Stats({s,source}:{s:Lab,source:React.ReactNode}){
 const r=raw(s)
 const stats=[
 [BatteryMedium,'Charge',fmt(r?.soc,1),'%', 'mint'],
 [Zap,'Voltage',fmt(r?.v,3),'V','blue'],
 [Activity,'Current',r?fmt(1000*r.i,0):'—','mA','purple'],
 [Power,'Power',fmt(r?.w,3),'W','yellow'],
 [Thermometer,'Cell temp.',fmt(r?.tc,1),'°C','orange'],
 [Wind,'Ambient',fmt(r?.ta,1),'°C','teal']
 ] as const
 return <div className="category-card static-card readings"><div className="compact-source">{source}</div><div className="stats">{stats.map(([Icon,key,num,unit,tone],i)=><div className="metric" key={key}>
   <span><Icon size={17} className={tone}/>{key}</span>
   <strong>{num} <small>{unit}</small></strong>
   {!i&&r?.soc!=null&&<div className="chargebar"><i style={{width:r.soc+'%'}}/></div>}
 </div>)}</div></div>
}

const signalDefs={i:['Current','mA',1000,'#128867'],tc:['Cell temp.','°C',1,'#e4723a'],ta:['Ambient','°C',1,'#3984d3'],v:['Voltage','V',1,'#4382d8'],w:['Power','W',1,'#9760be'],soc:['Charge','%',1,'#159b78']} as const
type Sig=keyof typeof signalDefs
function Chart({rows,kind='i',label='Live readings',offline=false}:{rows:Sample[],kind?:Sig,label?:string,offline?:boolean}){
 const [key,select]=useState<Sig>(kind),[hover,focus]=useState<number|null>(null)
 // Match the SVG coordinate system to the rendered plot so Elvan Sans keeps its proportions.
 const plot = useRef<SVGSVGElement>(null)
 const [{width,height},resize] = useState({width:786,height:177})
 React.useLayoutEffect(()=>{
   const observer = new ResizeObserver(([entry])=>{
     const {width,height} = entry.contentRect
     if(width && height) resize({width,height})
   })
   observer.observe(plot.current!)
   return ()=>observer.disconnect()
 },[])
 const defs:Sig[]=key==='tc'?['tc','ta']:[key]
 const xEnd=(rows.at(-1)?.ms??0)/1000
 const start=Math.max(0,xEnd-60),end=Math.max(60,xEnd)
 const data=rows.filter(d=>d.ms/1000>=start)
 const factor=signalDefs[key][2]
 const values=data.flatMap(r=>defs.map(k=>r.valid&&r[k]!=null?r[k]!*factor:NaN)).filter(Number.isFinite)
 const min=Math.min(...values),max=Math.max(...values)
 const low=!values.length?0:key==='i'||key==='w'?0:key==='tc'?Math.min(20,Math.floor(min/5)*5):Math.floor(min*10-1)/10
 const high=!values.length?1:key==='i'?Math.max(400,Math.ceil(max/100)*100):key==='w'?Math.max(1.5,Math.ceil(max*2)/2):key==='tc'?Math.max(50,Math.ceil(max/5)*5):Math.ceil(max*10+1)/10
 const left=43, right=width-25, top=12, bottom=height-26
 const ticks=width<400 || (width<580 && end>=1000)?3:6
 const x=(ms:number)=>left+((ms/1000-start)/(end-start))*(right-left)
 const y=(v:number)=>bottom-((v-low)/(high-low))*(bottom-top)
 const near=hover==null?null:data.reduce<Sample|null>((a,b)=>!a||Math.abs(x(b.ms)-hover)<Math.abs(x(a.ms)-hover)?b:a,null)
 const last=near||data.at(-1)
 return <section className="category-card static-card panel chart">
  <div className="panelhead"><h2 className="cat-title"><ChartSpline/>{label}</h2><select value={key} aria-label={label+' metric'} onChange={e=>select(e.target.value as Sig)}>
   {(['i','tc','v','w','soc'] as Sig[]).map(k=><option value={k} key={k}>{signalDefs[k][0]} ({signalDefs[k][1]})</option>)}
  </select></div>
  <div className="chartlegend">{defs.map(k=><span key={k}><i style={{background:signalDefs[k][3]}}/>{signalDefs[k][0]} <b>{last?.valid&&last[k]!=null&&(!offline||near)?fmt(last[k]!*factor,key==='i'?0:key==='tc'?1:3):'—'} {signalDefs[k][1]}</b></span>)}<em>{near?clock(near.ms/1000):offline?'History only':'60 s window'}</em></div>
  <div className="plot"><svg ref={plot} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label+' over time'} onPointerMove={e=>{const b=e.currentTarget.getBoundingClientRect();focus((e.clientX-b.left)*width/b.width)}} onPointerLeave={()=>focus(null)}>
    {[0,1,2,3,4].map(j=>{
      const value=high-(high-low)*j/4
      return <g key={j}><path className="grid" d={`M${left} ${y(value)}H${right}`}/><text x={left-8} y={y(value)+4} textAnchor="end">{fmt(value,high-low<1?2:high-low<8?1:0)}</text></g>
    })}
    {Array.from({length:ticks+1},(_,j)=><text key={j} textAnchor="middle" x={left+(right-left)*j/ticks} y={height-5}>{Math.round(start+j*60/ticks)}s</text>)}
    {defs.map(k=>{
     let prev:Sample|null=null,path=''
     for(const r of data){
      if(!r.valid||r[k]==null){prev=null;continue}
      path+=(prev&&r.seq===prev.seq+1&&r.ms-prev.ms<2000?'L':'M')+x(r.ms)+' '+y(r[k]!*factor)
      prev=r
     }
     return <g key={k}><path d={path} fill="none" stroke={signalDefs[k][3]} vectorEffect="non-scaling-stroke" strokeWidth="2.4"/>
      {last?.valid&&last[k]!=null&&<circle cx={x(last.ms)} cy={y(last[k]!*factor)} r="4" fill={signalDefs[k][3]}/>}</g>})}
    {near&&<path stroke="currentColor" strokeDasharray="3 4" d={`M${x(near.ms)} ${top}V${bottom}`}/>}
  </svg>{!values.length&&<span className="noData">Waiting for valid readings</span>}</div>
 </section>
}

function Circuit({s,select,selected,net,inspect,act}:{act:Command,s:Lab,select:(id:string)=>void,selected:string,net:string,inspect:(id:string)=>void}){
 const [zoom,setZoom]=useState(1)
 const svg=useRef<SVGSVGElement>(null)
 const hit=(el:Element)=>{
   const btn=el.closest('[data-press]')?.getAttribute('data-press')
   if(btn&&sim(s)&&!selected){if(btn==='switch')act('wire','plus');else act(btn);return}
   const p=el.closest('[data-part]')?.getAttribute('data-part'),n=el.closest('.trace')?.getAttribute('data-net');if(n)inspect(n);else if(p)select(p)}
 useEffect(()=>{
   const root=svg.current!
   const local=s.local
   const set=(id:string,txt:string)=>{root.querySelector('#'+id)!.textContent=txt}
   const lit=(n:string)=>!s.wires.includes(n)
   for(const side of ['A','B']){
     const on=side==='A'?local?.motor_a:local?.motor_b
     root.querySelector('#wheel'+side)?.classList.toggle('spin',!!on&&!s.paused)
     set('motor'+side,!local?'—':on?'ON':'OFF')
   }
   const screen=!lit('sda')||!lit('scl')?['I²C OPEN']:!local?['NO DATA']:!local.valid?['FAULT','SENSOR LOST']:
    [local.state==='RUNNING'?local.mode:local.state,fmt(local.v)+' V',fmt(local.i*1000,0)+' mA',fmt(local.tc,1)+' °C']
   for(let j=0;j<4;j++)set('screen'+j,screen[j]||'')
   const fault=local?.state==='FAULT'
   root.querySelector('#alarmWaves')?.setAttribute('opacity',fault&&lit('alarm')?'1':'0')
   root.querySelector('#rocker')?.setAttribute('y',lit('plus')?'499':'516')
   root.querySelectorAll<SVGElement>('.pixel').forEach((el,i)=>{
     const c=!local||!lit('led')?'':fault?'#fa3838':local.warn?'#efaa1d':local.soc!=null&&i>=Math.ceil(local.soc*.08)?'':local.motor_a?'#05dc82':'#49bbf9'
     el.setAttribute('fill',c||'#bcc3c5')
     el.style.filter=c?'drop-shadow(0 0 4px '+c+')':'none'
   })
   const group=PARTS.find(p=>p.id===selected)
   const active=net?[net]:group?.pins.map(x=>x[0]).filter(Boolean)||[]
   root.querySelectorAll<SVGElement>('[data-net]').forEach(el=>{
      const n=el.dataset.net!
      el.classList.toggle('broken',!lit(n))
      el.classList.toggle('dim',!!selected&&!active.includes(n))
      el.classList.toggle('highlight',!!selected&&active.includes(n))
      el.classList.toggle('flowing',!!local&&local.valid&&!s.paused&&lit(n)&&(n==='ma'?local.motor_a:n==='mb'?local.motor_b:local.motor_a||local.motor_b))
   })
   root.querySelectorAll<SVGElement>('[data-part]').forEach(el=>el.classList.toggle('selected',selected===el.dataset.part))
 },[s,net,selected])
 return <section className="category-card static-card panel circuit">
   <div className="panelhead"><h2 className="cat-title"><Cpu/>Circuit view</h2><div className="row tight">
   <button className="icon" title="Zoom out" aria-label="Zoom out" onClick={()=>setZoom(Math.max(1,zoom-.25))}><Minus/></button>
   <button className="text resetZoom" onClick={()=>setZoom(1)} title="Fit circuit">{zoom*100}%</button>
   <button className="icon" title="Zoom in" aria-label="Zoom in" onClick={()=>setZoom(Math.min(3,zoom+.25))}><Plus/></button>
   <button className="icon" title="Fit circuit" aria-label="Fit circuit" onClick={()=>setZoom(1)}><Maximize2/></button>
   </div></div>
   <div className="board"><div className={zoom===1?'fit':''} style={{width:100*zoom+'%'}}><svg ref={svg} viewBox="0 0 1080 594" className="circuitSvg" aria-label="Interactive component and signal diagram" onClick={e=>hit(e.target as Element)} onKeyDown={e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(e.target as Element)}}} dangerouslySetInnerHTML={diagram}/></div></div>
   <div className="legend">{[['#ce4d35','Power'],['#07836d','I²C'],['#7953bc','Control'],['#a76400','Probes'],['#166164','Motors']].map(([c,n])=><span key={n}><i style={{background:c}}/>{n}</span>)}<span><i className="dashed"/>Check first</span></div>
   <div className="footnote"><MousePointer2/>{sim(s)&&!selected?'Press ARM, ECO or the switch on the drawing. Select other parts to see their pins.':'Select a part or wire. See the pin guide for supply and ground connections.'}</div>
 </section>
}


function Control({s,act,reset}:{s:Lab,act:Command,reset:()=>void}){
 const l=s.local!,run=l.state==='RUNNING',fault=l.state==='FAULT'
 const [drag,dragTo]=useState(s.load)
 useEffect(()=>dragTo(s.load),[s.load,s.id])
 const problem=s.wires.length>0||s.scenario!=='normal'||s.load!==50
 const desc=fault?(!s.ready?'Restore inputs, then clear the fault.':'Clear the latch. Use ARM again to run.'):l.warn?'Motor B is disabled by the heat warning.':run&&s.wires.some(n=>['a','b','ma','mb','stby','vm'].includes(n))?'A motor path is open. Check the wheel indicators.':run?(l.eco?'Motor A is running. Motor B is off.':'Both motors are running.'):'Press ARM to start both virtual motors.'
 return <section className="category-card static-card panel control">
  <div className="panelhead"><h2 className="cat-title"><SlidersHorizontal/>Bench controls</h2><span className={'status '+(fault?'red':l.warn?'amber':run?'green':'')}><i/>{fault?'Fault':l.warn?'Warning':run?l.mode:names(l.state)}</span></div>
  <div className="inside">
    <div className="playbar">
      <button aria-label={s.paused?'Resume time':'Pause time'} title={s.paused?'Resume time':'Pause time'} onClick={()=>act('pause')}>{s.paused?<Play/>:<Pause/>}</button>
      <b className="mono">{clock(s.sec)}</b>
      <select aria-label="Simulation speed" value={s.speed} onChange={e=>act('speed',+e.target.value)}>{[1,5,20,60].map(n=><option key={n} value={n}>{n}×</option>)}</select>
      {s.paused&&<button aria-label="Advance one second" title="Advance one second" onClick={()=>act('step')}><SkipForward/></button>}
      <button title="New run" aria-label="New run" onClick={reset}><RotateCcw/></button>
    </div>
    <div className="pair">
      <button className={run?'stop':'primary'} id="arm" disabled={s.wires.includes('arm')||(!run&&!s.ready)} onClick={()=>act('arm')}>{run?<Square/>:<Power/>}{fault?'Clear fault':run?'Stop':'Arm motors'}</button>
      <button id="eco" className={l.eco?'chosen':''} disabled={!run||l.warn||s.wires.includes('eco')} onClick={()=>act('eco')}><Leaf/>{l.eco?'Normal':'ECO'}</button>
    </div>
    <p className={'message '+(fault?'warntext':'')}>{fault&&<b>{l.reason}. </b>}{desc}{s.paused&&' Time is paused.'}</p>
    <label className="between">Motor drag <b>{drag}%</b></label>
    <input aria-label="Motor drag" type="range" min="0" max="100" step="5" value={drag} onChange={e=>dragTo(+e.target.value)} onPointerUp={e=>act('load',+e.currentTarget.value)} onKeyUp={e=>act('load',+e.currentTarget.value)}/>
    <div className="between faultlabel"><h3><FlaskConical/>Fault tests</h3><button className="text" disabled={!problem} onClick={()=>act('restore')}>Restore inputs</button></div>
    <div className="cases">{['heat','over','sag','probe'].map(n=><button key={n} className={s.scenario===n?'chosen':''} disabled={n==='over'&&!run} onClick={()=>act('fault',n)}>{cases[n]}</button>)}</div>
    <select className="full" aria-label="All fault tests" value={s.scenario} onChange={e=>act('fault',e.target.value)}>
    {Object.entries(cases).map(([id,label])=><option key={id} value={id} disabled={(id==='over'||id==='stall')&&!run}>{id==='normal'?'All tests · Normal inputs':label}</option>)}</select>
    <div className="between actions"><button className="text" onClick={()=>act('wire','usb')}>{s.link?<Unplug/>:<Plug/>}{s.link?'Unplug USB':'Restore USB'}</button>
    <button className="text warntext" disabled={fault} onClick={()=>act('fault','stop')}><ShieldAlert/>Emergency stop</button></div>
  </div></section>
}

function Hardware({s,act}:{s:Lab,act:Command}){
 const [list,ports]=useState<any[]>([]),[port,pick]=useState('')
 const scan=()=>fetch('/api/ports').then(r=>r.json()).then(p=>{ports(p);pick(p.find((a:any)=>a.port===s.port)?.port||'')}).catch(()=>ports([]))
 useEffect(()=>{scan()},[s.port])
 return <section className="category-card static-card panel control">
 <div className="panelhead"><h2 className="cat-title"><Usb/>USB monitor</h2><span className={'status '+(!s.stale?'green':'')}><i/>{s.port?s.stale?'Waiting':'Live':'Offline'}</span></div>
 <div className="inside">
 <label htmlFor="choose-port">Serial port · 115200 baud</label>
 <div className="row"><select className="port" id="choose-port" disabled={!!s.port} value={port} onChange={e=>pick(e.target.value)}><option value="">{list.length?'Select the ESP32 port':'No serial ports detected'}</option>{list.map(p=><option key={p.port} value={p.port}>{p.port} · {p.name}</option>)}</select>
 <button title="Refresh ports" aria-label="Refresh ports" onClick={scan}><RefreshCw/></button></div>
 <button className="primary full connect" disabled={!port&&!s.port} onClick={()=>act(s.port?'disconnect':'connect',port)}><PlugZap/>{s.port?'Disconnect '+s.port:'Connect board'}</button>
 <p>{s.note||(!s.port?'Connect the ESP32 with a data cable. Load the included BMS_Monitor firmware first.':s.stale?'No fresh BMS readings. Check the cable, firmware and serial port.':'Receiving real readings. No simulator values are used.')}</p>
 <div className="notice"><Info/>This is a read-only monitor. Controls and injected faults are disabled. The supplied firmware keeps both motor channels disabled by default.</div>
 <dl><dt>Controller</dt><dd>{s.current?.state||'—'}</dd><dt>Motor command</dt><dd>{s.current?.mode||'—'}</dd><dt>Accepted frames</dt><dd>{s.total}</dd><dt>Rejected lines</dt><dd>{s.bad}</dd></dl>
 <p>{s.current?.reason||'Charge and EV range need a verified initial state. AI advice is disabled for physical readings.'}</p>
 </div></section>
}

function Pins({s,act,id,setPart,net,setNet}:{s:Lab,act:Command,id:string,setPart:(id:string)=>void,net:string,setNet:(n:string)=>void}){
 const p=PARTS.find(p=>p.id===id)||PARTS[0],index=PARTS.indexOf(p)
 const [trial,tryPin]=useState(''),[mistake,tell]=useState('')
 useEffect(()=>{tryPin('');tell('')},[id,net])
 const isOpen=s.wires.includes(net),gpio=pinMap[net],interactive=sim(s)&&s.nets.includes(net)
 return <section className="category-card static-card panel pins">
 <div className="panelhead"><h2 className="cat-title"><Cable/>Pin guide</h2><div className="row tight">
 <button aria-label="Previous part" className="icon" disabled={!index} onClick={()=>setPart(PARTS[index-1].id)}><ChevronLeft/></button>{index+1} / {PARTS.length}
 <button aria-label="Next part" className="icon" disabled={index===PARTS.length-1} onClick={()=>setPart(PARTS[index+1].id)}><ChevronRight/></button></div></div>
 <div className="inside"><select className="full" aria-label="Component" value={p.id} onChange={e=>setPart(e.target.value)}>{PARTS.map(x=><option value={x.id} key={x.id}>{x.name}</option>)}</select>
 <h3>{p.part}</h3><p>{p.intro}</p>
 {p.hold&&<div className="notice amber"><AlertTriangle/>Simulation only. Check the hardware before wiring.</div>}
 <div className="pinlist">{p.pins.map(([n,a,b,note],i)=><button key={i} className={(net===n&&n?'chosen ':'')+(s.wires.includes(n)?'cut':'')} onClick={()=>setNet(n===net?'':n)} title={note}>
 <span>{a}<MoveRight/>{b}</span><small>{note}</small></button>)}</div>
 {interactive?<div className="wireaction">
 {isOpen&&gpio&&<div className="row"><label htmlFor="test-pin">Reconnect to</label><select id="test-pin" value={trial} onChange={e=>{tryPin(e.target.value);tell('')}}><option value="">Choose GPIO</option>{[...Object.values(pinMap)].sort((a,b)=>a-b).map(k=><option key={k} value={k}>GPIO{k}</option>)}</select></div>}
 {mistake&&<p className="warntext" role="alert">{mistake}</p>}
 <button className="full" onClick={()=>{if(isOpen&&gpio&&Number(trial)!==gpio){tell(`Wrong connection. ${wireNames[net]} belongs on GPIO${gpio}. The wire is still open.`);return}tell('');act('wire',net)}}>
 {isOpen?<Plug/>:<Unplug/>}{isOpen?'Reconnect':'Disconnect'} {wireNames[net]}</button></div>
 :<p className="hint">{sim(s)?'Select a signal or load wire to test a disconnection. Supply references are listed for review.':'Hardware mode shows the proposed map only.'}</p>}
 </div></section>
}

function Events({s}:{s:Lab}){
 return <section className="category-card static-card panel events"><div className="panelhead"><h2 className="cat-title"><History/>Run events</h2><span className="subtle">#{s.id}</span></div>
 <div>{s.events.map((item,i)=><div key={i}><span className="mono">{clock(item.sec)}</span>{item.message}</div>)}</div>
 </section>
}
function RunStatus({s}:{s:Lab}){
 const current=raw(s)
 const [pack,setPack]=useState(40),[use,setUse]=useState(160),[eco,setEco]=useState(130)
 const range=(consumption:number)=>current?.soc!=null&&pack>0&&consumption>0?fmt(pack*10*current.soc/consumption,1):'—'
 const x=s.totals.NORMAL,y=s.totals.ECO
 const estimate=x.seconds>0&&y.seconds>0&&x.wh>0?(1-(y.wh/y.seconds)/(x.wh/x.seconds))*100:null
 return <div className="analytics">
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><Car/>Virtual EV range</h2><span className="status">Scenario</span></div>
 <div className="inside"><div className="pair result"><div><label>Normal</label><strong>{range(use)} <small>km</small></strong></div><div><label>ECO</label><strong>{range(eco)} <small>km</small></strong></div></div>
 <div className="triple">{([['Pack · kWh',pack,setPack],['Normal · Wh/km',use,setUse],['ECO · Wh/km',eco,setEco]] as const).map(([label,value,set])=><label key={label}>{label}<input type="number" min="1" max="9999" value={value||''} onChange={e=>set(asNum(e.target.value,0,9999))}/></label>)}</div>
 <p>Virtual pack energy × charge fraction ÷ energy per kilometre. Consumption is assumed. The BO motors do not measure vehicle distance.</p>
 </div></section>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><Zap/>Energy comparison</h2></div>
 <div className="inside"><table><thead><tr><th>Mode</th><th>Time</th><th>Energy</th><th>Mean</th></tr></thead><tbody>{Object.entries(s.totals).map(([mode,t])=><tr key={mode}><td>{names(mode)}</td><td>{fmt(t.seconds,0)} s</td><td>{fmt(t.wh*1000,2)} mWh</td><td>{t.seconds?fmt(t.wh*3600/t.seconds,3)+' W':'—'}</td></tr>)}</tbody></table>
 <p>{estimate==null?'Run NORMAL and ECO for at least a second each to compare mean power.':`ECO used ${fmt(Math.abs(estimate),1)}% ${estimate>=0?'less':'more'} mean power in this run. Motor B stops in ECO, so the work delivered changes.`} Disconnected and invalid intervals are excluded.</p></div></section>
 <Chart rows={s.history} kind="tc" label="Temperature" offline={s.stale}/>
 <Chart rows={s.history} label="Motor supply" offline={s.stale}/>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><BrainCircuit/>Thermal advisory</h2><span className="status">Synthetic only</span></div>
 <div className="inside"><h3>{sim(s)?risk(s.current):'Disabled on physical hardware'}</h3><p>{current?.ai?`${current.ai.votes} of 21 trees flag a rising pattern. Cell slope is ${fmt(current.ai.slope,3)} °C/s.`:'Two consecutive valid simulated samples are needed.'}</p>
 <p>The forest uses voltage, current, both temperatures, the temperature gap, cell temperature slope and power. Training uses 80 fictional runs. The table covers 20 separate fictional runs.</p>
 <table><thead><tr><th>Model</th><th>Detected</th><th>Missed</th><th>False alerts</th></tr></thead>
 <tbody>{['forest','rule'].map(k=><tr key={k}><td>{k==='forest'?'Random Forest':'Slope > 0.15 °C/s'}</td><td>{s.report[k].tp}</td><td>{s.report[k].fn}</td><td>{s.report[k].fp}</td></tr>)}</tbody></table>
 <p>These are synthetic sample counts. They cannot establish real thermal runaway prevention. AI cannot switch the motors.</p></div></section>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><BatteryMedium/>Battery estimates</h2></div>
 <div className="inside"><dl>
 <dt>Starting charge</dt><dd>{s.initial!=null?s.initial+'%':'Unknown'}</dd><dt>Discharged</dt><dd>{current?fmt(current.ah*1000,3)+' mAh':'—'}</dd>
 <dt>Energy used</dt><dd>{current?fmt(current.wh,5)+' Wh':'—'}</dd><dt>Runtime at present load</dt><dd>{current&&current.soc!=null&&current.i>.005&&current.state==='RUNNING'?fmt(2.5*current.soc/100/current.i,2)+' h':'—'}</dd>
 <dt>Load bus</dt><dd>{current?fmt(current.bus,3)+' V':'—'}</dd><dt>Shunt drop</dt><dd>{current?fmt(current.shunt_mV,2)+' mV':'—'}</dd><dt>State of health</dt><dd>Unmeasured</dd></dl>
 <p>Simulated charge starts at a declared level and assumes 2.5 Ah. Runtime assumes constant current. A short discharge cannot establish battery health.</p></div></section>
 </div>
}


function Archive({s}:{s:Lab}){
 const [runs,setRuns]=useState<any[]>([]),[id,pick]=useState<number|null>(null),[run,load]=useState<any>(null)
 const [error,setError]=useState('')
 async function refresh(){
   try{const all=await (await fetch('/api/runs')).json();setRuns(all);if(all.length&&!id)pick(all[0].id)}
   catch{setError('Run history could not be opened.')}
 }
 useEffect(()=>{refresh()},[s.id])
 useEffect(()=>{if(!id)return;let live=true;load(null)
   fetch('/api/run/'+id+'.json').then(r=>r.json()).then(r=>{if(live)load(r)}).catch(()=>setError('The selected session is unavailable.'))
   return ()=>{live=false}
 },[id,runs])
 const valid=run?.samples.filter((r:Sample)=>r.valid)||[]
 const peak=(key:'tc'|'i',f=1)=>valid.length?fmt(valid.reduce((v:number,r:Sample)=>Math.max(r[key],v),-Infinity)*f):'—'
 return <div className="archive"><section className="category-card static-card panel runlist"><div className="panelhead"><h2 className="cat-title"><Database/>Saved runs</h2><button className="icon" title="Refresh runs" onClick={refresh}><RefreshCw/></button></div>
 <div className="runbuttons">{runs.map(r=><button key={r.id} className={r.id===id?'chosen':''} onClick={()=>pick(r.id)}><strong>#{r.id} · {r.source==='synthetic'?'Simulation':'Hardware'}</strong><span>{date(r.started)} · {r.n} frames</span></button>)}</div>
 </section>
 <div>{error&&<div className="notice amber">{error}</div>}{run&&<><div className="category-card static-card panel">
 <div className="panelhead"><h2 className="cat-title">Run #{id} · {run.source==='synthetic'?'Synthetic':'Hardware'}</h2>
 <div className="row noPrint"><a className="button" href={'/api/run/'+id+'.csv'} download><Download/>CSV</a><a className="button" href={'/api/run/'+id+'.json'} download>JSON</a>
 <button className="primary" onClick={()=>window.print()}><Printer/>Print / PDF</button></div></div>
 <div className="inside">
 <p>{date(run.started)} · {run.samples.length} frames · {run.samples.length-valid.length} invalid · {run.initial!=null?'Start charge '+run.initial+'%':'Initial charge unknown'}</p>
 <div className="triple result"><div><label>Peak cell temperature</label><strong>{peak('tc')} <small>°C</small></strong></div><div><label>Peak current</label><strong>{peak('i',1000)} <small>mA</small></strong></div><div><label>Energy used</label><strong>{fmt(valid.at(-1)?.wh,5)} <small>Wh</small></strong></div></div>
 <p>{run.source==='synthetic'?'Generated by the virtual ESP32. Figures are illustrative.':'Captured by USB. Review sensor calibration before using these readings.'} Refresh to include new samples.</p>
 </div></div>
 <Chart rows={run.samples.slice(-125)} kind="tc" label="Final temperature window"/>
 <section className="category-card static-card panel events"><div className="panelhead"><h2 className="cat-title">Recorded events</h2></div><div>{run.events.map((e:any,i:number)=><div key={i}><b className="mono">{clock(e.sec)}</b>{e.message}</div>)}</div></section></>}</div></div>
}
function Help(){
 return <><h2 className="cat-title">Using the lab</h2><p>{title}</p>
 <ol><li>In <b>Simulation</b>, press <b>Arm motors</b>. Both wheels turn. Use <b>ECO</b> to stop motor B and check the current.</li>
 <li>Choose <b>Heat rise</b>. At 40 °C the simulated controller drops motor B. At 45 °C the fault latches. Click <b>Restore inputs</b>, then <b>Clear fault</b>. ARM is a separate press.</li>
 <li>Open <b>Pin guide</b> and select a part or wire. Test a disconnection, then choose the correct GPIO to reconnect it. Wires represent logical nets. Module headers are schematic.</li>
 <li>Use <b>Analysis</b> to compare power. Open <b>History</b> to save CSV, JSON or a printable PDF using your browser.</li>
 <li><b>Hardware</b> starts a separate session. Connect a board running the included USB monitor firmware. No commands are sent to the board. Opening the port may reset it.</li></ol>
 <div className="notice amber"><ShieldAlert/>This is an educational model. The orders lack a confirmed DC fuse and holder. The motor startup current, protection pads, LED interface, switch rating and buzzer level need review. Keep the cell disconnected. Use a supervised current-limited bench supply for later checks.</div>
 <p>The simulation uses the report’s example 3.20–4.25 V, 0.35 A and 40/45 °C thresholds. The software does not certify a cell or predict real thermal runaway.</p></>
}
function App(){
 const [s,set]=useState<Lab|null>(null)
 const {tab,go}=useLabPages()
 const [part,choose]=useState('esp'),[net,trace]=useState(''),[dialog,show]=useState(''),[initial,setInitial]=useState(80)
 const [message,say]=useState(''),[lost,offline]=useState(false),[busy,wait]=useState(false)
 const generation=useRef(0),modal=useRef<HTMLDialogElement>(null)
 useEffect(()=>{let alive=true,reading=false
   async function poll(){
    if(reading)return
    reading=true
    const version=generation.current
    try{
      const r=await fetch('/api/state',{signal:AbortSignal.timeout(2500)})
      if(!r.ok)throw Error('Offline')
      const body=await r.json()
      if(alive&&version===generation.current){set(body);offline(false)}
    }catch{if(alive&&version===generation.current)offline(true)}
    finally{reading=false}
   }
   poll();const timer=setInterval(poll,650)
   return ()=>{alive=false;clearInterval(timer)}
 },[])
 useEffect(()=>{if(dialog)modal.current?.showModal();else modal.current?.close()},[dialog])
 useEffect(()=>{if(message){const x=setTimeout(()=>say(''),5500);return ()=>clearTimeout(x)}},[message])
 const act:Command=async(cmd,value)=>{
   if(!s||busy||lost)return false
   generation.current++
   wait(true)
   try{
    const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json','X-BMS':'local'},body:JSON.stringify({cmd,value,id:s.id}),signal:AbortSignal.timeout(5000)})
    const body=await res.json()
    if(!res.ok){say(body.error||'Unable to apply action.');return false}
    set(body);say('');return true
   }catch{say('Connection interrupted. Check the Python launcher.');return false}
   finally{generation.current++;wait(false)}
 }
 const openPart=(id:string,n='')=>{choose(id);trace(n);go(1)}
 const openNet=(n:string)=>{const p=PARTS.find(x=>x.pins.some(pin=>pin[0]===n));if(p)openPart(p.id,n)}
 const virtual=!!s&&sim(s),current=s?raw(s):null
 const source=<div className="preference-pill source-switch" role="group" aria-label="Data source" style={{'--preference-count':2} as React.CSSProperties}>
   <button aria-pressed={virtual} onClick={()=>{if(!virtual)show('switch')}}><Monitor/>Simulation</button>
   <button aria-pressed={!virtual} onClick={()=>{if(virtual)show('switch')}}><Usb/>Hardware</button>
 </div>
 return <StudioShell tab={tab} go={go} description={title}
   badge={lost?'Offline':!s?'':virtual?'Simulation':s.port?'USB':'Hardware'}
   session={s?'Local session #'+s.id+' · '+(virtual?'Educational simulation':'Read-only USB'):'ESP32 BMS Lab'}>
 {!s||lost?<div className="category-grid lab-grid"><section className="category-card static-card panel offline"><Plug/><h2>{lost?'Local server disconnected':'Starting the lab…'}</h2>
 {lost&&<p>Start the Python server with Start-BMS.bat. This page will reconnect automatically.</p>}</section></div>:<>
 <header className="writings-header animate-entry">
   <div>
     <h1 className="writings-subtitle" aria-label={title}>AI-Based Battery Management System<span className="title-detail"> for EV Range Optimization and Thermal Runaway Prevention</span></h1>
     <p className="writings-subtitle writings-subtitle-en">ESP32 CP2102 · 30 pins · 1S · 2500 mAh<span className={s.stale?' warntext source-note':' source-note'}> · {virtual?'Simulated data':s.port?'USB · '+s.port:'No board connected'}</span></p>
   </div>
   <div className="wide-source">{source}</div>
 </header>
 {message&&<div className="toast" role="alert">{message}</div>}
 <div className="category-grid lab-grid">
 {tab>=3&&<div className="compact-source">{source}</div>}
 {tab<3&&<>
 {(s.stale||!s.current?.valid||s.note)&&<div className="notice amber linknote"><AlertTriangle/>{s.note||(!s.stale?s.current?.reason+' · Invalid readings are hidden.':virtual?'USB data interrupted. The virtual controller keeps running locally.':'Waiting for valid hardware data. No simulated readings are shown.')}</div>}
 <Stats s={s} source={source}/>
 {s.wires.length>0&&<div className="notice amber linknote"><Unplug/>Open wires{ s.wires.map(n=><button className="text" key={n} onClick={()=>openNet(n)}>{wireNames[n]}</button>)}<button className="text end" onClick={()=>act('restore')}>Restore all</button></div>}
 </>}
 {tab<2&&<><div className="workgrid"><Circuit s={s} act={act} select={id=>openPart(id)} selected={tab===1?part:''} net={tab===1?net:''} inspect={openNet}/>
 {tab===1?<Pins s={s} id={part} setPart={id=>openPart(id)} net={net} setNet={trace} act={act}/>:virtual?<Control s={s} act={act} reset={()=>{setInitial(s.initial);show('new')}}/>:<Hardware s={s} act={act}/>}</div>
 {tab===0&&<div className="workgrid lower"><Chart rows={s.history} offline={s.stale}/>
 <div className="stack"><section className="category-card static-card panel advisory"><div className="between"><h2 className="cat-title"><BrainCircuit/>Thermal advisory</h2><button className="text" onClick={()=>go(2)}>Analysis <ChevronRight/></button></div>
 <strong>{virtual?risk(s.current):'Hardware · AI off'}</strong><p>{virtual?(current?.ai?`${current.ai.votes} / 21 votes for rapid rise · Synthetic training`:'Waiting for consecutive valid samples.'):'Physical readings are excluded from the demo model.'}</p></section>
 <Events s={s}/></div></div>}
 {tab===1&&<section className="category-card static-card panel mapping"><div className="panelhead"><h2 className="cat-title"><Layers/>Proposed connection list</h2><button onClick={()=>window.print()}><Printer/>Print / PDF</button></div>
 <p>Match GPIO labels on the delivered board. The drawing groups supply and return connections here. Dashed signals need interface checks. No live battery wiring is approved.</p>
 <table><thead><tr><th>Component</th><th>From</th><th>To</th><th>Check</th></tr></thead><tbody>{PARTS.flatMap(p=>p.pins.map(([n,a,b,d],i)=><tr key={p.id+i}><td><button className="text" onClick={()=>{openPart(p.id,n);window.scrollTo(0,0)}}>{p.name}</button></td><td>{a}</td><td>{b}</td><td>{d}</td></tr>))}</tbody></table></section>}</>}
 {tab===2&&<RunStatus s={s}/>}
 {tab===3&&<Archive s={s}/>}
 {tab===4&&<section className="category-card static-card panel help"><Help/></section>}
 </div>
 {tab===1&&<PinBook/>}
 <dialog ref={modal} onCancel={()=>show('')}><button className="icon close" onClick={()=>show('')} aria-label="Close"><X/></button>
 {dialog==='new'?<><h2>Start a new run</h2><p>The existing data stays in History. Both motors will start off.</p>
 <label>Initial charge (%)<input type="number" min="1" max="100" value={initial||''} onChange={e=>setInitial(asNum(e.target.value,0,100))}/></label>
 <button className="primary full" disabled={!initial} onClick={async()=>{if(await act('reset',initial))show('')}}>Start new run</button></>:dialog==='switch'?<>
 <h2>Switch to {virtual?'hardware':'simulation'}?</h2><p>{virtual?'The simulation will stop and the run will stay in History. Choose a USB port to view real readings.':'The serial connection will close. A fresh virtual run will start with both motors off.'}</p>
 <button className="primary full" onClick={async()=>{if(await act('source',virtual?'hardware':'synthetic')){show('');go(0);trace('')}}}>Switch to {virtual?'hardware':'simulation'}</button></>:null}
 </dialog>
 </>}
 </StudioShell>
}
createRoot(document.getElementById('root')!).render(<App/>)


function PinBook(){
 const chapters=[
  ['The virtual circuit','Follow the GPIO labels on the board. The module shapes and terminal locations are schematic.',[]],
  ['Sensors and display','Both I²C modules use GPIO21 and GPIO22. Give each temperature probe its own data line and pull-up.',['ina','oled','cell','air']],
  ['Controller and controls','Use the classic 30-pin ESP32 map. Hardware monitoring leaves the motor outputs off by default.',['esp','buttons','driver']],
  ['Power and indicators','Keep the physical cell disconnected. Confirm the missing protection and interface details before any bench build.',['motors','power','strip','buzz']]
 ] as const
 const staticSvg=diagram.__html.replaceAll(/id="screen(\d)"><\/text>/g,(_:string,j:string)=>'id="book'+j+'">'+['READY','3.95 V','0 mA','29.0 °C'][Number(j)]+'</text>').replaceAll('id="','id="print-').replaceAll('url(#','url(#print-').replaceAll('filter="url(#print-soft)"','')
 return <div className="pinbook">{chapters.map(([heading,intro,ids],i)=><section key={heading}>
 <div className="booktop"><b>BMS LAB  /  ESP32</b><span>PROPOSED PIN GUIDE　·　0{i+1} / 04</span></div>
 <h1>{heading}</h1><p>{intro}</p>
 {!i?<><div className="bookdrawing"><svg className="circuitSvg" viewBox="0 0 1080 594" dangerouslySetInnerHTML={{__html:staticSvg}}/></div>
 <h2>Signal reference</h2>
 <div className="signalgrid">{Object.entries(pinMap).map(([k,n])=><div key={k}><b>GPIO{n}</b> {wireNames[k]}{['led','alarm'].includes(k)?' *':''}</div>)}</div>
 <p>* Reserved signals only. Dashed lines require an interface review. Supply and return details are listed on the following pages. Crossing lines connect only at a marked junction.</p>
 <div className="bookwarn"><b>Simulation only</b> • The source path is incomplete for physical use. A DC fuse and holder are absent from the two orders. Do not connect a loose lithium cell using this illustration.</div>
 <p>{title}</p></>:ids.map(id=>{const p=PARTS.find(a=>a.id===id)!;return <article key={id}><h2>{p.name}<small>{p.part}</small></h2>
 <table><thead><tr><th>From</th><th>To</th><th>Review</th></tr></thead>
 <tbody>{p.pins.map(([,a,b,d],n)=><tr key={n}><td>{a}</td><td>{b}</td><td>{d}</td></tr>)}</tbody></table></article>})}
 {i===3&&<div className="bookwarn">Use a supervised current-limited supply for initial testing. Never induce faults by overheating, overloading or shorting a real cell. See START-HERE.md for technical references.</div>}
 </section>)}</div>
}

