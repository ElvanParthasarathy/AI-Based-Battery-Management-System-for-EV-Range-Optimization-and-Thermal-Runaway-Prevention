import React,{useState,useEffect,useRef,createContext,useContext} from 'react'
import {createRoot} from 'react-dom/client'
import {Zap,Activity,Cpu,History,Play,Pause,RotateCcw,Power,Plug,PlugZap,
  BatteryMedium,Thermometer,Wind,Monitor,Usb,ChevronDown,ChevronRight,ChevronLeft,Plus,Minus,Maximize2,
  SlidersHorizontal,ShieldAlert,AlertTriangle,Info,Download,X,RefreshCw,MoveRight,Square,Leaf,
  FlaskConical,ChartSpline,Printer,Unplug,Cable,BrainCircuit,Car,Layers,MousePointer2,SkipForward,
  Database,CheckCircle,Mail,Briefcase,Code2,MapPin,Bug,Lock,ShieldCheck,ExternalLink} from 'lucide-react'
import {Picker} from './Picker'
import {usePresence} from './motion'
import PARTS from '../connections.js'
import drawCircuit from '../circuit.js'
import {bindChoiceMotion} from './studio/choice-motion.js'
import {StudioShell,useLabPages} from './StudioShell'
import {BrowserLab} from './browserLab'
import {ABOUT_SUITE_TEXT,APP_TEXT,CASES_TEXT,PARTS_TA,SHELL_TEXT,SIGNAL_LABELS,WIRE_NAMES,translateBackendText,type Language} from './i18n'
import './style.css'
const developerAvatar = new URL('./studio/profile.png', import.meta.url).href
const REPO_URL = 'https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention'
function Disclosure({className,label,hint,defaultOpen,children}:{
 className?:string,label:React.ReactNode,hint?:string,defaultOpen?:boolean,children:React.ReactNode
}){
 return <details className={className} open={defaultOpen}>
   <summary>{label}<ChevronDown aria-hidden="true"/>{hint&&<span>{hint}</span>}</summary>
   <div className="fold-content">{children}</div>
 </details>
}


type Sample={seq:number,ms:number,v:number,i:number,w:number,tc:number,ta:number,soc:number|null,ah:number,wh:number,bus:number,shunt_mV:number,
  valid:boolean,state:string,mode:string,warn:boolean,eco:boolean,reason:string,motor_a:boolean,motor_b:boolean,ai:{votes:number,slope:number,trees:number,origin:string}|null}
type HistoryPoint=Pick<Sample,Sig|'seq'|'ms'|'valid'|'state'|'mode'>
type Lab={id:number,source:string,sec:number,total:number,port:string,bad:number,note:string,link:boolean,stale:boolean,
 current:Sample|null,local:Sample|null,history:HistoryPoint[],events:{sec:number,message:string}[],speed:number,paused:boolean,initial:number,
 scenario:string,ready:boolean,wires:string[],nets:string[],load:number,totals:Record<string,{seconds:number,wh:number}>,report:any,preview?:boolean}
type Command=(cmd:string,value?:any)=>Promise<boolean>
const LangCtx=createContext<Language>('en')
const useLang=()=>useContext(LangCtx)
const diagram={__html:drawCircuit()}
const pinMap:Record<string,number>={sda:21,scl:22,cell:14,air:13,a:25,b:26,stby:27,arm:32,eco:33,led:18,alarm:23}
const fmt=(v:any,n=2)=>Number.isFinite(v)?v.toFixed(n):'—'
const clock=(t:number)=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t%60)].map(x=>String(x).padStart(2,'0')).join(':')
const raw=(s:Lab)=>s.current?.valid?s.current:null
const sim=(s:Lab)=>s.source==='synthetic'
const date=(t:string,lang:Language)=>new Date(t).toLocaleString(lang==='ta'?'ta-IN':'en-IN',{dateStyle:'medium',timeStyle:'short'})
const asNum=(value:string,min:number,max:number)=>Math.min(max,Math.max(min,Number(value)||min))
const stateLabel=(s:string,lang:Language)=>{
  const map=APP_TEXT[lang].states as Record<string,string>
  return map[s]||(s?s[0]+s.slice(1).toLowerCase():'')
}
const risk=(r:Sample|null,lang:Language)=>{
  const k=APP_TEXT[lang].risk
  return !r?k.unavailable:r.state==='FAULT'?k.faultLatched:!r.valid?k.unavailable:r.warn?k.tempWarning:!r.ai?k.collecting:r.ai.votes>r.ai.trees/2?k.rapidRise:k.stableTrend
}
const getPartCopy=(p:typeof PARTS[number],lang:Language)=>{
  const ta=lang==='ta'?PARTS_TA[p.id]:undefined
  return {
    name:ta?.name||p.name,
    part:ta?.part||p.part,
    intro:ta?.intro||p.intro,
    pins:p.pins.map(([n,a,b,d],idx):[string,string,string,string]=>ta?.pins[idx]?[n,...ta.pins[idx]]:[n,a,b,d])
  }
}

function Stats({s}:{s:Lab}){
 const lang=useLang(),sig=SIGNAL_LABELS[lang],r=raw(s)
 const stats=[
 [BatteryMedium,sig.soc.name,fmt(r?.soc,1),sig.soc.unit,'mint'],
 [Zap,sig.v.name,fmt(r?.v,3),sig.v.unit,'blue'],
 [Activity,sig.i.name,r?fmt(1000*r.i,0):'—',sig.i.unit,'purple'],
 [Power,sig.w.name,fmt(r?.w,3),sig.w.unit,'yellow'],
 [Thermometer,sig.tc.name,fmt(r?.tc,1),sig.tc.unit,'orange'],
 [Wind,sig.ta.name,fmt(r?.ta,1),sig.ta.unit,'teal']
 ] as const
 return <div className="category-card static-card readings"><div className="stats">{stats.map(([Icon,key,num,unit,tone],i)=><div className="metric" key={key}>
   <span><Icon size={16} className={tone}/>{key}</span>
   <strong>{num} <small>{unit}</small></strong>
   {!i&&<div className="chargebar" style={{visibility:r?.soc==null?'hidden':'visible'}}><i style={{width:(r?.soc??0)+'%'}}/></div>}
 </div>)}</div></div>
}

const signalColors={i:[1000,'#128867'],tc:[1,'#e4723a'],ta:[1,'#3984d3'],v:[1,'#4382d8'],w:[1,'#9760be'],soc:[1,'#159b78']} as const
type Sig=keyof typeof signalColors
function Chart({rows,kind='i',label,offline=false}:{rows:HistoryPoint[],kind?:Sig,label?:string,offline?:boolean}){
 const lang=useLang(),t=APP_TEXT[lang],sig=SIGNAL_LABELS[lang]
 const heading=label||t.liveReadings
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
 const title=label&&kind!==key?sig[key].name:heading
 const showLimits=key==='tc'&&rows.some(row=>row.soc!=null)
 const p=projectCopy[lang]
 const defs:Sig[]=key==='tc'?['tc','ta']:[key]
 const xEnd=(rows.at(-1)?.ms??0)/1000
 const start=Math.max(0,xEnd-60),end=Math.max(60,xEnd)
 const data=rows.filter(d=>d.ms/1000>=start)
 const factor=signalColors[key][0]
 const values=data.flatMap(r=>defs.map(k=>r.valid&&r[k]!=null?r[k]!*factor:NaN)).filter(Number.isFinite)
 const min=Math.min(...values),max=Math.max(...values)
 const low=!values.length?0:key==='i'||key==='w'?0:key==='tc'?Math.min(20,Math.floor(min/5)*5):Math.floor(min*10-1)/10
 const high=!values.length?1:key==='i'?Math.max(400,Math.ceil(max/100)*100):key==='w'?Math.max(1.5,Math.ceil(max*2)/2):key==='tc'?Math.max(50,Math.ceil(max/5)*5):Math.ceil(max*10+1)/10
 const divisions=key==='tc'&&high-low===30?6:4
 const left=43, right=width-25, top=12, bottom=height-26
 const ticks=width<400 || (width<580 && end>=1000)?3:6
 const x=(ms:number)=>left+((ms/1000-start)/(end-start))*(right-left)
 const y=(v:number)=>bottom-((v-low)/(high-low))*(bottom-top)
 const near=hover==null?null:data.reduce<HistoryPoint|null>((a,b)=>!a||Math.abs(x(b.ms)-hover)<Math.abs(x(a.ms)-hover)?b:a,null)
 const last=near||data.at(-1)
 return <section className="category-card static-card panel chart">
  <div className="panelhead"><h2 className="cat-title"><ChartSpline/>{title}</h2><Picker label={t.metricAria(heading)} value={key} onChange={value=>select(value as Sig)}
    options={(['i','tc','v','w','soc'] as Sig[]).map(k=>({value:k,label:sig[k].name+' ('+sig[k].unit+')'}))}/></div>
  <div className="chartlegend">{defs.map(k=><span key={k}><i style={{background:signalColors[k][1]}}/>{sig[k].name} <b>{last?.valid&&last[k]!=null&&(!offline||near)?fmt(last[k]!*factor,key==='i'?0:key==='tc'?1:3):'—'} {sig[k].unit}</b></span>)}<em>{near?clock(near.ms/1000):offline?t.historyOnly:t.window60s}</em></div>
  <div className="plot"><svg ref={plot} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t.overTimeAria(title)} onPointerMove={e=>{const b=e.currentTarget.getBoundingClientRect();focus((e.clientX-b.left)*width/b.width)}} onPointerLeave={()=>focus(null)}>
    {Array.from({length:divisions+1},(_,j)=>{
      const value=high-(high-low)*j/divisions
      return <g key={j}><path className="grid" d={`M${left} ${y(value)}H${right}`}/><text x={left-8} y={y(value)+4} textAnchor="end">{fmt(value,high-low<1?2:high-low<8?1:0)}</text></g>
    })}
    {Array.from({length:ticks+1},(_,j)=><text key={j} textAnchor="middle" x={left+(right-left)*j/ticks} y={height-5}>{Math.round(start+j*60/ticks)}{lang==='ta'?'வி':'s'}</text>)}
    {showLimits&&[40,45].map(temp=><path key={temp} d={'M'+left+' '+y(temp)+'H'+right}
       stroke={temp===40?'#c1841d':'#d2514a'} strokeWidth="1.4" strokeDasharray="6 4"/>)}
    {defs.map(k=>{
     let prev:HistoryPoint|null=null,path=''
     for(const r of data){
      if(!r.valid||r[k]==null){prev=null;continue}
      path+=(prev&&r.seq===prev.seq+1&&r.ms-prev.ms<2000?'L':'M')+x(r.ms)+' '+y(r[k]!*factor)
      prev=r
     }
     return <g key={k}><path d={path} fill="none" stroke={signalColors[k][1]} vectorEffect="non-scaling-stroke" strokeWidth="2.4"/>
      {last?.valid&&last[k]!=null&&<circle cx={x(last.ms)} cy={y(last[k]!*factor)} r="4" fill={signalColors[k][1]}/>}</g>})}
    {near&&<path stroke="currentColor" strokeDasharray="3 4" d={`M${x(near.ms)} ${top}V${bottom}`}/>}
  </svg>{!values.length&&<span className="noData">{t.waitingValid}</span>}</div>
  {showLimits&&<div className="temp-limits"><span>{p.band}</span><span>{p.warn} · 40 °C</span><span>{p.stop} · 45 °C</span></div>}
 </section>
}

function Circuit({s,select,selected,net,inspect,act}:{act:Command,s:Lab,select:(id:string)=>void,selected:string,net:string,inspect:(id:string)=>void}){
 const lang=useLang(),t=APP_TEXT[lang]
 const [zoom,setZoom]=useState(1)
 const [offset,pan]=useState({x:0,y:0})
 const [expanded,expand]=useState(false)
 const frame=useRef<HTMLDialogElement>(null)
 const drag=useRef<{pointer:number,x:number,y:number,ox:number,oy:number,scale:number,moved:boolean}|null>(null)
 const suppress=useRef(false)
 const limit=(value:number,max:number)=>Math.min(max,Math.max(-max,value))
 const x=limit(offset.x,540*(1-1/zoom)),y=limit(offset.y,297*(1-1/zoom))
 function fit(){setZoom(1);pan({x:0,y:0})}
 function adjust(z:number){pan({x:limit(x,540*(1-1/z)),y:limit(y,297*(1-1/z))});setZoom(z)}
 React.useLayoutEffect(()=>{
   if(expanded)frame.current?.showModal()
   else frame.current?.close()
 },[expanded])
 function move(e:React.PointerEvent<SVGSVGElement>){
   const d=drag.current
   if(!d||d.pointer!==e.pointerId)return
   const dx=e.clientX-d.x,dy=e.clientY-d.y
   if(!d.moved&&Math.hypot(dx,dy)<5)return
   if(!d.moved){d.moved=true;suppress.current=true;e.currentTarget.setPointerCapture(e.pointerId)}
   pan({x:d.ox-dx/d.scale,y:d.oy-dy/d.scale})
 }
 const svg=useRef<SVGSVGElement>(null)
 const hit=(el:Element)=>{
   if(expanded&&el.closest('[data-part], [data-net]'))expand(false)
   const btn=el.closest('[data-press]')?.getAttribute('data-press')
   if(btn&&sim(s)&&!selected){if(btn==='switch')act('wire','plus');else act(btn);return}
   const p=el.closest('[data-part]')?.getAttribute('data-part'),n=el.closest('.trace,.pin[data-net]')?.getAttribute('data-net')
   if(n)inspect(n);else if(p)select(p)
 }
  const wiresKey=s.wires.join(',')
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
   const active=net?[net]:selected==='esp'?[]:group?.pins.map(x=>x[0]).filter(Boolean)||[]
   root.querySelectorAll<SVGElement>('[data-net]').forEach(el=>{
      const n=el.dataset.net!
      el.classList.toggle('broken',!lit(n))
      el.classList.toggle('dim',active.length>0&&!active.includes(n))
      el.classList.toggle('highlight',!!selected&&active.includes(n))
      el.classList.toggle('flowing',!!local&&local.valid&&!s.paused&&lit(n)&&(n==='ma'?local.motor_a:n==='mb'?local.motor_b:local.motor_a||local.motor_b))
   })
   root.querySelectorAll<SVGElement>('[data-part]').forEach(el=>el.classList.toggle('selected',selected===el.dataset.part))
 },[s.id,s.local?.seq,s.local?.valid,s.local?.state,s.local?.mode,s.paused,wiresKey,net,selected,expanded])
 const toolbar=<div className="panelhead">
   <h2 className="cat-title"><Cpu/>{t.circuitView}</h2>
   <div className="row tight">
     <button className="icon" title={t.zoomOut} disabled={zoom<=1} aria-label={t.zoomOut} onClick={()=>adjust(zoom-.25)}><Minus/></button>
     <button className="resetZoom fit-circuit" title={t.fitCircuit} aria-label={t.fitCircuit} onClick={fit}>{Math.round(zoom*100)}%</button>
     <button className="icon" title={t.zoomIn} disabled={zoom>=3} aria-label={t.zoomIn} onClick={()=>adjust(zoom+.25)}><Plus/></button>
     <button className="icon expand" title={expanded?t.close:t.expandCircuit} aria-label={expanded?t.close:t.expandCircuit} onClick={()=>expand(!expanded)}>{expanded?<X/>:<Maximize2/>}</button>
   </div>
 </div>
 const board=<div className={'board'+(zoom>1?' zoomed':'')}>
   <svg ref={svg} viewBox={[540+x-540/zoom,297+y-297/zoom,1080/zoom,594/zoom].join(' ')} className="circuitSvg"
     tabIndex={zoom>1?0:undefined} aria-label={t.diagramAria}
     onPointerDown={e=>{
       suppress.current=false
       if(!e.isPrimary||e.button||zoom===1)return
       const scale=e.currentTarget.getScreenCTM()?.a??1
       drag.current={pointer:e.pointerId,x:e.clientX,y:e.clientY,ox:x,oy:y,scale,moved:false}
     }}
     onPointerMove={move} onPointerUp={()=>{drag.current=null}} onPointerCancel={()=>{drag.current=null}}
     onClick={e=>{if(!suppress.current||e.detail===0)hit(e.target as Element);suppress.current=false}}
     onKeyDown={e=>{
       if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(e.target as Element)}
       if(zoom>1&&e.key.startsWith('Arrow')){
         e.preventDefault()
         pan({x:x+(e.key==='ArrowLeft'?-40:e.key==='ArrowRight'?40:0),y:y+(e.key==='ArrowUp'?-40:e.key==='ArrowDown'?40:0)})
       }
     }} dangerouslySetInnerHTML={diagram}/>
 </div>
 const guide=<Disclosure className="wire-key" label={t.wireKey} hint={zoom>1?t.dragDiagram:t.selectDiagram}>
   <div className="legend">{t.legendItems.map(([c,n])=><span key={n}><i style={{background:c}}/>{n}</span>)}<span><i className="dashed"/>{t.checkFirst}</span></div>
   <div className="footnote"><MousePointer2/>{sim(s)&&!selected?t.footnoteSim:t.footnoteSelected}</div>
 </Disclosure>
 return <section className="category-card static-card panel circuit">
   {!expanded&&<>{toolbar}{board}</>}{guide}
   {expanded&&<dialog className="circuit-dialog" aria-label={t.circuitView} ref={frame} onCancel={()=>expand(false)}>
     {toolbar}{board}
   </dialog>}
 </section>
}


function Choices({children,label,kind}:{children:React.ReactNode,label:string,kind:string}){
 const group=useRef<HTMLDivElement>(null)
 const count=React.Children.count(children)||2
 React.useLayoutEffect(()=>bindChoiceMotion(group.current),[])
 return <div ref={group} className={'preference-pill '+kind} role="group" aria-label={label}
   style={{'--preference-count':count} as React.CSSProperties}>{children}</div>
}

// Keep the thumb under the pointer, independently of the simulator's polling clock.
// A gesture writes one load change, including when released outside the track.
function LoadSlider({value,act}:{value:number,act:Command}){
 const t=APP_TEXT[useLang()]
 const [draft,setDraft]=useState<number|null>(null)
 const pending=useRef(0), holding=useRef(false), sent=useRef<number|null>(null)
 const displayed=draft??value
 const commit=async(next:number)=>{
   const revision=++pending.current
   setDraft(next)
   if(next!==value || sent.current!==null){
     sent.current=next
     await act('load',next)
   }
   if(pending.current===revision){sent.current=null;setDraft(null)}
 }
 return <div className="load-slider">
   <label className="between" htmlFor="motor-load">{t.motorDrag}<output htmlFor="motor-load">{displayed}%</output></label>
   <input type="range" id="motor-load" min="0" max="100" step="1" value={displayed}
     aria-label={t.motorDrag} aria-valuetext={displayed+'%'}
     style={{'--fill':displayed+'%'} as React.CSSProperties}
     onPointerDown={e=>{
       if(!e.isPrimary||e.button!==0)return
       pending.current++;holding.current=true
       e.currentTarget.setPointerCapture(e.pointerId)
     }}
     onChange={e=>{
       const next=e.currentTarget.valueAsNumber
       if(holding.current)setDraft(next)
       else void commit(next)
     }}
     onPointerUp={e=>{if(holding.current&&e.isPrimary){holding.current=false;void commit(e.currentTarget.valueAsNumber)}}}
     onPointerCancel={()=>{holding.current=false;setDraft(null)}}
     onLostPointerCapture={()=>{if(holding.current){holding.current=false;setDraft(null)}}}
   />
 </div>
}

function Control({s,act,reset}:{s:Lab,act:Command,reset:()=>void}){
 const lang=useLang(),t=APP_TEXT[lang],cases=CASES_TEXT[lang]
 const l=s.local!,run=l.state==='RUNNING',fault=l.state==='FAULT'
 const problem=s.scenario!=='normal'||s.load!==50
 const canChoose=run&&!l.warn&&!s.wires.includes('eco')
 const [pending,setPending]=useState<boolean|null>(null)
 const desired=canChoose?(pending??l.eco):l.eco
 const change=useRef(0)
 async function requestMode(next:boolean){
   if(desired===next||!canChoose)return
   const revision=++change.current
   setPending(next)
   await act('mode',next?'ECO':'NORMAL')
   if(change.current===revision)setPending(null)
 }
 const desc=fault&&l.reason==='Low voltage'&&!problem&&!s.wires.length&&!s.ready?projectCopy[lang].weak:fault?(!s.ready?t.descRestoreInputs:t.descClearLatch):l.warn?t.descHeatWarn:
   run&&s.wires.some(n=>['a','b','ma','mb','stby','vm'].includes(n))?t.descMotorPathOpen:
   run?(l.eco?t.descMotorAOnly:t.descBothMotors):!s.ready?t.restoreBeforeStart:t.descPressArm
 return <section className="category-card static-card panel control">
   <div className="drive-controls">
     <div className="panelhead">
       <h2 className="cat-title"><SlidersHorizontal/>{t.benchControls}</h2>
       <span className={'status '+(fault?'red':l.warn?'amber':run?'green':'')}><i/>{fault?t.fault:l.warn?t.warning:run?stateLabel(l.mode,lang):stateLabel(l.state,lang)}</span>
     </div>
     <div className="motor-actions">
       <button className={(run?'stop':'primary')+' full'} id="arm" disabled={s.wires.includes('arm')||(!run&&!s.ready)} onClick={()=>act('arm')}>
         {run?<Square/>:fault?<RefreshCw/>:<Power/>}{fault?t.clearFault:run?t.stop:t.armMotors}
       </button>
       <p role="status" className={'message '+(fault?'warntext':'')}>{fault&&<b>{translateBackendText(l.reason,lang)}. </b>}{desc}{s.paused&&' '+t.timePaused}</p>
       <Choices label={t.thMode} kind="motor-mode">
         <button id="normal" disabled={!canChoose} aria-pressed={!desired} onClick={()=>requestMode(false)}>{t.normal}</button>
         <button id="eco" disabled={!canChoose} aria-pressed={desired} onClick={()=>requestMode(true)}><Leaf/>{t.eco}</button>
       </Choices>
     </div>
     <LoadSlider value={s.load} act={act} key={s.id}/>
     <div className="playbar">
       <button className="icon" aria-label={s.paused?t.resumeTime:t.pauseTime} title={s.paused?t.resumeTime:t.pauseTime} onClick={()=>act('pause')}>{s.paused?<Play/>:<Pause/>}</button>
       <b className="mono">{clock(s.sec)}</b>
       <Picker label={t.simSpeed} value={String(s.speed)} onChange={v=>act('speed',Number(v))}
         options={[1,5,20,60].map(n=>({value:String(n),label:n+'×'}))}/>
       {s.paused&&<button className="icon" aria-label={t.advanceSec} title={t.advanceSec} onClick={()=>act('step')}><SkipForward/></button>}
       <button className="icon" title={t.newRun} aria-label={t.newRun} onClick={reset}><RotateCcw/></button>
     </div>
   </div>
   <div className="test-tools">
     <Disclosure className="tests" label={<><FlaskConical/>{t.faultTests}</>}>
       <div className="test-options">
         <Picker className="full" label={t.allFaultTests} value={s.scenario} onChange={v=>act('fault',v)}
           options={Object.entries(cases).map(([id,label])=>({value:id,label:id==='normal'?t.noFault:label,
             disabled:(id==='over'||id==='stall')&&!(l.motor_a||l.motor_b)}))}/>
         <button className="full" onClick={()=>act('wire','usb')}>{s.link?<Unplug/>:<Plug/>}{s.link?t.unplugUsb:t.restoreUsb}</button>
       </div>
     </Disclosure>
     <button className="text warntext emergency" disabled={fault} onClick={()=>act('fault','stop')}><ShieldAlert/>{t.emergencyStop}</button>
   </div>
   {problem&&<div className="recovery" data-fault={s.scenario!=='normal'}><span>{s.scenario!=='normal'?cases[s.scenario]:t.motorDrag}</span>
     <button onClick={()=>act('restore')}><RotateCcw/>{t.restoreInputs}</button></div>}
 </section>
}



function Hardware({s,act}:{s:Lab,act:Command}){
 const lang=useLang(),t=APP_TEXT[lang]
 const [list,ports]=useState<any[]>([]),[port,pick]=useState('')
 const [autoUsb,setAutoUsb]=useState(()=>localStorage.getItem('bms-hw-auto')!=='0')
 const skipAuto=useRef('')
 const connecting=useRef(false)
 const toggleAuto=(next:boolean)=>{
   setAutoUsb(next)
   localStorage.setItem('bms-hw-auto',next?'1':'0')
   if(next) skipAuto.current=''
 }
 const scan=()=>{
   fetch('/api/ports').then(r=>r.json()).then(p=>{
     ports(p)
     if(skipAuto.current && !p.some((a:any)=>a.port===skipAuto.current)) skipAuto.current=''
     const usb=p.filter((a:any)=>a.usb)
     const preferred=p.find((a:any)=>a.port===s.port)?.port || usb[0]?.port || ''
     pick(cur=>s.port ? preferred : (cur && p.some((a:any)=>a.port===cur) ? cur : preferred))
     if(autoUsb && !s.port && !connecting.current && usb.length>=1){
       const candidate=usb[0].port
       if(candidate && candidate!==skipAuto.current){
         connecting.current=true
         void act('connect',candidate).finally(()=>{connecting.current=false})
       }
     }
   }).catch(()=>ports([]))
 }
 useEffect(()=>{
   scan()
   if(s.port) return
   const timer=window.setInterval(scan,1500)
   return ()=>window.clearInterval(timer)
 },[s.port,autoUsb])
 const usbDetected=Boolean(s.port||list.some((a:any)=>a.usb))
 const linkOpen=Boolean(s.port&&s.link)
 const framesLive=Boolean(s.port&&!s.stale&&s.total>0)
 const steps:[string,boolean][]=[
   [t.stepUsbDetect,usbDetected],
   [t.stepSerialOpen,linkOpen],
   [t.stepTelemetry,framesLive]
 ]
 return <section className="category-card static-card panel control">
 <div className="panelhead"><h2 className="cat-title"><Usb/>{t.usbMonitor}</h2><span className={'status '+(!s.stale?'green':'')}><i/>{s.port?s.stale?t.waiting:t.live:t.offline}</span></div>
 <div className="inside hardware">
 <div className="between hw-head">
   <label htmlFor="choose-port">{t.serialPortLabel}</label>
   {!s.port&&<span className="subtle">{t.autoScanning}</span>}
 </div>
 <div className="row"><Picker className="port" id="choose-port" label={t.serialPortLabel} disabled={!!s.port||!list.length}
   value={port} onChange={pick} options={[{value:'',label:list.length?t.selectPort:t.noPorts},
   ...list.map(p=>({value:p.port,label:p.port+' · '+(p.label||p.name)}))]}/>
 <button title={t.refreshPorts} aria-label={t.refreshPorts} onClick={scan}><RefreshCw/></button></div>
 <button className="primary full connect" disabled={!port&&!s.port} onClick={()=>{
   if(s.port){ skipAuto.current=s.port; void act('disconnect',s.port) }
   else { skipAuto.current=''; void act('connect',port) }
 }}><PlugZap/>{s.port?t.disconnectPort(s.port):t.connectBoard}</button>
 <label className="hw-auto">
   <input type="checkbox" checked={autoUsb} onChange={e=>toggleAuto(e.target.checked)}/>
   <span>{t.autoConnectUsb}</span>
 </label>
 <ul className="hw-steps" aria-label={t.hwGuideTitle}>
   {steps.map(([label,done])=><li key={label} className={done?'done':''}>
     <CheckCircle aria-hidden="true"/><span>{label}</span>
   </li>)}
 </ul>
 <p>{translateBackendText(s.note,lang)||(!s.port?t.hwNoteConnect:s.stale?t.hwNoteStale:t.hwNoteLive)}</p>
 <div className="notice"><Info/>{t.hwReadOnlyNotice}</div>
 <dl><dt>{t.controller}</dt><dd>{s.current?.state?stateLabel(s.current.state,lang):'—'}</dd><dt>{t.motorCommand}</dt><dd>{s.current?.mode?stateLabel(s.current.mode,lang):'—'}</dd><dt>{t.acceptedFrames}</dt><dd>{s.total}</dd><dt>{t.rejectedLines}</dt><dd>{s.bad}</dd></dl>
 <p>{s.current?.reason?translateBackendText(s.current.reason,lang):t.hwReasonFallback}</p>
 <Disclosure className="hw-guide" defaultOpen={!s.port} label={<><Cable aria-hidden="true"/>{t.hwGuideTitle}</>} hint={t.hwGuideHint}>
   <ol className="hw-guide-list">{t.hwGuideSteps.map((step,i)=><li key={i}>{step}</li>)}</ol>
   <p className="footnote">{t.hwPinSummary}</p>
 </Disclosure>
 </div></section>
}

const PinCard=React.memo(function PinCard({s,act,pin,index,expanded,toggle}:{
 s:Lab,act:Command,pin:[string,string,string,string],index:number,expanded:boolean,toggle:()=>void
}){
 const lang=useLang(),t=APP_TEXT[lang],wireNames=WIRE_NAMES[lang]
 const [net,from,to,note]=pin
 const [body,visible]=usePresence(expanded)
 const [trial,tryPin]=useState(''),[mistake,tell]=useState(false)
 const cut=s.wires.includes(net),gpio=pinMap[net],interactive=sim(s)&&s.nets.includes(net)
 const detailsId='pin-details-'+index, pickerId=expanded?'test-pin':undefined
 useEffect(()=>{tryPin('');tell(false)},[cut,visible])
 function changeWire(){
   if(cut&&gpio&&Number(trial)!==gpio){tell(true);return}
   tell(false)
   void act('wire',net)
 }
 return <div className={'pin-row panel'+(expanded?' chosen':'')+(cut?' cut':'')}>
   <button className="connection" onClick={toggle} aria-expanded={expanded} aria-controls={visible?detailsId:undefined}>
     <span>{from}</span>{cut?<Unplug aria-label={t.openWires}/>:<MoveRight aria-hidden="true"/>}<span>{to}</span><ChevronDown aria-hidden="true"/>
   </button>
   {visible&&<div className="pin-body" ref={body} id={detailsId} aria-hidden={!expanded}>
     <div className="pin-inner">
       <p>{note}</p>
       {interactive&&<div className="wireaction">
         {cut&&gpio&&<div className="row"><label htmlFor={pickerId}>{t.reconnectTo}</label>
           <Picker id={pickerId} label={t.reconnectTo} value={trial} onChange={v=>{tryPin(v);tell(false)}}
             options={[{value:'',label:t.chooseGpio},...Object.values(pinMap).sort((a,b)=>a-b).map(k=>({value:String(k),label:'GPIO'+k}))]}/>
         </div>}
         {mistake&&<p className="warntext" role="alert">{t.wrongConnection(wireNames[net],gpio)}</p>}
         <button className="full" onClick={changeWire}>{cut?<Plug/>:<Unplug/>}{cut?t.reconnect:t.disconnect} {wireNames[net]}</button>
       </div>}
     </div>
   </div>}
 </div>
},(prev,next)=>prev.index===next.index && prev.expanded===next.expanded && prev.pin===next.pin && prev.s.source===next.s.source && prev.s.wires.includes(prev.pin[0])===next.s.wires.includes(next.pin[0]) && prev.s.nets.includes(prev.pin[0])===next.s.nets.includes(next.pin[0]))

function Pins({s,act,id,setPart,net,row,onSelect}:{s:Lab,act:Command,id:string,setPart:(id:string)=>void,net:string,row:number,onSelect:(net:string,row:number)=>void}){
 const lang=useLang(),t=APP_TEXT[lang]
 const rawPart=PARTS.find(p=>p.id===id)||PARTS[0],index=PARTS.indexOf(rawPart),p=getPartCopy(rawPart,lang)
 // A wire can appear in several rows, including the resistor notes.
 const active=row>=0?row:net?p.pins.findIndex(pin=>pin[0]===net):-1
 return <section className="pins" id="pin-inspector">
   <div className="category-card static-card panel component-card">
     <div className="panelhead"><h2 className="cat-title"><Cable/>{t.component}</h2>
       <span className="subtle">{index+1} / {PARTS.length}</span>
     </div>
     <div className="component-row">
       <button aria-label={t.prevPart} className="icon" disabled={!index} onClick={()=>setPart(PARTS[index-1].id)}><ChevronLeft/></button>
       <Picker label={t.component} value={rawPart.id} onChange={setPart}
         options={PARTS.map(x=>({value:x.id,label:getPartCopy(x,lang).name}))}/>
       <button aria-label={t.nextPart} className="icon" disabled={index===PARTS.length-1} onClick={()=>setPart(PARTS[index+1].id)}><ChevronRight/></button>
     </div>
     <div className="part-info"><h3>{p.part}</h3><p>{p.intro}</p></div>
     {rawPart.hold&&<div className="notice amber"><AlertTriangle/>{t.simOnlyWarn}</div>}
   </div>
   <div className="pinlist">
     {p.pins.map((pin,i)=><PinCard key={id+'-'+i} s={s} act={act} pin={pin} index={i}
       expanded={i===active} toggle={()=>i===active?onSelect('',-1):onSelect(pin[0],i)}/>)}
   </div>
   <p className="hint">{sim(s)?t.pinHintSim:t.pinHintHw}</p>
 </section>
}



function Events({s}:{s:Lab}){
 const lang=useLang(),t=APP_TEXT[lang]
 return <section className="category-card static-card panel events"><div className="panelhead"><h2 className="cat-title"><History/>{t.runEvents}</h2><span className="subtle">#{s.id}</span></div>
 <div>{s.events.map((item,i)=><div key={i}><span className="mono">{clock(item.sec)}</span>{translateBackendText(item.message,lang)}</div>)}</div>
 </section>
}
type Check = {
 normal:number|null,eco:number|null,alert:number|null,limited:number|null,cutoff:number|null,
 reduced:boolean,latched:boolean,restart:boolean,passed:boolean
}
const projectCopy={
 en:{
  check:'Project check',run:'Run simulation check',again:'Run again',busy:'Testing…',
  intro:'Compare both modes for 10 seconds each, then simulate a rising cell temperature. This runs separately from your session.',
  pass:'Check passed',fail:'Check incomplete',missing:'Not observed',error:'Could not run the check. Restart the lab and try again.',
  load:'Average power',ai:'AI flagged a rise',limited:'Motor B stopped',cutoff:'Both motors stopped',
  locked:'Restoring inputs left both motors off. Clearing the fault and starting again worked.',
  timeline:'Time from the start of simulated heating',seconds:'s',
  trip:'Trip length · km',none:'Enter positive values to compare modes.',
  missingRange:'Range needs a valid simulated charge reading.',hwRange:'Range is unavailable without a verified charge reading.',
  both:'Both modes cover this trip.',equal:'Both modes use the same energy.',
  farther:(name:string,km:string)=>name+' adds '+km+' km of estimated range.',
  only:(name:string)=>'Only '+name+' covers this trip in the model.',
  short:(km:string)=>'Neither mode covers this trip. The best estimate falls short by '+km+' km.',
  tripLabel:(km:number)=>km+' km trip',reset:'Reset values',
  hwPower:'The USB monitor reports sensor values. The example mode comparison runs in Simulation.',
  band:'Simulation limits',warn:'Limit B',stop:'Stop',weak:'Start a new run with more charge.'
 },
 ta:{
  check:'திட்டச் சோதனை',run:'உருவகச் சோதனையை இயக்கு',again:'மீண்டும் இயக்கு',busy:'சோதிக்கிறது…',
  intro:'இரு முறைகளையும் தலா 10 வினாடிகள் ஒப்பிட்டு, மின்கல வெப்ப உயர்வைச் சோதிக்கலாம். இது நடப்பு ஓட்டத்தை மாற்றாது.',
  pass:'சோதனை வெற்றி',fail:'சோதனை முழுமையடையவில்லை',missing:'காணவில்லை',error:'சோதனையை இயக்க முடியவில்லை. ஆய்வகத்தை மீண்டும் தொடங்கவும்.',
  load:'சராசரி மின்திறன்',ai:'வெப்ப உயர்வைச் செயற்கை நுண்ணறிவு கண்டது',limited:'மோட்டார் B நின்றது',cutoff:'இரு மோட்டார்களும் நின்றன',
  locked:'உள்ளீடுகளை மீட்டதும் மோட்டார்கள் இயங்கவில்லை. கோளாறை நீக்கி மீண்டும் தொடங்கியதும் இயங்கின.',
  timeline:'வெப்பம் உயரத் தொடங்கியதிலிருந்து கடந்த நேரம்',seconds:'வி',
  trip:'பயணத் தொலைவு · கி.மீ.',none:'ஒப்பிட, பூச்சியத்தை விடப் பெரிய மதிப்புகளை இடவும்.',
  missingRange:'தொலைவைக் கணிக்கச் சரியான உருவக மின்னூட்ட அளவு தேவை.',hwRange:'உறுதியான மின்னூட்ட அளவு இல்லாததால் தொலைவைக் கணிக்க முடியாது.',
  both:'இரு முறைகளிலும் இலக்கை அடையலாம்.',equal:'இரு முறைகளுக்கும் ஒரே அளவு ஆற்றல் தேவை.',
  farther:(name:string,km:string)=>name+' முறையில் மேலும் '+km+' கி.மீ. செல்லலாம்.',
  only:(name:string)=>name+' முறையில் மட்டுமே இந்தப் பயணத்தை முடிக்கலாம்.',
  short:(km:string)=>'இரு முறைகளிலும் இலக்கை அடைய முடியாது. இன்னும் '+km+' கி.மீ. தேவை.',
  tripLabel:(km:number)=>km+' கி.மீ. பயணம்',reset:'மதிப்புகளை மீட்டமை',
  hwPower:'USB இணைப்பு உணரிகளின் அளவுகளைக் காட்டும். முறைகளை ஒப்பிட உருவகத்தைப் பயன்படுத்தவும்.',
  band:'உருவக வரம்புகள்',warn:'B நிறுத்தம்',stop:'நிறுத்தம்',weak:'கூடுதல் மின்னூட்டத்துடன் புதிய ஓட்டத்தைத் தொடங்கவும்.'
 }
}
function ProjectCheck({browserLab}:{browserLab:BrowserLab|null}){
 const lang=useLang(),p=projectCopy[lang],t=APP_TEXT[lang]
 const [result,setResult]=useState<Check|null>(null),[pending,setPending]=useState(false),[failed,fail]=useState(false)
 async function run(){
   setPending(true);fail(false);setResult(null)
   try{
     if(browserLab){setResult(browserLab.projectCheck());return}
     const response=await fetch('/api/project-check',{signal:AbortSignal.timeout(5000)})
     if(!response.ok)throw Error()
     setResult(await response.json())
   } catch{fail(true)} finally{setPending(false)}
 }
 return <section className="category-card static-card panel check-panel">
   <div className="panelhead"><h2 className="cat-title"><FlaskConical/>{p.check}</h2><span className="status">{t.simulation}</span></div>
   <p>{p.intro}</p>
   <button className="primary" disabled={pending} onClick={run}>{result?<RotateCcw/>:<Play/>}{pending?p.busy:result?p.again:p.run}</button>
   <div aria-live="polite">
    {failed&&<p className="warntext">{p.error}</p>}
    {result&&<div className="inside">
     <span className={'status '+(result.passed?'green':'amber')}>{result.passed?<CheckCircle/>:<AlertTriangle/>}{result.passed?p.pass:p.fail}</span>
     <h3>{p.load}</h3>
     <div className="pair result">{[[t.normal,result.normal],[t.eco,result.eco]].map(([name,w])=>
       <div key={name}><label>{name}</label><strong>{fmt(w,3)} <small>W</small></strong></div>)}</div>
     <p>{p.timeline}</p>
     <dl>{([[p.ai,result.alert],[p.limited,result.limited],[p.cutoff,result.cutoff]] as const).map(([name,sec])=>
       <React.Fragment key={name}><dt>{name}</dt><dd>{sec===null?p.missing:sec+' '+p.seconds}</dd></React.Fragment>)}</dl>
     {result.latched&&result.restart&&<p>{p.locked}</p>}
    </div>}
   </div>
 </section>
}

const settingsKey='bms-ev-scenario'
const defaults={pack:40,normal:160,eco:130,trip:220}
function readScenario(){
 try{
   const saved=JSON.parse(localStorage.getItem(settingsKey)||'null')
   if(saved && Object.keys(defaults).every(key=>Number.isFinite(saved[key])&&saved[key]>0&&saved[key]<=9999))return saved as typeof defaults
 }catch{}
 return defaults
}
function RangePlan({s}:{s:Lab}){
 const lang=useLang(),p=projectCopy[lang],t=APP_TEXT[lang]
 const [settings,setSettings]=useState(readScenario)
 const {pack,normal,eco,trip}=settings
 const charge=raw(s)?.soc
 const available=charge==null?0:pack*10*charge
 const valid=pack>0&&normal>0&&eco>0&&trip>0
 useEffect(()=>{
   if(valid)localStorage.setItem(settingsKey,JSON.stringify(settings))
 },[settings,valid])
 const a=available/normal,b=available/eco
 const longer=a>b?t.normal:t.eco
 const note=charge==null?p.missingRange:!valid?p.none:Math.max(a,b)<trip?p.short(fmt(trip-Math.max(a,b),1)):
   Math.min(a,b)<trip?p.only(longer):p.both+' '+(a===b?p.equal:p.farther(longer,fmt(Math.abs(a-b),1)))
 return <section className="category-card static-card panel range-plan">
   <div className="panelhead"><h2 className="cat-title"><Car/>{t.virtualEvRange}</h2><span className="status">{t.scenario}</span></div>
   {!sim(s)?<p>{p.hwRange}</p>:<div className="inside">
    <div className="pair result">{([[t.normal,a],[t.eco,b]] as const).map(([name,km])=>
      <div key={name}><label>{name}</label><strong>{charge==null||pack<=0?'—':fmt(km,1)} <small>{t.km}</small></strong></div>)}</div>
    <div className="trip-note"><strong>{p.tripLabel(trip)}</strong><span>{note}</span></div>
    <p>{t.evRangeNote}</p>
    <Disclosure className="range-options" label={t.rangeSettings}>
      <div className="pair">{([['pack',t.packKwh],['trip',p.trip],['normal',t.normalWhKm],['eco',t.ecoWhKm]] as const).map(([key,label])=>
        <label key={key}>{label}<input type="number" min="0.1" max="9999" step="any" inputMode="decimal"
          value={settings[key]||''} onChange={e=>setSettings({...settings,[key]:asNum(e.target.value,0,9999)})}/></label>)}</div>
      <button className="text" onClick={()=>setSettings(defaults)}><RotateCcw/>{p.reset}</button>
    </Disclosure>
   </div>}
 </section>
}

const aiText={
 en:{
  overview:'Overview',title:'Thermal AI',data:'Simulated training',local:'Local research model',
  live:'Live trend',off:'Preview is off',start:'Enable read-only preview',stop:'Turn off preview',
  connect:'Connect the board on Bench to preview live readings.',demo:'This model learned from simulated runs. It can miss real hazards and cannot control the board.',
  research:'Experimental model from your local dataset. It cannot confirm battery safety or control the board.',
  votes:'Trees voting for rapid heating',difference:'Cell above ambient',slope:'Change per second',waiting:'Waiting for two fresh, valid readings.',
  test:'Try a heat rise',results:'Model test',precision:'Precision',recall:'Recall',held:'test readings',runs:'training runs',separate:'separate test runs',
  about:'Each tree votes on the current pattern. A majority signals rapid heating. The vote count is not a probability.',
  download:'Use your ESP32',install:'Install BMS Lab for Windows to read a connected board over USB. Python is included. Your simulation will stay open here.',
  win:'Get the Windows app',back:'Keep simulating',release:'On GitHub, open Assets and choose BMS-Lab-Setup-x64.exe.',
  method:'The model uses voltage, current, power, both temperatures, their difference and the cell’s rate of heating.',
  detected:'rapid-rise readings detected',false:'false alerts',miss:'missed',pause:'Resume simulation',review:'Review model tests'
 },
 ta:{
  overview:'கண்ணோட்டம்',title:'வெப்பநிலை AI',data:'உருவகப் பயிற்சி',local:'உள்ளூர் ஆய்வு மாதிரி',
  live:'வெப்ப மாற்றம்',off:'முன்னோட்டம் அணைக்கப்பட்டுள்ளது',start:'முன்னோட்டத்தை இயக்கு',stop:'முன்னோட்டத்தை நிறுத்து',
  connect:'நேரடி அளவுகளுக்கு முதலில் பலகையை இணைக்கவும்.',demo:'உருவகத் தரவில் பயிற்சி பெற்ற மாதிரி. உண்மையான ஆபத்துகளைத் தவறவிடலாம். பலகையைக் கட்டுப்படுத்தாது.',
  research:'உள்ளூர் தரவில் பயிற்சி பெற்ற ஆய்வு மாதிரி. பாதுகாப்பை உறுதி செய்யாது. பலகையைக் கட்டுப்படுத்தாது.',
  votes:'விரைவான வெப்ப உயர்வுக்கான வாக்குகள்',difference:'வெப்ப வேறுபாடு',slope:'நொடிக்கு மாற்றம்',waiting:'இரண்டு புதிய, சரியான அளவுகளுக்காகக் காத்திருக்கிறது.',
  test:'வெப்பத்தை உயர்த்து',results:'மாதிரிச் சோதனை',precision:'துல்லியம்',recall:'கண்டறிதல்',held:'சோதனை அளவுகள்',runs:'பயிற்சி ஓட்டங்கள்',separate:'தனிச் சோதனை ஓட்டங்கள்',
  about:'பாதிக்கும் மேற்பட்ட மரங்கள் வாக்களித்தால் விரைவு உயர்வு காட்டப்படும். வாக்கு எண்ணிக்கை வாய்ப்பு விழுக்காடு அல்ல.',
  download:'ESP32 இணைப்பு',install:'USB வழியாக அளவுகளைப் படிக்க Windows செயலியை நிறுவவும். Python உடன் வருகிறது. இங்கே உருவகப்படுத்துதல் தொடரும்.',
  win:'Windows செயலியைப் பெறு',back:'உருவகப்படுத்துதலைத் தொடர்க',release:'GitHub பக்கத்தில் Assets திறந்து BMS-Lab-Setup-x64.exe என்பதைத் தேர்ந்தெடுக்கவும்.',
  method:'மின்னழுத்தம், மின்னோட்டம், திறன், இரு வெப்பநிலைகள், அவற்றின் வேறுபாடு மற்றும் வெப்ப உயர்வு வேகம் பயன்படுத்தப்படுகின்றன.',
  detected:'விரைவு உயர்வுகள் கண்டறியப்பட்டன',false:'தவறான எச்சரிக்கைகள்',miss:'தவறவிட்டவை',pause:'தொடர்க',review:'சோதனை முடிவுகள்'
 }
}
const previewOn=(s:Lab)=>sim(s)||!!s.preview
function Insights({s,act}:{s:Lab,act:Command}){
 const lang=useLang(),a=aiText[lang],t=APP_TEXT[lang],r=raw(s),ai=r?.ai
 const rep=s.report,f=rep.forest,local=rep.origin==='research'
 const percent=(n:number,d:number)=>d?fmt(n/d*100,1)+'%':'—'
 return <div className="analytics insights">
 <section className="category-card static-card panel trend">
  <div className="panelhead"><h2 className="cat-title"><BrainCircuit/>{a.live}</h2><span className="status">{local?a.local:a.data}</span></div>
  <div className="inside">
   <h3 role="status">{!previewOn(s)?a.off:risk(s.current,lang)}</h3>
   {ai?<><div className="between"><span>{a.votes}</span><b>{ai.votes} / {ai.trees}</b></div>
    <div className="vote-scale" aria-hidden="true"><i style={{width:100*ai.votes/ai.trees+'%'}}/></div></>:<p>{!sim(s)&&!s.link?a.connect:previewOn(s)?a.waiting:a.about}</p>}
   <dl><dt>{a.slope}</dt><dd>{ai?fmt(ai.slope,3)+' °C/s':'—'}</dd>
    <dt>{a.difference}</dt><dd>{r?fmt(r.tc-r.ta,2)+' °C':'—'}</dd></dl>
   <p>{local?a.research:a.demo}</p>
   {sim(s)?<div className="row">
    {s.paused&&<button onClick={()=>act('pause',false)}><Play/>{a.pause}</button>}
    {s.scenario==='normal'?<button disabled={!s.link} onClick={()=>act('fault','heat')}><Thermometer/>{a.test}</button>:<button onClick={()=>act('restore')}><RotateCcw/>{t.restoreInputs}</button>}
   </div>:<button aria-pressed={!!s.preview} disabled={!s.link} onClick={()=>act('preview',!s.preview)}><Usb/>{s.preview?a.stop:a.start}</button>}
  </div>
 </section>
 <Chart rows={s.history} kind="tc" label={t.temperatureChart} offline={s.stale}/>
 <section className="category-card static-card panel model-report">
  <div className="panelhead"><h2 className="cat-title"><ChartSpline/>{a.results}</h2><span className="status">{local?a.local:a.data}</span></div>
  <div className="inside"><p>{rep.trainRuns} {a.runs} · {rep.testRuns} {a.separate} · {rep.test} {a.held}</p>
   <div className="ai-scores">{[[a.recall,percent(f.tp,f.tp+f.fn)],[a.precision,percent(f.tp,f.tp+f.fp)],['F1',percent(2*f.tp,2*f.tp+f.fn+f.fp)]].map(([label,v])=><div key={label}><strong>{v}</strong><span>{label}</span></div>)}</div>
   <p>{f.tp} / {f.tp+f.fn} {a.detected} · {f.fn} {a.miss} · {f.fp} {a.false}</p>
   <Disclosure label={t.aiMethod}><p>{a.method} {a.about}</p>
    <div className="table-scroll"><table><thead><tr><th>{t.thModel}</th><th>{t.thDetected}</th><th>{t.thMissed}</th><th>{t.thFalseAlerts}</th></tr></thead>
    <tbody>{['forest','rule'].map(k=><tr key={k}><td>{k==='forest'?t.randomForest:t.slopeRule}</td><td>{rep[k].tp}</td><td>{rep[k].fn}</td><td>{rep[k].fp}</td></tr>)}</tbody></table></div>
   </Disclosure>
  </div>
 </section>
 </div>
}

function RunStatus({s,open}:{s:Lab,open:()=>void}){
 const lang=useLang(),t=APP_TEXT[lang],current=raw(s)
 const x=s.totals.NORMAL,y=s.totals.ECO
 const estimate=x.seconds>0&&y.seconds>0&&x.wh>0?(1-(y.wh/y.seconds)/(x.wh/x.seconds))*100:null
 return <div className="analytics">
 <RangePlan s={s}/>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><Zap/>{t.energyComparison}</h2></div>
 {!sim(s)?<p>{projectCopy[lang].hwPower}</p>:<div className="inside"><div className="table-scroll"><table><thead><tr><th>{t.thMode}</th><th>{t.thTime}</th><th>{t.thEnergy}</th><th>{t.thMean}</th></tr></thead><tbody>{Object.entries(s.totals).map(([mode,tot])=><tr key={mode}><td>{stateLabel(mode,lang)}</td><td>{fmt(tot.seconds,0)} {lang==='ta'?'வி':'s'}</td><td>{fmt(tot.wh*1000,2)} mWh</td><td>{tot.seconds?fmt(tot.wh*3600/tot.seconds,3)+' W':'—'}</td></tr>)}</tbody></table>
 </div><p>{estimate==null?t.energyEmpty:t.energySummary(fmt(Math.abs(estimate),1),estimate>=0)} {t.energyExcluded}</p></div>}</section>
 <Chart rows={s.history} kind="tc" label={t.temperatureChart} offline={s.stale}/>
 <Chart rows={s.history} label={t.motorSupplyChart} offline={s.stale}/>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><BrainCircuit/>{t.thermalAdvisory}</h2></div>
 <div className="inside"><h3>{previewOn(s)?risk(s.current,lang):t.hwAiOff}</h3><p>{!previewOn(s)?t.aiExcluded:current?.ai?t.aiDetail(current.ai.votes,fmt(current.ai.slope,3)):t.aiNeedTwo}</p>
 <button onClick={open}>{aiText[lang].review}<ChevronRight/></button><p>{s.report.origin==='research'?aiText[lang].research:aiText[lang].demo}</p></div></section>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><BatteryMedium/>{t.batteryEstimates}</h2></div>
 <div className="inside"><dl>
 <dt>{t.startingCharge}</dt><dd>{s.initial!=null?s.initial+'%':t.unknown}</dd><dt>{t.discharged}</dt><dd>{current?fmt(current.ah*1000,3)+' mAh':'—'}</dd>
 <dt>{t.energyUsed}</dt><dd>{current?fmt(current.wh,5)+' Wh':'—'}</dd><dt>{t.runtimePresentLoad}</dt><dd>{current&&current.soc!=null&&current.i>.005&&current.state==='RUNNING'?fmt(2.5*current.soc/100/current.i,2)+(lang==='ta'?' மணி':' h'):'—'}</dd>
 <dt>{t.loadBus}</dt><dd>{current?fmt(current.bus,3)+' V':'—'}</dd><dt>{t.shuntDrop}</dt><dd>{current?fmt(current.shunt_mV,2)+' mV':'—'}</dd><dt>{t.stateOfHealth}</dt><dd>{t.unmeasured}</dd></dl>
 <p>{t.batteryCaveat}</p></div></section>
 </div>
}


function Archive({s,browserLab}:{s:Lab,browserLab:BrowserLab|null}){
 const lang=useLang(),t=APP_TEXT[lang]
 const [runs,setRuns]=useState<any[]>([]),[id,pick]=useState<number|null>(null),[run,load]=useState<any>(null)
 const [error,setError]=useState('')
 async function refresh(){
   try{
     if(browserLab){
       const all=browserLab.runs()
       setError('');setRuns(all)
       if(all.length&&!id)pick(all[0].id)
       return
     }
     const response=await fetch('/api/runs')
     if(!response.ok)throw Error()
     const all=await response.json()
     setError('');setRuns(all)
     if(all.length&&!id)pick(all[0].id)
   }
   catch{setError(t.errHistoryOpen)}
 }
 useEffect(()=>{refresh()},[s.id,browserLab])
 useEffect(()=>{if(!id)return;let live=true;load(null)
   if(browserLab){
     try{if(live){load(browserLab.runDetail(id));setError('')}}
     catch{if(live)setError(t.errSessionUnavail)}
     return ()=>{live=false}
   }
   fetch('/api/run/'+id+'.json').then(r=>{if(!r.ok)throw Error();return r.json()})
     .then(r=>{if(live){load(r);setError('')}}).catch(()=>{if(live)setError(t.errSessionUnavail)})
   return ()=>{live=false}
 },[id,runs,browserLab])
 function downloadBlob(kind:'csv'|'json'){
   if(!browserLab||!id)return
   const url=URL.createObjectURL(browserLab.exportBlob(id,kind))
   const link=document.createElement('a')
   link.href=url
   link.download=`BMS-run-${id}.${kind}`
   document.body.appendChild(link)
   link.click()
   link.remove()
   setTimeout(()=>URL.revokeObjectURL(url),1000)
 }
 const valid=run?.samples.filter((r:Sample)=>r.valid)||[]
 const peak=(key:'tc'|'i',f=1)=>valid.length?fmt(valid.reduce((v:number,r:Sample)=>Math.max(r[key],v),-Infinity)*f):'—'
 return <div className="archive"><section className="category-card static-card panel runlist"><div className="panelhead"><h2 className="cat-title"><Database/>{t.savedRuns}</h2><button className="icon" title={t.refreshRuns} aria-label={t.refreshRuns} onClick={refresh}><RefreshCw/></button></div>
 <div className="runbuttons">{runs.map(r=><button key={r.id} className={r.id===id?'chosen':''} onClick={()=>pick(r.id)}><strong>#{r.id} · {r.source==='synthetic'?t.simulation:t.hardware}</strong><span>{date(r.started,lang)} · {t.framesCount(r.n)}</span></button>)}</div>
 </section>
 <div>{error&&<div className="notice amber">{error}</div>}{run&&<><div className="category-card static-card panel">
 <div className="panelhead"><h2 className="cat-title">{t.runNumber(id,run.source==='synthetic'?t.synthetic:t.hardware)}</h2>
 <div className="row exports noPrint">
 <a className="button" href={browserLab?'#':'/api/run/'+id+'.csv'} download={browserLab?`BMS-run-${id}.csv`:true} onClick={e=>{if(browserLab){e.preventDefault();downloadBlob('csv')}}}><Download/>CSV</a>
 <a className="button" href={browserLab?'#':'/api/run/'+id+'.json'} download={browserLab?`BMS-run-${id}.json`:true} onClick={e=>{if(browserLab){e.preventDefault();downloadBlob('json')}}}>JSON</a>
 <button className="primary" onClick={()=>window.print()}><Printer/>{t.printPdf}</button></div></div>
 <div className="inside">
 <p>{date(run.started,lang)} · {t.framesCount(run.samples.length)} · {t.invalidCount(run.samples.length-valid.length)} · {run.initial!=null?t.startChargePct(run.initial):t.initialChargeUnknown}</p>
 <div className="triple result"><div><label>{t.peakCellTemp}</label><strong>{peak('tc')} <small>°C</small></strong></div><div><label>{t.peakCurrent}</label><strong>{peak('i',1000)} <small>mA</small></strong></div><div><label>{t.energyUsed}</label><strong>{fmt(valid.at(-1)?.wh,5)} <small>Wh</small></strong></div></div>
 <p>{run.source==='synthetic'?t.runSynthNote:t.runHwNote} {t.refreshInclude}</p>
 </div></div>
 <Chart rows={run.samples.slice(-125)} kind="tc" label={t.finalTempWindow}/>
 <section className="category-card static-card panel events"><div className="panelhead"><h2 className="cat-title">{t.recordedEvents}</h2></div><div>{run.events.map((e:any,i:number)=><div key={i}><b className="mono">{clock(e.sec)}</b>{translateBackendText(e.message,lang)}</div>)}</div></section></>}</div></div>
}
function Help({supportsHardware}:{supportsHardware:boolean}){
 const lang=useLang(),t=APP_TEXT[lang],s=SHELL_TEXT[lang]
 const steps=supportsHardware?t.helpSteps:t.helpSteps.slice(0,4)
 return <><div className="panelhead"><h2 className="cat-title"><Info/>{t.usingLab}</h2></div><p>{s.appTitle}</p>
 <ol>{steps.map((step,i)=><li key={i}><span>{step}</span></li>)}</ol>
 <div className="notice amber"><ShieldAlert/>{t.helpNotice}</div>
 <p>{t.helpFooter}</p></>
}
type UpdateInfo={installed:string,status:'idle'|'checking'|'current'|'available'|'downloading'|'ready'|'error',version?:string,percent?:number}
declare global {interface Window {
  bmsUpdates?:{status():Promise<UpdateInfo|null>,check():Promise<UpdateInfo|null>,onStatus?:(cb:(s:UpdateInfo)=>void)=>()=>void,restartAndInstall?:()=>void},
  bmsDesktop?:{isElectron:boolean,syncTheme?:(t:string)=>void,syncLanguage?:(l:string)=>void}
}}
function AppUpdates(){
 const service=window.bmsUpdates,ta=useLang()==='ta'
 const [info,setInfo]=useState<UpdateInfo|null>(null)
 useEffect(()=>{
   if(!service)return
   let done=false
   const refresh=()=>service.status().then(value=>{if(!done)setInfo(value)}).catch(()=>{})
   refresh()
   const unsub=service.onStatus?.(value=>{if(!done)setInfo(value)})
   const timer=setInterval(refresh,850)
   return ()=>{done=true;clearInterval(timer);if(typeof unsub==='function')unsub()}
 },[service])
 if(!service||!info)return null
 const words={
   idle:ta?'புதுப்பிப்புகள் தானாகச் சரிபார்க்கப்படும்.':'Checks automatically when you open BMS Lab.',
   checking:ta?'சரிபார்க்கிறது…':'Checking for updates…',
   current:ta?'புதிய பதிப்பைப் பயன்படுத்துகிறீர்கள்.':'You’re up to date.',
   available:(ta?'புதிய பதிப்பு ':'Update available · ')+info.version,
   downloading:(ta?'பதிவிறக்கம் ':'Downloading ')+(info.percent??0)+'%',
   ready:ta?'மூடும்போது புதுப்பிக்கப்படும்.':'Ready to install when you close the app.',
   error:ta?'இப்போது சரிபார்க்க இயலவில்லை.':'Couldn’t verify the update. Try again later.'
 }
 return <section className="category-card static-card panel updates">
  <div className="panelhead"><h2 className="cat-title"><Download/>{ta?'செயலிப் புதுப்பிப்புகள்':'App updates'}</h2><span className="status">v{info.installed}</span></div>
  <div className="inside"><p role="status">{words[info.status]}</p>
  {info.status==='downloading'&&<progress max="100" value={info.percent}/>}
  <button disabled={['checking','downloading'].includes(info.status)} onClick={()=>{
    if(info.status==='ready'&&service.restartAndInstall){service.restartAndInstall();return}
    service.check().then(setInfo).catch(()=>{})
  }}>
    <RefreshCw/>{info.status==='ready'?(ta?'மீண்டும் திறந்து நிறுவு':'Restart & install'):ta?'புதுப்பிப்புகளைச் சரிபார்':'Check for updates'}</button></div>
 </section>
}
function AboutSuite({supportsHardware,browserLab}:{supportsHardware:boolean,browserLab:BrowserLab|null}){
 const lang=useLang(),a=ABOUT_SUITE_TEXT[lang],sh=SHELL_TEXT[lang],t=APP_TEXT[lang]
 const [sub,setSub]=useState<'app'|'dev'|'brand'>('app')
 const isElectron=typeof window!=='undefined'&&Boolean(window.bmsDesktop?.isElectron)
 const [ver,setVer]=useState('')
 useEffect(()=>{
   window.bmsUpdates?.status().then(v=>{if(v?.installed)setVer('v'+v.installed)}).catch(()=>{})
 },[])
 return <div className="about-suite">
  <Choices kind="about-tabs" label={sh.about}>
   <button aria-pressed={sub==='app'} onClick={()=>setSub('app')}>{a.tabApp}</button>
   <button aria-pressed={sub==='dev'} onClick={()=>setSub('dev')}>{a.tabDev}</button>
   <button aria-pressed={sub==='brand'} onClick={()=>setSub('brand')}>{a.tabBrand}</button>
  </Choices>
  {sub==='app'&&<div className="about-stack">
   <section className="category-card static-card panel about-hero">
    <div className="about-emblem" aria-hidden="true">
     <svg viewBox="0 0 82 82" fill="none"><rect x="3" y="3" width="76" height="76" rx="20" fill="#16181D" stroke="rgba(255,255,255,0.12)" strokeWidth="1.5"/><rect x="19" y="26" width="38" height="30" rx="6" stroke="#34D399" strokeWidth="2.6"/><path d="M57 35H61C62.1046 35 63 35.8954 63 37V45C63 46.1046 62.1046 47 61 47H57" stroke="#34D399" strokeWidth="2.6" strokeLinecap="round"/><path d="M26 41H32L35.5 34L40.5 48L44 41H50" stroke="#F4F4F5" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"/></svg>
    </div>
    <h2>{sh.brand}</h2>
    <p className="subtle">{a.fromBrand}{ver?' · '+ver:''}</p>
   </section>
   <div className="project-page">
    <div className="stack">
     <section className="category-card static-card panel">
      <div className="panelhead"><h2 className="cat-title"><Info/>{a.appSummaryTitle}</h2></div>
      <p style={{whiteSpace:'pre-line'}}>{a.appSummaryBody}</p>
      <h3>{a.featuresTitle}</h3>
      <div className="about-features">
       {a.features.map(([title,desc])=><div className="about-feature" key={title}><strong>{title}</strong><p>{desc}</p></div>)}
      </div>
     </section>
     <section className="category-card static-card panel help"><Help supportsHardware={supportsHardware}/></section>
    </div>
    <div className="stack">
     <AppUpdates/>
     {!isElectron&&<section className="category-card static-card panel">
      <div className="panelhead"><h2 className="cat-title"><Download/>{a.winAppTitle}</h2><span className="status">{supportsHardware?t.simulation:sh.badgeSimulation}</span></div>
      <p>{a.winAppDesc}</p>
      <a className="button primary full" href={REPO_URL+'/releases/latest'} target="_blank" rel="noopener noreferrer"><Download/>{a.winAppBtn}</a>
     </section>}
     <ProjectCheck browserLab={browserLab}/>
    </div>
   </div>
  </div>}
  {sub==='dev'&&<div className="about-stack">
   <section className="category-card static-card panel about-hero">
    <img className="about-avatar" src={developerAvatar} alt={a.devName}/>
    <h2>{a.devName}</h2>
    <p className="subtle">{a.devRole}</p>
    <a className="button" href="https://jaiprakashpartha.vercel.app/" target="_blank" rel="noopener noreferrer">{a.visitPortfolio} <ExternalLink size={15}/></a>
   </section>
   <section className="category-card static-card panel">
    <div className="panelhead"><h2 className="cat-title">{a.connectTitle}</h2></div>
    <div className="about-list">
     <a className="about-row" href="mailto:elvanpartha@gmail.com"><span className="about-row-icon"><Mail size={18}/></span><span className="about-row-text"><strong>{a.email}</strong><span>elvanpartha@gmail.com</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href="https://www.linkedin.com/in/jaiprakashpartha" target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Briefcase size={18}/></span><span className="about-row-text"><strong>{a.linkedin}</strong><span>linkedin.com/in/jaiprakashpartha</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href="https://github.com/elvanparthasarathy" target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Code2 size={18}/></span><span className="about-row-text"><strong>{a.github}</strong><span>github.com/elvanparthasarathy</span></span><ChevronRight size={18}/></a>
     <div className="about-row static"><span className="about-row-icon"><MapPin size={18}/></span><span className="about-row-text"><strong>{a.location}</strong><span>{a.locationVal}</span></span></div>
    </div>
   </section>
  </div>}
  {sub==='brand'&&<div className="about-stack">
   <section className="category-card static-card panel about-hero">
    <h2>{a.brandName}</h2>
    <a className="button" href="https://elvannavil.vercel.app" target="_blank" rel="noopener noreferrer">{a.brandSite} <MoveRight size={16}/></a>
    <p className="subtle">{a.brandTagline}</p>
   </section>
   <section className="category-card static-card panel">
    <div className="panelhead"><h2 className="cat-title">{a.openSourceTitle}</h2></div>
    <div className="about-list">
     <a className="about-row" href={REPO_URL} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><ShieldCheck size={18}/></span><span className="about-row-text"><strong>{a.licenseTitle}</strong><span>{a.licenseDesc}</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href={REPO_URL} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Code2 size={18}/></span><span className="about-row-text"><strong>{a.sourceCodeTitle}</strong><span>{a.sourceCodeDesc}</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href={REPO_URL+'/issues'} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Bug size={18}/></span><span className="about-row-text"><strong>{a.issuesTitle}</strong><span>{a.issuesDesc}</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href={REPO_URL+'/releases'} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><History size={18}/></span><span className="about-row-text"><strong>{a.releasesTitle}</strong><span>{a.releasesDesc}</span></span><ChevronRight size={18}/></a>
    </div>
   </section>
   <section className="category-card static-card panel">
    <div className="panelhead"><h2 className="cat-title">{a.noticeTitle}</h2></div>
    <div className="about-list">
     <div className="about-row static"><span className="about-row-icon"><Lock size={18}/></span><span className="about-row-text"><strong>{a.privacyTitle}</strong><span>{a.privacyDesc}</span></span></div>
     <div className="about-row static"><span className="about-row-icon"><Info size={18}/></span><span className="about-row-text"><strong>{a.disclaimerTitle}</strong><span>{a.disclaimerDesc}</span></span></div>
    </div>
   </section>
   <p className="about-brand-footer">{a.brandName} · {sh.brand}{ver?' '+ver:''}</p>
  </div>}
 </div>
}
function App(){
 const [s,set]=useState<Lab|null>(null)
 const [backend,setBackend]=useState<'probing'|'python'|'browser'>('probing')
 const browserLabRef=useRef<BrowserLab|null>(null)
 const {tab,go}=useLabPages()
 const [insights,showInsights]=useState(false)
 const openAI=()=>{showInsights(true);go(2);window.scrollTo({top:0});document.getElementById('app-main-content')?.scrollTo({top:0})}
 useEffect(()=>{if(tab!==2)showInsights(false)},[tab])
 const [language,setLanguage]=useState<Language>(()=>localStorage.getItem('lab-language')==='ta'?'ta':'en')
 const [part,choose]=useState('esp'),[{net,row},selectPin]=useState({net:'',row:-1}),[dialog,show]=useState(''),[initial,setInitial]=useState(80)
 const [message,say]=useState(''),[lost,offline]=useState(false),[busy,wait]=useState(false)
 const commands=useRef(Promise.resolve(true))
 const generation=useRef(0),modal=useRef<HTMLDialogElement>(null)
 const t=APP_TEXT[language],sh=SHELL_TEXT[language],wireNames=WIRE_NAMES[language]
 useEffect(()=>{let alive=true,reading=false,timer:number|undefined
   async function poll(){
    if(reading||generation.current%2)return
    reading=true
    const version=generation.current
    try{
      const r=await fetch('/api/state',{signal:AbortSignal.timeout(2500)})
      if(!r.ok||!(r.headers.get('content-type')||'').includes('application/json'))throw Error('Offline')
      const body=await r.json()
      if(alive&&version===generation.current){set(body);offline(false)}
    }catch{if(alive&&version===generation.current)offline(true)}
    finally{reading=false}
   }
   async function init(){
     const hasPython=document.documentElement.dataset.runtime==='python'
     if(!alive)return
     if(hasPython){
       setBackend('python')
       poll()
       timer=window.setInterval(poll,650)
     }else{
       const lab=browserLabRef.current??(browserLabRef.current=new BrowserLab())
       setBackend('browser')
       set(lab.state())
       offline(false)
       timer=window.setInterval(()=>{
         if(!alive)return
         if(lab.step())set(lab.state())
       },250)
     }
   }
   init()
   return ()=>{alive=false;if(timer!==undefined)clearInterval(timer)}
 },[])
 useEffect(()=>{
   function onMessage(event:MessageEvent){
     if(event.data?.type==='IFRAMETHEMECHANGE'&&typeof event.data.isDark==='boolean'){
       const next=event.data.isDark?'dark':'light'
       document.documentElement.setAttribute('data-theme',next)
       document.documentElement.setAttribute('data-theme-mode',next)
     }
   }
   window.addEventListener('message',onMessage)
   return ()=>window.removeEventListener('message',onMessage)
 },[])
 useEffect(()=>{
   const svg=document.getElementById('splash-brand-svg')
   if(svg&&language==='ta'){
     svg.setAttribute('viewBox','0 0 6378 1294.12')
     svg.style.width='108.43px'
     const p=svg.querySelector('path')
     if(p)p.setAttribute('d','M682 451.0588235V513.0588235H572V946.0588235H499V513.0588235H350Q302 513.0588235 261.0 525.5588235Q220 538.0588235 189.0 562.5588235Q158 587.0588235 138.0 625.0588235Q118 663.0588235 113 714.0588235Q132 687.0588235 163.0 670.0588235Q194 653.0588235 232 653.0588235Q264 653.0588235 291.0 664.0588235Q318 675.0588235 337.5 694.5588235Q357 714.0588235 368.0 741.0588235Q379 768.0588235 379 799.0588235Q379 834.0588235 367.0 862.0588235Q355 890.0588235 334.0 910.5588235Q313 931.0588235 283.5 942.0588235Q254 953.0588235 219 953.0588235Q180 953.0588235 148.0 937.5588235Q116 922.0588235 93.0 893.5588235Q70 865.0588235 57.0 825.0588235Q44 785.0588235 44 735.0588235Q44 665.0588235 67.5 612.0588235Q91 559.0588235 132.5 523.0588235Q174 487.0588235 229.5 469.0588235Q285 451.0588235 348 451.0588235ZM217 716.0588235Q198 716.0588235 182.5 722.5588235Q167 729.0588235 154.0 740.0588235Q141 751.0588235 132.0 764.5588235Q123 778.0588235 117 793.0588235Q126 841.0588235 155.0 865.5588235Q184 890.0588235 219 890.0588235Q258 890.0588235 281.5 865.0588235Q305 840.0588235 305 802.0588235Q305 764.0588235 282.0 740.0588235Q259 716.0588235 217 716.0588235Z M972 446.0588235Q1020 446.0588235 1064.0 462.5588235Q1108 479.0588235 1141.5 512.0588235Q1175 545.0588235 1195.0 595.5588235Q1215 646.0588235 1215 714.0588235V760.0588235Q1215 888.0588235 1315 888.0588235Q1365 888.0588235 1395.0 846.5588235Q1425 805.0588235 1425 731.0588235Q1425 689.0588235 1415.0 654.0588235Q1405 619.0588235 1387.0 590.0588235Q1369 561.0588235 1345.5 538.5588235Q1322 516.0588235 1295 501.0588235L1335 442.0588235Q1365 459.0588235 1395.0 486.0588235Q1425 513.0588235 1448.5 549.0588235Q1472 585.0588235 1487.0 630.5588235Q1502 676.0588235 1502 731.0588235Q1502 782.0588235 1488.5 823.0588235Q1475 864.0588235 1450.0 893.0588235Q1425 922.0588235 1390.0 937.5588235Q1355 953.0588235 1312 953.0588235Q1226 953.0588235 1182.0 901.5588235Q1138 850.0588235 1138 763.0588235V720.0588235Q1138 617.0588235 1094.0 564.0588235Q1050 511.0588235 966 511.0588235Q882 511.0588235 830.5 564.5588235Q779 618.0588235 778 720.0588235Q795 691.0588235 828.0 672.0588235Q861 653.0588235 901 653.0588235Q933 653.0588235 960.0 664.0588235Q987 675.0588235 1006.5 694.5588235Q1026 714.0588235 1037.0 741.0588235Q1048 768.0588235 1048 799.0588235Q1048 834.0588235 1036.0 862.0588235Q1024 890.0588235 1003.0 910.5588235Q982 931.0588235 952.5 942.0588235Q923 953.0588235 888 953.0588235Q849 953.0588235 817.0 938.0588235Q785 923.0588235 762.0 894.0588235Q739 865.0588235 726.0 823.0588235Q713 781.0588235 713 727.0588235Q713 655.0588235 733.5 602.0588235Q754 549.0588235 789.5 514.5588235Q825 480.0588235 872.0 463.0588235Q919 446.0588235 972 446.0588235ZM886 716.0588235Q867 716.0588235 851.5 722.5588235Q836 729.0588235 823.0 740.0588235Q810 751.0588235 801.0 764.5588235Q792 778.0588235 786 793.0588235Q795 841.0588235 824.0 865.5588235Q853 890.0588235 888 890.0588235Q927 890.0588235 950.5 865.0588235Q974 840.0588235 974 802.0588235Q974 764.0588235 951.0 740.0588235Q928 716.0588235 886 716.0588235ZM1105 243.05882350000002Q1130 243.05882350000002 1146.5 259.5588235Q1163 276.0588235 1163 299.0588235Q1163 322.0588235 1146.5 338.5588235Q1130 355.0588235 1107 355.0588235Q1082 355.0588235 1065.5 338.5588235Q1049 322.0588235 1049 299.0588235Q1049 276.0588235 1065.5 259.5588235Q1082 243.05882350000002 1105 243.05882350000002Z M1871 446.0588235Q1928 446.0588235 1977.0 465.5588235Q2026 485.0588235 2062.0 520.5588235Q2098 556.0588235 2118.5 605.0588235Q2139 654.0588235 2139 713.0588235Q2139 740.0588235 2134.5 766.0588235Q2130 792.0588235 2123.0 814.5588235Q2116 837.0588235 2107.5 854.5588235Q2099 872.0588235 2092 883.0588235H2277V451.0588235H2351V946.0588235H2027L2004 898.0588235Q2033 862.0588235 2047.5 815.5588235Q2062 769.0588235 2062 718.0588235Q2062 672.0588235 2048.5 634.0588235Q2035 596.0588235 2009.5 569.0588235Q1984 542.0588235 1948.0 527.0588235Q1912 512.0588235 1866 512.0588235Q1819 512.0588235 1781.0 527.0588235Q1743 542.0588235 1716.0 569.0588235Q1689 596.0588235 1673.5 634.5588235Q1658 673.0588235 1657 719.0588235Q1675 690.0588235 1707.0 671.5588235Q1739 653.0588235 1779 653.0588235Q1811 653.0588235 1838.0 664.0588235Q1865 675.0588235 1884.5 694.5588235Q1904 714.0588235 1915.0 741.0588235Q1926 768.0588235 1926 799.0588235Q1926 834.0588235 1914.0 862.0588235Q1902 890.0588235 1881.0 910.5588235Q1860 931.0588235 1830.5 942.0588235Q1801 953.0588235 1766 953.0588235Q1727 953.0588235 1695.0 937.0588235Q1663 921.0588235 1640.0 891.5588235Q1617 862.0588235 1604.0 820.5588235Q1591 779.0588235 1591 729.0588235Q1591 666.0588235 1612.0 613.5588235Q1633 561.0588235 1670.0 524.0588235Q1707 487.0588235 1758.5 466.5588235Q1810 446.0588235 1871 446.0588235ZM1764 716.0588235Q1745 716.0588235 1729.5 722.5588235Q1714 729.0588235 1701.0 740.0588235Q1688 751.0588235 1679.0 764.5588235Q1670 778.0588235 1664 793.0588235Q1673 841.0588235 1702.0 865.5588235Q1731 890.0588235 1766 890.0588235Q1805 890.0588235 1828.5 865.0588235Q1852 840.0588235 1852 802.0588235Q1852 764.0588235 1829.0 740.0588235Q1806 716.0588235 1764 716.0588235Z M2800 446.0588235Q2866 446.0588235 2923.5 466.0588235Q2981 486.0588235 3019 512.0588235Q3052 489.0588235 3109.0 470.0588235Q3166 451.0588235 3242 451.0588235H3483V513.0588235H3369V946.0588235H3295V514.0588235H3235Q3125 514.0588235 3072 550.0588235Q3093 569.0588235 3112.5 591.5588235Q3132 614.0588235 3147.0 641.0588235Q3162 668.0588235 3170.5 701.5588235Q3179 735.0588235 3179 776.0588235Q3179 860.0588235 3137.0 906.5588235Q3095 953.0588235 3023 953.0588235Q2954 953.0588235 2912.0 906.5588235Q2870 860.0588235 2870 777.0588235Q2870 737.0588235 2878.0 704.5588235Q2886 672.0588235 2900.0 645.0588235Q2914 618.0588235 2931.5 595.5588235Q2949 573.0588235 2969 554.0588235Q2944 540.0588235 2902.0 525.0588235Q2860 510.0588235 2796 510.0588235Q2743 510.0588235 2698.0 523.5588235Q2653 537.0588235 2619.5 563.0588235Q2586 589.0588235 2564.5 626.0588235Q2543 663.0588235 2539 711.0588235Q2558 685.0588235 2588.5 669.0588235Q2619 653.0588235 2656 653.0588235Q2688 653.0588235 2715.0 664.0588235Q2742 675.0588235 2761.5 694.5588235Q2781 714.0588235 2792.0 741.0588235Q2803 768.0588235 2803 799.0588235Q2803 834.0588235 2791.0 862.0588235Q2779 890.0588235 2758.0 910.5588235Q2737 931.0588235 2707.5 942.0588235Q2678 953.0588235 2643 953.0588235Q2604 953.0588235 2572.0 938.0588235Q2540 923.0588235 2517.0 895.5588235Q2494 868.0588235 2481.0 828.5588235Q2468 789.0588235 2468 739.0588235Q2468 666.0588235 2495.0 611.0588235Q2522 556.0588235 2567.5 519.5588235Q2613 483.0588235 2673.0 464.5588235Q2733 446.0588235 2800 446.0588235ZM3104 774.0588235Q3104 739.0588235 3096.0 709.5588235Q3088 680.0588235 3076.0 657.0588235Q3064 634.0588235 3049.5 617.0588235Q3035 600.0588235 3022 589.0588235Q3010 600.0588235 2996.5 617.0588235Q2983 634.0588235 2971.5 657.0588235Q2960 680.0588235 2952.5 709.0588235Q2945 738.0588235 2945 774.0588235Q2945 826.0588235 2965.0 857.0588235Q2985 888.0588235 3026 888.0588235Q3063 888.0588235 3083.5 857.0588235Q3104 826.0588235 3104 774.0588235ZM2641 716.0588235Q2622 716.0588235 2606.5 722.5588235Q2591 729.0588235 2578.0 740.0588235Q2565 751.0588235 2556.0 764.5588235Q2547 778.0588235 2541 793.0588235Q2550 841.0588235 2579.0 865.5588235Q2608 890.0588235 2643 890.0588235Q2682 890.0588235 2705.5 865.0588235Q2729 840.0588235 2729 802.0588235Q2729 764.0588235 2706.0 740.0588235Q2683 716.0588235 2641 716.0588235ZM2975 243.05882350000002Q3000 243.05882350000002 3016.5 259.5588235Q3033 276.0588235 3033 299.0588235Q3033 322.0588235 3016.5 338.5588235Q3000 355.0588235 2977 355.0588235Q2952 355.0588235 2935.5 338.5588235Q2919 322.0588235 2919 299.0588235Q2919 276.0588235 2935.5 259.5588235Q2952 243.05882350000002 2975 243.05882350000002Z M4206 628.0588235Q4274 628.0588235 4317.5 679.0588235Q4361 730.0588235 4361 828.0588235Q4361 885.0588235 4339.5 932.0588235Q4318 979.0588235 4278.0 1012.5588235Q4238 1046.0588235 4179.5 1065.0588235Q4121 1084.0588235 4048 1084.0588235H3870Q3838 1084.0588235 3824.0 1097.5588235Q3810 1111.0588235 3810 1133.0588235Q3810 1150.0588235 3817.5 1166.0588235Q3825 1182.0588235 3834 1195.0588235L3772 1228.0588235Q3758 1210.0588235 3746.0 1184.0588235Q3734 1158.0588235 3734 1126.0588235Q3734 1095.0588235 3744.5 1074.5588235Q3755 1054.0588235 3772.0 1042.0588235Q3789 1030.0588235 3810.5 1025.0588235Q3832 1020.0588235 3854 1020.0588235H4044Q4104 1020.0588235 4148.5 1006.0588235Q4193 992.0588235 4223.0 966.5588235Q4253 941.0588235 4268.0 905.5588235Q4283 870.0588235 4283 828.0588235Q4283 761.0588235 4258.0 725.5588235Q4233 690.0588235 4185 690.0588235Q4156 690.0588235 4131.5 709.5588235Q4107 729.0588235 4096 762.0588235V946.0588235H4020V513.0588235H3854V946.0588235H3779V451.0588235H4286V513.0588235H4096V681.0588235Q4110 660.0588235 4139.5 644.0588235Q4169 628.0588235 4206 628.0588235Z M5213 182.05882350000002Q5262 182.05882350000002 5301.5 198.05882350000002Q5341 214.05882350000002 5368.5 243.05882350000002Q5396 272.0588235 5410.5 314.0588235Q5425 356.0588235 5425 407.0588235V946.0588235H5352V417.0588235Q5352 336.0588235 5316.5 291.0588235Q5281 246.05882350000002 5209 246.05882350000002Q5155 246.05882350000002 5122.5 276.0588235Q5090 306.0588235 5090 354.0588235Q5090 403.0588235 5120.0 431.0588235Q5150 459.0588235 5197 461.0588235H5207V946.0588235H4883L4860 898.0588235Q4889 862.0588235 4903.5 815.5588235Q4918 769.0588235 4918 718.0588235Q4918 672.0588235 4904.5 634.0588235Q4891 596.0588235 4865.5 569.0588235Q4840 542.0588235 4804.0 527.0588235Q4768 512.0588235 4722 512.0588235Q4675 512.0588235 4637.0 527.0588235Q4599 542.0588235 4572.0 569.0588235Q4545 596.0588235 4529.5 634.5588235Q4514 673.0588235 4513 719.0588235Q4531 690.0588235 4563.0 671.5588235Q4595 653.0588235 4635 653.0588235Q4667 653.0588235 4694.0 664.0588235Q4721 675.0588235 4740.5 694.5588235Q4760 714.0588235 4771.0 741.0588235Q4782 768.0588235 4782 799.0588235Q4782 834.0588235 4770.0 862.0588235Q4758 890.0588235 4737.0 910.5588235Q4716 931.0588235 4686.5 942.0588235Q4657 953.0588235 4622 953.0588235Q4583 953.0588235 4551.0 937.0588235Q4519 921.0588235 4496.0 891.5588235Q4473 862.0588235 4460.0 820.5588235Q4447 779.0588235 4447 729.0588235Q4447 666.0588235 4468.0 613.5588235Q4489 561.0588235 4526.0 524.0588235Q4563 487.0588235 4614.5 466.5588235Q4666 446.0588235 4727 446.0588235Q4784 446.0588235 4833.0 465.5588235Q4882 485.0588235 4918.0 520.5588235Q4954 556.0588235 4974.5 605.0588235Q4995 654.0588235 4995 713.0588235Q4995 740.0588235 4990.5 766.0588235Q4986 792.0588235 4979.0 814.5588235Q4972 837.0588235 4963.5 854.5588235Q4955 872.0588235 4948 883.0588235H5133V513.0588235Q5076 496.0588235 5045.5 453.5588235Q5015 411.0588235 5015 354.0588235Q5015 316.0588235 5029.5 284.0588235Q5044 252.05882350000002 5070.5 229.55882350000002Q5097 207.05882350000002 5133.0 194.55882350000002Q5169 182.05882350000002 5213 182.05882350000002ZM4620 716.0588235Q4601 716.0588235 4585.5 722.5588235Q4570 729.0588235 4557.0 740.0588235Q4544 751.0588235 4535.0 764.5588235Q4526 778.0588235 4520 793.0588235Q4529 841.0588235 4558.0 865.5588235Q4587 890.0588235 4622 890.0588235Q4661 890.0588235 4684.5 865.0588235Q4708 840.0588235 4708 802.0588235Q4708 764.0588235 4685.0 740.0588235Q4662 716.0588235 4620 716.0588235Z M5805 446.0588235Q5853 446.0588235 5897.0 462.5588235Q5941 479.0588235 5974.5 512.0588235Q6008 545.0588235 6028.0 595.5588235Q6048 646.0588235 6048 714.0588235V760.0588235Q6048 888.0588235 6148 888.0588235Q6198 888.0588235 6228.0 846.5588235Q6258 805.0588235 6258 731.0588235Q6258 689.0588235 6248.0 654.0588235Q6238 619.0588235 6220.0 590.0588235Q6202 561.0588235 6178.5 538.5588235Q6155 516.0588235 6128 501.0588235L6168 442.0588235Q6198 459.0588235 6228.0 486.0588235Q6258 513.0588235 6281.5 549.0588235Q6305 585.0588235 6320.0 630.5588235Q6335 676.0588235 6335 731.0588235Q6335 782.0588235 6321.5 823.0588235Q6308 864.0588235 6283.0 893.0588235Q6258 922.0588235 6223.0 937.5588235Q6188 953.0588235 6145 953.0588235Q6059 953.0588235 6015.0 901.5588235Q5971 850.0588235 5971 763.0588235V720.0588235Q5971 617.0588235 5927.0 564.0588235Q5883 511.0588235 5799 511.0588235Q5715 511.0588235 5663.5 564.5588235Q5612 618.0588235 5611 720.0588235Q5628 691.0588235 5661.0 672.0588235Q5694 653.0588235 5734 653.0588235Q5766 653.0588235 5793.0 664.0588235Q5820 675.0588235 5839.5 694.5588235Q5859 714.0588235 5870.0 741.0588235Q5881 768.0588235 5881 799.0588235Q5881 834.0588235 5869.0 862.0588235Q5857 890.0588235 5836.0 910.5588235Q5815 931.0588235 5785.5 942.0588235Q5756 953.0588235 5721 953.0588235Q5682 953.0588235 5650.0 938.0588235Q5618 923.0588235 5595.0 894.0588235Q5572 865.0588235 5559.0 823.0588235Q5546 781.0588235 5546 727.0588235Q5546 655.0588235 5566.5 602.0588235Q5587 549.0588235 5622.5 514.5588235Q5658 480.0588235 5705.0 463.0588235Q5752 446.0588235 5805 446.0588235ZM5719 716.0588235Q5700 716.0588235 5684.5 722.5588235Q5669 729.0588235 5656.0 740.0588235Q5643 751.0588235 5634.0 764.5588235Q5625 778.0588235 5619 793.0588235Q5628 841.0588235 5657.0 865.5588235Q5686 890.0588235 5721 890.0588235Q5760 890.0588235 5783.5 865.0588235Q5807 840.0588235 5807 802.0588235Q5807 764.0588235 5784.0 740.0588235Q5761 716.0588235 5719 716.0588235ZM5938 243.05882350000002Q5963 243.05882350000002 5979.5 259.5588235Q5996 276.0588235 5996 299.0588235Q5996 322.0588235 5979.5 338.5588235Q5963 355.0588235 5940 355.0588235Q5915 355.0588235 5898.5 338.5588235Q5882 322.0588235 5882 299.0588235Q5882 276.0588235 5898.5 259.5588235Q5915 243.05882350000002 5938 243.05882350000002Z')
   }
 },[language])
 useEffect(()=>{
   if(!s&&!lost)return
   const overlay=document.getElementById('splash-overlay')
   if(!overlay)return
   overlay.style.opacity='0'
   overlay.style.pointerEvents='none'
   const timer=setTimeout(()=>overlay.remove(),220)
   return ()=>clearTimeout(timer)
 },[s,lost])
 useEffect(()=>{if(dialog)modal.current?.showModal();else modal.current?.close()},[dialog])
 useEffect(()=>{if(message){const x=setTimeout(()=>say(''),5500);return ()=>clearTimeout(x)}},[message])
 // Serialize fast input without dropping the last slider value. Each command stays
 // tied to its original run, which the server checks before accepting the action.
 const act:Command=(cmd,value)=>{
   if(!s||lost)return Promise.resolve(false)
   commands.current=commands.current.then(async()=>{
   generation.current++
   wait(true)
   try{
    if(browserLabRef.current){
      const body=browserLabRef.current.action(cmd,value,s.id)
      set(body);say('');return true
    }
    const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json','X-BMS':'local'},body:JSON.stringify({cmd,value,id:s.id}),signal:AbortSignal.timeout(5000)})
    const body=await res.json()
    if(!res.ok){say(body.error?translateBackendText(body.error,language):t.unableAction);return false}
    set(body);say('');return true
   }catch(err:any){
    say(browserLabRef.current?(err?.message?translateBackendText(String(err.message),language):t.unableAction):t.connInterrupted)
    return false
   }finally{generation.current++;wait(false)}
   })
   return commands.current
 }
 const trace=(net:string,row=-1)=>selectPin({net,row})
 const openPart=(id:string,n='',jump=true,index=-1)=>{
   choose(id);trace(n,index);go(1)
   if(jump) requestAnimationFrame(()=>{
     const inspector=document.getElementById('pin-inspector')
     if(inspector && (matchMedia('(max-width:1040px)').matches||inspector.getBoundingClientRect().top<0)){
       inspector.scrollIntoView({block:'start',behavior:matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth'})
     }
   })
 }
 const openNet=(n:string)=>{
   const p=PARTS.find(x=>x.id===part&&tab===1&&x.pins.some(pin=>pin[0]===n))||PARTS.find(x=>x.pins.some(pin=>pin[0]===n))
   if(p)openPart(p.id,n)
 }
 const virtual=!!s&&sim(s),current=s?raw(s):null
 const notices=s&&<>
   {(s.stale||!s.current?.valid||s.note)&&<div className="notice amber linknote" role="status"><AlertTriangle/>{translateBackendText(s.note,language)||(!s.stale?t.staleInvalidHidden(translateBackendText(s.current?.reason||'',language)):virtual?t.staleSimUsb:t.staleHardware)}</div>}
   {s.wires.length>0&&<div className="notice amber linknote"><Unplug/>{t.openWires}{s.wires.map(n=><button className="text" key={n} onClick={()=>openNet(n)}>{wireNames[n]}</button>)}<button className="text end" onClick={()=>act('restore')}>{t.restoreAll}</button></div>}
 </>
 const supportsHardware=backend==='python'
 const browserLab=backend==='browser'?browserLabRef.current:null
 const pendingVirtual=dialog==='hardware'?false:dialog==='synthetic'?true:virtual
 const source=<Choices label={t.dataSource} kind="source-switch">
   <button aria-pressed={pendingVirtual} onClick={()=>{if(!virtual)show('synthetic')}}><Monitor/>{t.simulation}</button>
   <button aria-pressed={!pendingVirtual} onClick={()=>{if(virtual)show(supportsHardware?'hardware':'download')}}><Usb/>{t.hardware}</button>
 </Choices>

 return <LangCtx.Provider value={language}><StudioShell tab={tab} go={go} language={language} onLanguageChange={setLanguage} description={sh.appTitle}
   session={s?(supportsHardware?sh.localSession(s.id,virtual):sh.onlineSession(s.id)):sh.brand}>
 {!s||lost?<div className="category-grid lab-grid"><section className="category-card static-card panel offline"><Plug/><h2>{lost?t.offlineTitle:t.startingTitle}</h2>
 {lost&&<p>{t.offlineBody}</p>}</section></div>:<>
 {message&&<div className="toast" role="alert">{message}</div>}
 <div className="category-grid lab-grid">
 {tab<3&&<Stats s={s}/>}
 {tab===2&&notices}
 {tab<2&&<><div className={tab===1?"workgrid pin-grid":"workgrid bench-grid"}><Circuit s={s} act={act} select={id=>openPart(id)} selected={tab===1?part:''} net={tab===1?net:''} inspect={openNet}/>
 <div className="side-panel">{tab===1?<Pins s={s} id={part} setPart={id=>openPart(id,'',false)} net={net} row={row} onSelect={trace} act={act}/>:<div className="control-col">{source}{!supportsHardware||virtual?<Control s={s} act={act} reset={()=>{setInitial(s.initial);show('new')}}/>:<Hardware s={s} act={act}/>}</div>}{notices}</div></div>
 {tab===0&&<div className="workgrid lower"><Chart rows={s.history} offline={s.stale}/>
 <div className="stack"><section className="category-card static-card panel advisory"><div className="between"><h2 className="cat-title"><BrainCircuit/>{t.thermalAdvisory}</h2><button className="text" onClick={openAI}>{aiText[language].title} <ChevronRight/></button></div>
 <strong>{previewOn(s)?risk(s.current,language):t.hwAiOff}</strong><p>{previewOn(s)?(current?.ai?t.aiVotesShort(current.ai.votes,s.report.origin==='research'):t.aiWaitSamples):t.aiExcluded}</p></section>
 <Events s={s}/></div></div>}
 {tab===1&&<section className="category-card static-card panel mapping"><div className="panelhead"><h2 className="cat-title"><Layers/>{t.proposedList}</h2><button onClick={()=>window.print()}><Printer/>{t.printPdf}</button></div>
 <Disclosure label={t.showAllPins}><p>{t.mappingLead}</p><div className="table-scroll">
 <table><thead><tr><th>{t.thComponent}</th><th>{t.thFrom}</th><th>{t.thTo}</th><th>{t.thCheck}</th></tr></thead><tbody>{PARTS.flatMap(rawP=>{const cp=getPartCopy(rawP,language);return cp.pins.map(([n,a,b,d],i)=><tr key={rawP.id+i}><td><button className="text" onClick={()=>openPart(rawP.id,n,true,i)}>{cp.name}</button></td><td data-label={t.thFrom}>{a}</td><td data-label={t.thTo}>{b}</td><td>{d}</td></tr>)})}</tbody></table></div></Disclosure></section>}</>}
 {tab===2&&<><Choices kind="analysis-tabs" label={t.analysis}>
    <button aria-pressed={!insights} onClick={()=>showInsights(false)}>{aiText[language].overview}</button>
    <button aria-pressed={insights} onClick={()=>showInsights(true)}>{aiText[language].title}</button>
   </Choices>{insights?<Insights s={s} act={act}/>:<RunStatus s={s} open={openAI}/>}</>}
 {tab===3&&<Archive s={s} browserLab={browserLab}/>}
 {tab===4&&<AboutSuite supportsHardware={supportsHardware} browserLab={browserLab}/>}
 </div>
 {tab===1&&<PinBook/>}
 <dialog aria-labelledby="dialog-title" ref={modal} onCancel={()=>show('')}><button className="icon close" onClick={()=>show('')} aria-label={t.close}><X/></button>
 {dialog==='download'?<><h2 id="dialog-title">{aiText[language].download}</h2>
  <p>{aiText[language].install}</p><p>{aiText[language].release}</p>
  <a className="button full get-app" href="https://github.com/ElvanParthasarathy/AI-Based-Battery-Management-System-for-EV-Range-Optimization-and-Thermal-Runaway-Prevention/releases/latest" target="_blank" rel="noopener noreferrer"><Download/>{aiText[language].win}</a>
  <button className="full" onClick={()=>show('')}>{aiText[language].back}</button></>:dialog==='new'?<><h2 id="dialog-title">{t.dialogNewTitle}</h2><p>{t.dialogNewDesc}</p>
 <label>{t.dialogInitialCharge}<input type="number" min="1" max="100" value={initial||''} onChange={e=>setInitial(asNum(e.target.value,0,100))}/></label>
 <button className="primary full" disabled={!initial||busy} onClick={async()=>{if(await act('reset',initial))show('')}}>{t.dialogNewBtn}</button></>:supportsHardware&&(dialog==='hardware'||dialog==='synthetic')?<>
 <h2 id="dialog-title">{t.dialogSwitchTitle(virtual)}</h2><p>{virtual?t.dialogSwitchToHw:t.dialogSwitchToSim}</p>
 <button className="primary full" disabled={busy} onClick={async()=>{if(await act('source',dialog)){show('');go(0);trace('')}}}>{t.dialogSwitchBtn(virtual)}</button></>:null}
 </dialog>
 </>}
 </StudioShell></LangCtx.Provider>
}
createRoot(document.getElementById('root')!).render(<App/>)


function PinBook(){
 const lang=useLang(),t=APP_TEXT[lang],sh=SHELL_TEXT[lang],wireNames=WIRE_NAMES[lang]
 const idsList=[[],['ina','oled','cell','air'],['esp','buttons','driver'],['motors','power','strip','buzz']] as const
 const staticSvg=diagram.__html.replaceAll(/id="screen(\d)"><\/text>/g,(_:string,j:string)=>'id="book'+j+'">'+['READY','3.95 V','0 mA','29.0 °C'][Number(j)]+'</text>').replaceAll('id="','id="print-').replaceAll('url(#','url(#print-').replaceAll('filter="url(#print-soft)"','')
 return <div className="pinbook">{t.pinBookChapters.map(([heading,intro],i)=>{const ids=idsList[i];return <section key={heading}>
 <div className="booktop"><b>BMS LAB  /  ESP32</b><span>{t.pinBookTop}　·　0{i+1} / 04</span></div>
 <h1>{heading}</h1><p>{intro}</p>
 {!i?<><div className="bookdrawing"><svg className="circuitSvg" viewBox="0 0 1080 594" dangerouslySetInnerHTML={{__html:staticSvg}}/></div>
 <h2>{t.signalReference}</h2>
 <div className="signalgrid">{Object.entries(pinMap).map(([k,n])=><div key={k}><b>GPIO{n}</b> {wireNames[k]}{['led','alarm'].includes(k)?' *':''}</div>)}</div>
 <p>{t.pinBookReservedNote}</p>
 <div className="bookwarn"><b>{t.pinBookSimOnlyLabel}</b> • {t.pinBookSimOnlyBody}</div>
 <p>{sh.appTitle}</p></>:ids.map(id=>{const cp=getPartCopy(PARTS.find(a=>a.id===id)!,lang);return <article key={id}><h2>{cp.name}<small>{cp.part}</small></h2>
 <table><thead><tr><th>{t.thFrom}</th><th>{t.thTo}</th><th>{t.thReview}</th></tr></thead>
 <tbody>{cp.pins.map(([,a,b,d],n)=><tr key={n}><td>{a}</td><td>{b}</td><td>{d}</td></tr>)}</tbody></table></article>})}
 {i===3&&<div className="bookwarn">{t.pinBookFinalWarn}</div>}
 </section>})}</div>
}
