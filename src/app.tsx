import React,{useState,useEffect,useRef} from 'react'
import {createRoot} from 'react-dom/client'
import {Activity,BatteryMedium,BrandLogo,Cpu,History,Play,Pause,RotateCcw,Power,Plug,PlugZap,
  Thermometer,Usb,Zap,ChevronDown,ChevronRight,ChevronLeft,Plus,
  ShieldAlert,AlertTriangle,Info,Download,X,RefreshCw,MoveRight,Square,
  FlaskConical,ChartSpline,Printer,Unplug,Cable,BrainCircuit,Car,Layers,MousePointer2,SkipForward,
  Database,CheckCircle,Mail,Briefcase,Code2,MapPin,Bug,Lock,ShieldCheck,ExternalLink,Volume2,VolumeX} from './Icons'
import {Picker} from './Picker'
import {M3Slider} from './M3Slider'
import {M3Progress} from './M3Progress'
import {M3Switch} from './M3Switch'
import {usePresence} from './motion'
import PARTS from '../connections.js'
import drawCircuit from '../circuit.js'
import {bindChoiceMotion} from './studio/choice-motion.js'
import {StudioShell,useLabPages,type IdeStatusSummary} from './StudioShell'
import {WorkspaceColumns} from './IdeSplit'
import {CircuitCard} from './CircuitCard'
import {BenchSound} from './sound'
import {ABOUT_SUITE_TEXT,APP_TEXT,CASES_TEXT,SHELL_TEXT,SIGNAL_LABELS,WIRE_NAMES,translateBackendText} from './i18n'
import './style.css'
import {Workshop,Guide} from './Workshop'
import {Firmware,FlashTerminal} from './Firmware'
import {Training} from './Training'
import './studio/ide-shell.css'
const developerAvatar = new URL('./studio/profile.png', import.meta.url).href
const REPO_URL = 'https://github.com/ElvanParthasarathy/JekelBMS'
function Disclosure({className,label,hint,defaultOpen,children}:{
 className?:string,label:React.ReactNode,hint?:string,defaultOpen?:boolean,children:React.ReactNode
}){
 return <details className={className} open={defaultOpen}>
   <summary>{label}<ChevronDown aria-hidden="true"/>{hint&&<span>{hint}</span>}</summary>
   <div className="fold-content">{children}</div>
 </details>
}


type Sample={seq:number,ms:number,v:number|null,i:number|null,w:number|null,tc:number|null,ta:number|null,soc:number|null,soc_ekf?:number|null,soc_conf?:number|null,ekf_bias?:number|null,ah:number|null,wh:number|null,bus:number|null,shunt_mV:number|null,
  valid:boolean,state:string,mode:string,warn:boolean,eco:boolean,reason:string,motor_a:boolean,motor_b:boolean,ai:{votes:number,slope:number,trees:number,origin:string}|null,hw_ai?:any}
type HistoryPoint=Pick<Sample,Sig|'seq'|'ms'|'valid'|'state'|'mode'>
type Lab={id:number,source:string,qemuProfile?:string,drive?:boolean,oled?:{ok:boolean,lines:string[]}|null,serialLog?:string[],serialEntries?:{ts:string,text:string}[],baud?:number,sec:number,total:number,port:string,bad:number,note:string,link:boolean,stale:boolean,
 current:Sample|null,local:Sample|null,history:HistoryPoint[],events:{sec:number,message:string}[],speed:number,paused:boolean,initial:number|null,
 scenario:string,ready:boolean,wires:string[],nets:string[],load:number|null,totals:Record<string,{seconds:number,wh:number}>,report:any,preview?:boolean,
 embeddedAi?:{ver:string,valid:boolean,votes:number,trees:number,us:number,risk:number,streak:number,slope:number}|null,
 thermalRisk?:{level:string,levelCode:number,advisoryOnly:boolean,votes?:number,slope?:number,deltaC?:number,streak?:number,reasons:string[],tteWarnS?:number|null,tteCutoffS?:number|null}|null,
 thermalHistory?:{sec:number,level:string,votes:number,tc:number|null,slope:number,reason:string}[],
 diagnostics?:{board?:string|null,flash_mb?:number|null,bare_board?:boolean|null,oled_ok?:boolean|null,i2c_devs?:number[]|null,ina_ok?:boolean|null,cell_ok?:boolean|null,air_ok?:boolean|null,dt_ms?:number|null,jitter_ms?:number|null,free_heap?:number|null,largest_blk?:number|null,fw_ver?:string|null,cal_ok?:boolean|null,ina_ovf?:boolean|null,nvs_ok?:boolean|null,nvs_boots?:number|null,nvs_faults?:number|null,cum_ah?:number|null,crc_ok?:boolean|null,badFrames?:number}|null,
 batteryAnalytics?:{source:string,runsCount:number,samplesCount:number,cumulativeAh:number,cumulativeWh:number,equivalentCycles:number,ratedCapacityAh:number,maxTempC:number|null,highRiskEvents:number,resistance:{r_int_ohm:number|null,samples:number,status:string,note:string},sohStatus:string,sohPct:number|null,rulCycles:number|null,sohNote:string}|null,
 rangeAnalytics?:{modelScope:string,benchNominalWh:number,remainingBenchWh:number|null,meanNormalW:number|null,meanEcoW:number|null,energySavingsPct:number|null,estRuntimeMinActive:number|null,estRuntimeMinNormal:number|null,estRuntimeMinEco:number|null,evPhysics?:{scope:string,assumptions?:{packKwh:number,ambientC:number},cycles:Record<string,{normal:{whPerKm:number,rangeKm:number},eco:{whPerKm:number,rangeKm:number},savingsPct:number,rangeGainKm:number}>}}|null}
type Command=(cmd:string,value?:any)=>Promise<boolean>
const useLang=()=>'en' as const
const diagram={__html:drawCircuit()}
const pinMap:Record<string,number>={sda:21,scl:22,cell:14,air:14,a:25,b:18,stby:23,arm:32,eco:33,led:5,alarm:4}

function renderOledBitmapHex(text:string):string{
 const canvas=document.createElement('canvas')
 canvas.width=128;canvas.height=64
 const ctx=canvas.getContext('2d')!
 ctx.fillStyle='#000'
 ctx.fillRect(0,0,128,64)
 ctx.strokeStyle='#fff'
 ctx.lineWidth=1
 ctx.strokeRect(0.5,0.5,127,63)
 const lines=text.replace(/\r\n/g,'\n').split('\n').map(l=>l.trim()).filter(Boolean).slice(0,3)
 if(lines.length){
   ctx.fillStyle='#fff'
   ctx.textAlign='center'
   ctx.textBaseline='middle'
   let px=lines.length===1?20:lines.length===2?15:12
   const setFont=(sz:number)=>{ctx.font=`700 ${sz}px "Nirmala UI","Segoe UI",system-ui,sans-serif`}
   setFont(px)
   while(px>9&&lines.some(l=>ctx.measureText(l).width>118)){px--;setFont(px)}
   const step=px+4
   const startY=32-((lines.length-1)*step)/2
   lines.forEach((l,i)=>ctx.fillText(l,64,startY+i*step))
 }
 const data=ctx.getImageData(0,0,128,64).data
 let hex=''
 for(let y=0;y<64;y++){
   for(let b=0;b<16;b++){
     let byte=0
     for(let bit=0;bit<8;bit++){
       const idx=(y*128+b*8+bit)*4
       if(data[idx]>=96)byte|=(1<<(7-bit))
     }
     hex+=byte.toString(16).padStart(2,'0').toUpperCase()
   }
 }
 return hex
}
const fmt=(v:any,n=2)=>Number.isFinite(v)?v.toFixed(n):'—'
const clock=(t:number)=>[Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t%60)].map(x=>String(x).padStart(2,'0')).join(':')
const raw=(s:Lab)=>s.current?.valid?s.current:null
const sim=(s:Lab)=>s.source==='synthetic'
const isQemu=(s:Lab)=>s.source==='qemu'
const isQemuCircuit=(s:Lab)=>s.source==='qemu'&&s.qemuProfile==='virtual'
const isBenchHw=(s:Lab)=>s.source==='hardware'&&Boolean(s.port&&!s.stale&&s.diagnostics?.fw_ver?.toLowerCase().includes('bench'))
const isInteractive=(s:Lab)=>sim(s)||isQemuCircuit(s)
const sourceLabel=(src:string,t:typeof APP_TEXT.en)=>src==='synthetic'?t.simulation:src==='qemu'?t.virtualEsp32:t.usbEsp32
const date=(t:string,_lang?:string)=>new Date(t).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'short'})
const asNum=(value:string,min:number,max:number)=>Math.min(max,Math.max(min,Number(value)||min))
const stateLabel=(s:string,_lang?:string)=>{
  const map=APP_TEXT.en.states as Record<string,string>
  return map[s]||(s?s[0]+s.slice(1).toLowerCase():'')
}
const risk=(r:Sample|null,_lang?:string)=>{
  const k=APP_TEXT.en.risk
  if(!r)return k.unavailable
  if(r.state==='FAULT')return k.faultLatched
  if(!r.valid)return k.unavailable
  if(r.warn)return k.tempWarning
  const ai=r.ai??(r.hw_ai?.valid?r.hw_ai:null)
  return !ai?k.collecting:ai.votes>ai.trees/2?k.rapidRise:k.stableTrend
}
const getPartCopy=(p:typeof PARTS[number],_lang?:string)=>p

function Stats({s,footer}:{s:Lab,footer?:React.ReactNode}){
 const lang=useLang(),sig=SIGNAL_LABELS[lang],r=raw(s)
 if(!r)return null
 const shownSoc=r.soc??r.soc_ekf??null
 const pct=Math.max(0,Math.min(100,Number(shownSoc??0)))
 const tiles=[
  {label:r.soc==null&&r.soc_ekf!=null?'SoC (EKF)':sig.soc.name,value:fmt(shownSoc,1),unit:sig.soc.unit,charge:true},
  {label:sig.v.name,value:fmt(r.v,3),unit:sig.v.unit},
  {label:sig.i.name,value:fmt(r.i!=null?1000*r.i:null,0),unit:sig.i.unit},
  {label:sig.w.name,value:fmt(r.w,3),unit:sig.w.unit},
  {label:sig.tc.name,value:fmt(r.tc,1),unit:sig.tc.unit},
  {label:sig.ta.name,value:fmt(r.ta,1),unit:sig.ta.unit}
 ]
 const eAi=s.embeddedAi
 const rng=s.rangeAnalytics
 return <section className="inspector-section bench-card telemetry-stack" aria-labelledby="readings-title">
  <h2 className="inspector-heading" id="readings-title">Live readings</h2>
  <div className="telemetry-grid">{tiles.map(({label,value,unit,charge})=><div className="telemetry-cell" key={label}>
   <span>{label}</span>
   <strong>{value} <small>{unit}</small></strong>
   {charge&&shownSoc!=null&&<div className="battery-pill-meter" role="progressbar" aria-label={sig.soc.name} aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}>
    <i style={{width:pct+'%'}}/>
   </div>}
  </div>)}</div>
  {(r.soc_conf!=null||r.ekf_bias!=null||eAi?.valid||rng?.estRuntimeMinActive!=null)&&<dl className="diag-strip">
   {r.soc_conf!=null&&<><dt>EKF confidence</dt><dd>{fmt(r.soc_conf,0)}% (unverified cell)</dd></>}
   {r.ekf_bias!=null&&<><dt>EKF bias est.</dt><dd>{fmt(r.ekf_bias,1)} mA</dd></>}
   {rng?.estRuntimeMinActive!=null&&<><dt>Est. runtime</dt><dd>{fmt(rng.estRuntimeMinActive,1)} min</dd></>}
   {eAi?.valid&&<><dt>Embedded AI</dt><dd>{eAi.ver} · {eAi.votes}/100 ({eAi.us} µs)</dd></>}
  </dl>}
  {footer}
 </section>
}

const signalColors={i:[1000,'#128867'],tc:[1,'#e4723a'],ta:[1,'#3984d3'],v:[1,'#4382d8'],w:[1,'#9760be'],soc:[1,'#159b78']} as const
type Sig=keyof typeof signalColors
type ChartProps={rows:HistoryPoint[],kind?:Sig,label?:string,offline?:boolean,className?:string,tabs?:React.ReactNode}
function Chart({rows,kind='i',label,offline=false,className='',tabs}:ChartProps){
 const lang=useLang(),t=APP_TEXT[lang],sig=SIGNAL_LABELS[lang]
 const heading=label||t.liveReadings
 const [key,select]=useState<Sig>(kind),[hover,focus]=useState<number|null>(null)
 // Match the SVG coordinate system to the rendered plot so Elvan Sans keeps its proportions.
 const plot = useRef<SVGSVGElement>(null)
 const [{width,height},resize] = useState({width:786,height:177})
 React.useLayoutEffect(()=>{
   if(!plot.current)return
   const observer = new ResizeObserver(([entry])=>{
     const {width,height} = entry.contentRect
     if(width && height) resize({width,height})
   })
   observer.observe(plot.current)
   return ()=>observer.disconnect()
 },[tabs])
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
 return <section className={'category-card static-card panel chart '+className}>
  <div className="panelhead">{tabs||<h2 className="cat-title"><ChartSpline/>{title}</h2>}
   <div className="row"><Picker label={t.metricAria(heading)} value={key} onChange={value=>select(value as Sig)}
    options={(['i','tc','v','w','soc'] as Sig[]).map(k=>({value:k,label:sig[k].name+' ('+sig[k].unit+')'}))}/></div></div>
  <div className="chart-body">
  <div className="chartlegend">{defs.map(k=><span key={k}><i style={{background:signalColors[k][1]}}/>{sig[k].name} <b>{last?.valid&&last[k]!=null&&(!offline||near)?fmt(last[k]!*factor,key==='i'?0:key==='tc'?1:3):'—'} {sig[k].unit}</b></span>)}<em>{near?clock(near.ms/1000):offline?t.historyOnly:t.window60s}</em></div>
  <div className="plot"><svg ref={plot} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t.overTimeAria(title)} onPointerMove={e=>{const b=e.currentTarget.getBoundingClientRect();focus((e.clientX-b.left)*width/b.width)}} onPointerLeave={()=>focus(null)}>
    {Array.from({length:divisions+1},(_,j)=>{
      const value=high-(high-low)*j/divisions
      return <g key={j}><path className="grid" d={`M${left} ${y(value)}H${right}`}/><text x={left-8} y={y(value)+4} textAnchor="end">{fmt(value,high-low<1?2:high-low<8?1:0)}</text></g>
    })}
    {Array.from({length:ticks+1},(_,j)=><text key={j} textAnchor="middle" x={left+(right-left)*j/ticks} y={height-5}>{Math.round(start+j*60/ticks)}s</text>)}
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
  </div>
 </section>
}

type CircuitProps={tabs?:React.ReactNode,act:Command,s:Lab,select:(id:string)=>void,selected:string,net:string,inspect:(id:string)=>void}
function Circuit({s,select,selected,net,inspect,act,tabs}:CircuitProps){
 const lang=useLang(),t=APP_TEXT[lang]
 const [zoom,setZoom]=useState(1)
 const svg=useRef<SVGSVGElement>(null)
 const hit=(el:Element,closeExpand:()=>void)=>{
   if(el.closest('[data-part], [data-net]'))closeExpand()
   const btn=el.closest('[data-press]')?.getAttribute('data-press')
   if(btn&&(isInteractive(s)||isBenchHw(s))&&!selected){if(btn==='switch'){if(isInteractive(s))act('wire','plus')}else act(btn);return}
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
   const screen=!lit('sda')||!lit('scl')?['I²C OPEN']:s.oled&&!s.oled.ok?['OLED OFF']:!local?['NO DATA']:!local.valid?['FAULT',local.reason||'SENSOR LOST']:
    [local.state==='RUNNING'?local.mode:local.state,fmt(local.v)+' V',fmt(local.i!=null?local.i*1000:null,0)+' mA',fmt(local.tc,1)+' °C']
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
 },[s.id,s.local?.seq,s.local?.valid,s.local?.state,s.local?.mode,s.paused,wiresKey,net,selected,zoom])
 const guide=<Disclosure className="wire-key" label={t.wireKey} hint={zoom>1?t.dragDiagram:undefined}>
   <div className="legend">{t.legendItems.map(([c,n])=><span key={n}><i style={{background:c}}/>{n}</span>)}<span><i className="dashed"/>{t.checkFirst}</span></div>
   <div className="footnote"><MousePointer2/>{(isInteractive(s)||isBenchHw(s))&&!selected?t.footnoteSim:t.footnoteSelected}</div>
 </Disclosure>
 return <CircuitCard
   svgRef={svg}
   title={tabs||<h2 className="cat-title"><Cpu/>{t.circuitView}</h2>}
   dialogLabel={t.circuitView}
   zoomInLabel={t.zoomIn}
   zoomOutLabel={t.zoomOut}
   fitLabel={t.fitCircuit}
   expandLabel={t.expandCircuit}
   closeLabel={t.close}
   ariaLabel={t.diagramAria}
   onZoomChange={setZoom}
   onSvgClick={(e,closeExpand)=>hit(e.target as Element,closeExpand)}
   onSvgKeyDown={(e,panBy)=>{
     if(e.key==='Enter'||e.key===' '){e.preventDefault();hit(e.target as Element,()=>{})}
     if(zoom>1&&e.key.startsWith('Arrow')){
       e.preventDefault()
       panBy(e.key==='ArrowLeft'?-40:e.key==='ArrowRight'?40:0,e.key==='ArrowUp'?-40:e.key==='ArrowDown'?40:0)
     }
   }}
   footer={guide}
 >
   <g dangerouslySetInnerHTML={diagram}/>
 </CircuitCard>
}


function Choices({children,label,kind}:{children:React.ReactNode,label:string,kind:string}){
 const group=useRef<HTMLDivElement>(null)
 const count=React.Children.toArray(children).length||2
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
   <M3Slider id="motor-load" min={0} max={100} step={1} value={displayed}
     aria-label={t.motorDrag} aria-valuetext={displayed+'%'}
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

function Control({s,act,reset,readings,busy=false,onQemuAction}:{
 s:Lab,act:Command,reset:()=>void,readings:React.ReactNode,
 busy?:boolean,
 onQemuAction?:(action:'qemu:restart'|'qemu:stop')=>void
}){
 const lang=useLang(),t=APP_TEXT[lang],cases=CASES_TEXT[lang]
 const l=s.local??{state:'READY',mode:'OFF',warn:false,eco:false,reason:'',motor_a:false,motor_b:false,valid:false}
 const run=l.state==='RUNNING',fault=l.state==='FAULT'
 const loadVal=s.load??50
 const problem=s.scenario!=='normal'||loadVal!==50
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
 const showMessage=fault||l.warn||s.paused||!s.ready||s.wires.length>0||run
 const desc=fault&&l.reason==='Low voltage'&&!problem&&!s.wires.length&&!s.ready?projectCopy[lang].weak:fault?(!s.ready?t.descRestoreInputs:t.descClearLatch):l.warn?t.descHeatWarn:
   run&&s.wires.some(n=>['a','b','ma','mb','stby','vm'].includes(n))?t.descMotorPathOpen:
   run?(l.eco?t.descMotorAOnly:t.descBothMotors):!s.ready?t.restoreBeforeStart:t.descPressArm
 return <>
   <section className="inspector-section bench-card control-dock drive-card" aria-labelledby="drive-title">
     <div className="between">
       <h2 className="inspector-heading" id="drive-title">Drive controls</h2>
       <time className="run-time" aria-label="Elapsed time">{clock(s.sec)}</time>
     </div>
     <div className="player-transport-row" role="group" aria-label="Player controls">
       <button type="button" className="icon player-circle" title={t.newRun} aria-label={t.newRun} onClick={reset}><RotateCcw/></button>
       <button type="button" id="arm" className="player-hero-btn" data-tone={run?'stop':fault?'warn':'start'}
         disabled={s.wires.includes('arm')||(!run&&!s.ready)} onClick={()=>act('arm')}>
         {run?<Square/>:fault?<RefreshCw/>:<Power/>}
         <span>{run?'Stop':fault?'Reset fault':'Start'}</span>
       </button>
       <button type="button" className="icon player-circle emergency-circle" disabled={!run} aria-label={t.emergencyStop} title={t.emergencyStop} onClick={()=>act('fault','stop')}><ShieldAlert/></button>
     </div>
     <LoadSlider value={loadVal} act={act} key={s.id}/>
     <div className="session-options-bar">
       <div className="mode-switch-pill" role="group" aria-label={t.thMode}>
         <button id="normal" type="button" className={!desired?'chosen':''} disabled={!canChoose} aria-pressed={!desired} onClick={()=>requestMode(false)}><Activity/>{t.normal}</button>
         <button id="eco" type="button" className={desired?'chosen':''} disabled={!canChoose} aria-pressed={desired} onClick={()=>requestMode(true)}><Zap/>{t.eco}</button>
       </div>
       <div className="session-options-right">
         {sim(s)&&<Picker label={t.simSpeed} value={String(s.speed)} onChange={v=>act('speed',Number(v))}
           options={[1,5,20,60].map(n=>({value:String(n),label:n+'×'}))}/>}
         <Picker className="fault-picker" label={t.faultTests} value={s.scenario} onChange={v=>{if(v==='__usb__')void act('wire','usb');else void act('fault',v)}}
           options={[
             ...Object.entries(cases).map(([id,label])=>({value:id,label:id==='normal'?t.faultTests:label,
               disabled:(id==='over'||id==='stall')&&!(l.motor_a||l.motor_b)})),
             {value:'__usb__',label:s.link?t.unplugUsb:t.restoreUsb}
           ]}/>
       </div>
     </div>
     {!sim(s)&&isQemu(s)&&onQemuAction&&<div className="qemu-board-strip">
       <span>Virtual ESP32</span>
       <div className="qemu-board-actions">
         <button type="button" disabled={busy} onClick={()=>onQemuAction('qemu:restart')}><RefreshCw/>Restart</button>
         <button type="button" className="qemu-power-off" disabled={busy} onClick={()=>onQemuAction('qemu:stop')}><Power/>Power off</button>
       </div>
     </div>}
     {showMessage&&<p role="status" className={'message '+(fault?'warntext':'')}>{fault&&<b>{translateBackendText(l.reason,lang)}. </b>}{desc}{s.paused&&' '+t.timePaused}</p>}
     {problem&&<div className="recovery" data-fault={s.scenario!=='normal'}><span>{s.scenario!=='normal'?cases[s.scenario]:t.motorDrag}</span>
       <button onClick={()=>act('restore')}><RotateCcw/>{t.restoreInputs}</button></div>}
   </section>
   {readings}
 </>
}



function VirtualHardware({s,act,go,reset,readings}:{
 s:Lab,act:Command,go:(i:number)=>void,reset:()=>void,readings:React.ReactNode
}){
 const tool=(window as any).bmsBoard
 const [status,setStatus]=useState<any>(null)
 const [working,setWorking]=useState(false)
 const [err,setErr]=useState('')
 useEffect(()=>{
   if(!tool?.status)return
   let live=true
   const read=()=>tool.status().then((q:any)=>{if(live&&q)setStatus(q)}).catch(()=>{})
   read()
   const offStatus=tool.onStatus?.((q:any)=>{if(live&&q)setStatus(q)})
   const timer=window.setInterval(read,900)
   return ()=>{live=false;offStatus?.();clearInterval(timer)}
 },[s.port,s.source])

 const rt=status?.qemu?.runtime
 const dev=status?.qemu?.device
 const running=Boolean((s.source==='qemu'&&s.port)||dev?.running)
 const busy=Boolean(status?.busy||working)

 async function runQemu(action:string,options:Record<string,any>={}){
   if(!tool?.run||busy)return
   setErr('');setWorking(true)
   try{
     const res=await tool.run(action,'','',{profile:localStorage.getItem('bms-qemu-profile')==='production'?'production':'virtual',...options})
     if(res){setStatus(res);if(res.error)setErr(res.error)}
   }catch{setErr('Could not control Virtual ESP32. Check Studio.')}
   finally{setWorking(false)}
 }

 const driving=running&&isQemuCircuit(s)
 if(driving)return <Control s={s} act={act} readings={readings} reset={reset} busy={busy} onQemuAction={a=>void runQemu(a)}/>
 const tileAction=!rt?.available
   ?{label:busy?'Installing':'Install',icon:<Download/>,tone:'boot' as const,fn:()=>runQemu('qemu:install'),disabled:busy}
   :!dev?.flashed
   ?{label:busy?'Flashing':'Flash',icon:<Play/>,tone:'boot' as const,fn:()=>runQemu('qemu:restore-bundled',{profile:'virtual'}),disabled:busy}
   :{label:busy&&!running?'Starting':'Start',icon:<Power/>,tone:'boot' as const,fn:()=>runQemu('qemu:start'),disabled:busy||running}
 return <>
  <section className="inspector-section bench-card control-dock board-controls">
   <h2 className="inspector-heading">Virtual board</h2>
   {s.port&&s.stale&&<M3Progress aria-label="Waiting for the board"/>}
   {!tool?<p>Use the Windows app to run virtual firmware.</p>:<div className="inside hardware">
     <div className="player-transport-row" role="group" aria-label="Virtual board controls">
       <button type="button" className="icon player-circle" title="Restart Virtual ESP32" aria-label="Restart" disabled={busy||!running} onClick={()=>void runQemu('qemu:restart')}><RefreshCw/></button>
       <button type="button" className="player-hero-btn" data-tone={running?'stop':'start'} disabled={running?busy:tileAction.disabled}
         onClick={()=>void (running?runQemu('qemu:stop'):tileAction.fn())}>
         {running?<><Square/><span>Stop</span></>:<>{tileAction.icon}<span>{tileAction.label}</span></>}
       </button>
       <button type="button" className="icon player-circle" title="Open Firmware Studio" aria-label="Studio" onClick={()=>go(6)}><Code2/></button>
     </div>
     {dev?.flashCorrupt&&<p role="alert" className="warntext">Virtual flash is corrupted.</p>}
     {!rt?.available&&<button type="button" className="full" disabled={busy} onClick={()=>runQemu('qemu:import-local')}>Import local QEMU…</button>}
     {running&&s.qemuProfile==='production'&&<>
       <div className="notice"><Info/>Running unmodified production firmware on a bare virtual ESP32 (no external sensors attached; "INA219 unavailable" is expected).</div>
       <dl><dt>Controller</dt><dd>{s.current?.state?stateLabel(s.current.state,'en'):'—'}</dd><dt>Accepted frames</dt><dd>{s.total}</dd><dt>Rejected lines</dt><dd>{s.bad}</dd></dl>
     </>}
   </div>}
  </section>
  {tool&&<section className="inspector-section bench-card board-details-card">
    <h2 className="inspector-heading">Board details</h2>
    <dl>
      <dt>QEMU runtime</dt><dd>{rt?.available?'Espressif QEMU 9.2.2':'Not installed'}</dd>
      <dt>Virtual flash</dt><dd>{dev?.flashCorrupt?'Corrupted':dev?.flashed?(dev.firmwareLabel||'Flashed'):'Blank'}</dd>
      <dt>Mode</dt><dd>{s.qemuProfile==='production'?'Production bare board':dev?.flashed?'Virtual sensor circuit':'Not booted'}</dd>
    </dl>
  </section>}
  {tool&&(busy||err||status?.error||status?.log)&&<section className="inspector-section bench-card terminal-card" aria-label="Terminal output">
    <FlashTerminal status={status} busy={busy} error={err} compact defaultOpen />
    {(err||status?.error)&&<p className="warntext" role="alert">{err||status?.error}</p>}
  </section>}
  {readings}
 </>
}

function Hardware({s,act,go,readings}:{s:Lab,act:Command,go:(i:number)=>void,readings:React.ReactNode}){
 const lang=useLang(),t=APP_TEXT[lang]
 const [list,ports]=useState<any[]>([]),[port,pick]=useState('')
 const [baud]=useState(()=>Number(localStorage.getItem('bms-serial-baud')||115200)||115200)
 const [autoUsb,setAutoUsb]=useState(()=>localStorage.getItem('bms-hw-auto')!=='0')
 const [motorWiredAck,setMotorWiredAck]=useState(false)
 const [batteryWiredAck,setBatteryWiredAck]=useState(false)
 const [oledDraft,setOledDraft]=useState('')
 const [oledBusy,setOledBusy]=useState(false)
 const [oledNotice,setOledNotice]=useState('')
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
     if(autoUsb && !s.port && !connecting.current && usb.length===1){
       const candidate=usb[0].port
       if(candidate && candidate!==skipAuto.current){
         connecting.current=true
         void act('connect',{port:candidate,baud}).finally(()=>{connecting.current=false})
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
 const benchHw=isBenchHw(s)
 const l=s.local??{state:'READY',mode:'OFF',warn:false,eco:false,reason:'',motor_a:false,motor_b:false,valid:false}
 const run=l.state==='RUNNING',fault=l.state==='FAULT'
 const steps:[string,boolean][]=[
   [t.stepUsbDetect,usbDetected],
   [t.stepSerialOpen,linkOpen],
   [t.stepTelemetry,framesLive]
 ]
 return <>
 <section className="inspector-section bench-card hw-auto-card">
   <M3Switch className="hw-auto hw-toggle-row" label={t.autoConnectUsb} checked={autoUsb} onChange={toggleAuto}/>
 </section>
 <section className="inspector-section bench-card control-dock hw-usb-controls">
 <div className="between">
   <h2 className="inspector-heading">Serial connection</h2>
   {!s.port&&<span className="hw-scan-status" role="status" aria-live="polite"><RefreshCw aria-hidden="true"/><span>Scanning…</span></span>}
 </div>
 <Picker className="port full" id="choose-port" label={t.serialPortLabel} disabled={!!s.port||!list.length}
   value={port} onChange={pick} options={[{value:'',label:list.length?t.selectPort:t.noPorts},
   ...list.map(p=>({value:p.port,label:p.port+' · '+(p.label||p.name)}))]}/>
 <div className="player-transport-row" role="group" aria-label="USB board controls">
   <button type="button" className="icon player-circle" title={t.refreshPorts} aria-label={t.refreshPorts} onClick={scan}><RefreshCw/></button>
   <button type="button" className="player-hero-btn" data-tone={s.port?'stop':'start'} disabled={!port&&!s.port}
     onClick={()=>{
       if(s.port){ skipAuto.current=s.port; void act('disconnect',s.port) }
       else { skipAuto.current=''; void act('connect',{port,baud}) }
     }}>
     <PlugZap/><span>{s.port?'Disconnect':'Connect'}</span>
   </button>
   <button type="button" className="icon player-circle" title="Open Firmware Studio" aria-label="Studio" onClick={()=>go(6)}><Code2/></button>
 </div>
 </section>
 {benchHw&&<section className="inspector-section bench-card control-dock drive-card" aria-labelledby="hw-drive-title">
   <div className="between">
     <h2 className="inspector-heading" id="hw-drive-title">Bench drive controls</h2>
     <small>{s.diagnostics?.fw_ver}</small>
   </div>
   <div className="player-transport-row" role="group" aria-label="Hardware drive controls">
     <button type="button" className="icon player-circle" title={t.eco} aria-label="Toggle ECO" disabled={fault||l.warn} onClick={()=>act('eco')}><Zap/></button>
     <button type="button" id="arm" className="player-hero-btn" data-tone={run?'stop':fault?'warn':'start'}
       disabled={!run&&!s.ready} onClick={()=>act('arm')}>
       {run?<Square/>:fault?<RefreshCw/>:<Power/>}
       <span>{run?'Stop':fault?'Reset fault':'Start'}</span>
     </button>
     <button type="button" className="icon player-circle emergency-circle" disabled={!run} aria-label={t.emergencyStop} title={t.emergencyStop} onClick={()=>act('fault','stop')}><ShieldAlert/></button>
   </div>
   <div className="session-options-bar">
     <div className="mode-switch-pill" role="group" aria-label={t.thMode}>
       <button id="normal" type="button" className={!l.eco?'chosen':''} disabled={fault||l.warn||!l.eco} aria-pressed={!l.eco} onClick={()=>act('mode','NORMAL')}><Activity/>{t.normal}</button>
       <button id="eco" type="button" className={l.eco?'chosen':''} disabled={fault||l.warn||l.eco} aria-pressed={l.eco} onClick={()=>act('mode','ECO')}><Zap/>{t.eco}</button>
     </div>
   </div>
   <p role="status" className={'message '+(fault?'warntext':'')}>{fault&&l.reason?`${translateBackendText(l.reason,lang)}. `:''}{fault?(!s.ready?t.descRestoreInputs:t.descClearLatch):run?(l.eco?t.descMotorAOnly:t.descBothMotors):t.descPressArm}</p>
 </section>}
 <section className="inspector-section bench-card">
  <div className="between">
    <h2 className="inspector-heading">OLED display test</h2>
    <small>{s.port?'Ready':'Connect USB'}</small>
  </div>
  <label htmlFor="hw-oled-text" className="subtle">Type English or Tamil text to preview on the physical OLED (read-only display):</label>
  <textarea id="hw-oled-text" rows={2} value={oledDraft} disabled={!s.port||oledBusy}
    placeholder="e.g. JEISON BMS or ஜெய்பிரகாஷ்"
    style={{width:'100%',marginTop:6,padding:'8px 10px',borderRadius:8,border:'1px solid var(--outline-variant, #3a4654)',background:'var(--surface-container-low, #121820)',color:'inherit',font:'inherit',resize:'vertical'}}
    onChange={e=>setOledDraft(e.target.value)}/>
  <div className="lab-actions compact" style={{marginTop:8}}>
    <button type="button" disabled={!s.port||oledBusy||!oledDraft.trim()} onClick={async()=>{
      setOledBusy(true);setOledNotice('')
      try{
        await act('oled_bmp',renderOledBitmapHex(oledDraft))
        setOledNotice('Sent to physical OLED.')
      }catch(err:any){setOledNotice(err?.message||'Failed to update OLED.')}
      finally{setOledBusy(false)}
    }}>Send to OLED</button>
    <button type="button" disabled={!s.port||oledBusy} onClick={async()=>{
      setOledBusy(true);setOledNotice('')
      try{await act('oled_mode','BMS');setOledNotice('OLED returned to BMS telemetry.')}
      catch(err:any){setOledNotice(err?.message||'Failed to switch mode.')}
      finally{setOledBusy(false)}
    }}>BMS View</button>
    <button type="button" disabled={!s.port||oledBusy} onClick={async()=>{
      setOledBusy(true);setOledNotice('')
      try{setOledDraft('');await act('oled_text','');setOledNotice('OLED cleared.')}
      catch(err:any){setOledNotice(err?.message||'Failed to clear OLED.')}
      finally{setOledBusy(false)}
    }}>Clear</button>
  </div>
  {oledNotice&&<p className="footnote" role="status" style={{marginTop:6}}>{oledNotice}</p>}
 </section>
 <section className="inspector-section bench-card details-card hw-usb-details">
   <h2 className="inspector-heading">Setup & details</h2>
   <div className="fold-content">
     <ul className="hw-steps" aria-label={t.hwGuideTitle}>
       {steps.map(([label,done])=><li key={label} className={done?'done':''}>
         <CheckCircle aria-hidden="true"/><span>{label}</span>
       </li>)}
     </ul>
     {s.diagnostics?.bare_board&&<div className="notice"><Cpu/>Bare controller verified over USB. Missing sensors report unavailable—never simulated zeros.</div>}
     {!s.note&&!s.port&&<p>{t.hwNoteConnect}</p>}
     <div className="notice"><Info/>{benchHw?'Dual physical + laptop USB bench control active (ARM, ECO, Stop, and OLED display).':t.hwReadOnlyNotice}</div>
     <div className="notice"><Info/><span>For the 30-pin ESP32 DevKit V1 wiring, open <button className="text" onClick={()=>go(1)}>Pin Guide</button>.</span></div>
     <dl>
       <dt>{t.controller}</dt><dd>{s.current?.state?stateLabel(s.current.state,lang):'—'}</dd>
       <dt>{t.motorCommand}</dt><dd>{s.current?.mode?stateLabel(s.current.mode,lang):'—'}</dd>
       <dt>Controller chip</dt><dd>{s.diagnostics?.board?.toUpperCase()||'—'}</dd>
       <dt>Physical flash</dt><dd>{s.diagnostics?.flash_mb?s.diagnostics.flash_mb+' MB':'—'}</dd>
       <dt>Sensors</dt><dd>{s.diagnostics?.bare_board?'Bare USB (none attached)':s.diagnostics?`INA ${s.diagnostics.ina_ok?'OK':'—'} · Cell ${s.diagnostics.cell_ok?'OK':'—'} · Air ${s.diagnostics.air_ok?'OK':'—'}`:'—'}</dd>
       <dt>I²C devices</dt><dd>{s.diagnostics?.i2c_devs?.length?s.diagnostics.i2c_devs.map(a=>'0x'+a.toString(16).toUpperCase()).join(', '):(framesLive?'None detected':'—')}</dd>
       <dt>{t.acceptedFrames}</dt><dd>{s.total}</dd>
       <dt>{t.rejectedLines}</dt><dd>{s.bad}</dd>
     </dl>
     <p>{s.current?.reason?translateBackendText(s.current.reason,lang):t.hwReasonFallback}</p>
     <Disclosure label="Hardware diagnostic stages (10 steps)">
       <ul className="hw-steps">
         {[
           ['1. Controller identified', Boolean(s.diagnostics?.board||usbDetected)],
           ['2. Firmware version ready', Boolean(s.diagnostics?.fw_ver)],
           [`3. Serial link (${s.baud||baud} baud)`, Boolean(linkOpen&&framesLive)],
           ['4. Physical flash capacity', Boolean(s.diagnostics?.flash_mb)],
           ['5. I²C bus discovery', Boolean(s.diagnostics?.i2c_devs&&s.diagnostics.i2c_devs.length>0)],
           ['6. INA219 voltage/current', Boolean(s.diagnostics?.ina_ok)],
           ['7. DS18B20 temperature probes', Boolean(s.diagnostics?.cell_ok&&s.diagnostics?.air_ok)],
           ['8. SSD1306 OLED', Boolean(s.diagnostics?.oled_ok)],
           [benchHw?'9. TB6612FNG driver (dual bench active)':'9. TB6612FNG driver (BENCH_OUTPUTS 0)', benchHw?(l.motor_a||motorWiredAck):motorWiredAck],
           ['10. Protected battery input', batteryWiredAck&&Boolean(s.diagnostics?.ina_ok)]
         ].map(([label,ok])=><li key={String(label)} className={ok?'done':''}><CheckCircle aria-hidden="true"/><span>{label}</span></li>)}
       </ul>
       <div className="lab-actions compact">
         <button type="button" onClick={()=>setMotorWiredAck(v=>!v)} aria-pressed={motorWiredAck}>
           {motorWiredAck?(benchHw?'Motor bench test confirmed':'Motor wiring checked (BENCH_OUTPUTS 0)'):'Confirm TB6612 wiring'}
         </button>
         <button type="button" onClick={()=>setBatteryWiredAck(v=>!v)} aria-pressed={batteryWiredAck}>
           {batteryWiredAck?'Battery protection checked':'Confirm 1S protection wiring'}
         </button>
       </div>
     </Disclosure>
     <ol className="hw-guide-list">{t.hwGuideSteps.map((step,i)=><li key={i}>{step}</li>)}</ol>
     <Disclosure label={t.hwTroubleshootTitle}>
       <ul className="hw-guide-list">{t.hwTroubleshootItems.map(([title,body],i)=><li key={i}><strong>{title}:</strong> {body}</li>)}</ul>
     </Disclosure>
     <p className="footnote">{t.hwPinSummary}</p>
   </div>
 </section>
 {readings}
 </>
}

const PinCard=React.memo(function PinCard({s,act,pin,index,expanded,toggle}:{
 s:Lab,act:Command,pin:readonly string[],index:number,expanded:boolean,toggle:()=>void
}){
 const lang=useLang(),t=APP_TEXT[lang],wireNames=WIRE_NAMES[lang]
 const [net,from,to,note]=pin
 const [body,visible]=usePresence(expanded)
 const [trial,tryPin]=useState(''),[mistake,tell]=useState(false)
 const cut=s.wires.includes(net),gpio=pinMap[net],interactive=isInteractive(s)&&s.nets.includes(net)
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
 const active=row>=0?row:net?p.pins.findIndex((pin:readonly string[])=>pin[0]===net):-1
 return <section className="category-card static-card panel pins component-card" id="pin-inspector">
   <h2 className="inspector-heading">Component</h2>
   <div className="component-row">
     <button aria-label={t.prevPart} className="icon" disabled={!index} onClick={()=>setPart(PARTS[index-1].id)}><ChevronLeft/></button>
     <Picker label={t.component} value={rawPart.id} onChange={setPart}
       options={PARTS.map(x=>({value:x.id,label:getPartCopy(x,lang).name}))}/>
     <button aria-label={t.nextPart} className="icon" disabled={index===PARTS.length-1} onClick={()=>setPart(PARTS[index+1].id)}><ChevronRight/></button>
   </div>
   <div className="between"><h3>{p.part}</h3><small>{index+1} / {PARTS.length}</small></div>
   {rawPart.hold&&<div className="notice amber"><AlertTriangle/>{t.simOnlyWarn}</div>}
   <div className="pinlist-group">
     {p.pins.map((pin:readonly string[],i:number)=><PinCard key={id+'-'+i} s={s} act={act} pin={pin} index={i}
       expanded={i===active} toggle={()=>i===active?onSelect('',-1):onSelect(pin[0],i)}/>)}
   </div>
   <Disclosure label="Component notes">
     <p>{p.intro}</p>
     <p>{isInteractive(s)?t.pinHintSim:s.source==='hardware'?t.pinHintHw:'Start the virtual board to test wires.'}</p>
   </Disclosure>
 </section>
}

function BenchMonitor({s,...controls}:Pick<CircuitProps,'s'|'act'|'select'|'inspect'>){
 const lang=useLang(),t=APP_TEXT[lang]
 const [mode,setMode]=useState<'circuit'|'chart'|'events'>('circuit')
 const tabs=<div role="group" aria-label="Workbench view" className="view-switch">
   <button aria-pressed={mode==='circuit'} onClick={()=>setMode('circuit')}><Cpu/>Circuit</button>
   <button aria-pressed={mode==='chart'} onClick={()=>setMode('chart')}><ChartSpline/>Chart</button>
   <button aria-pressed={mode==='events'} onClick={()=>setMode('events')}><History/>Events</button>
 </div>
 return <div className="bench-monitor">
   {mode==='circuit'?<Circuit s={s} {...controls} selected="" net="" tabs={tabs}/>:mode==='chart'?
     <Chart rows={s.history} offline={s.stale} className="bench-chart" tabs={tabs}/>:
     <section className="category-card static-card panel bench-events">
       <div className="panelhead">{tabs}<span className="subtle">{t.runEvents} · #{s.id}</span></div>
       <div className="events-scroll">{!s.events.length&&<p>No events yet.</p>}{s.events.map((item,i)=><div key={i}><span className="mono">{clock(item.sec)}</span><span>{translateBackendText(item.message,lang)}</span></div>)}</div>
     </section>}
 </div>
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
  band:'Thermal limits',warn:'Limit B',stop:'Stop',weak:'Start a new run with more charge.'
 }
}
function ProjectCheck(){
 const lang=useLang(),p=projectCopy[lang],t=APP_TEXT[lang]
 const [result,setResult]=useState<Check|null>(null),[pending,setPending]=useState(false),[failed,fail]=useState(false)
 async function run(){
   setPending(true);fail(false);setResult(null)
   try{
     const response=await fetch('/api/project-check',{signal:AbortSignal.timeout(5000)})
     if(!response.ok)throw Error()
     setResult(await response.json())
   } catch{fail(true)} finally{setPending(false)}
 }
 return <section className="category-card static-card panel check-panel">
   <h2 className="cat-title"><FlaskConical/>{p.check}</h2>
   <p>{p.intro}</p>
   <button className="primary" disabled={pending} onClick={run}>{result?<RotateCcw/>:<Play/>}{pending?p.busy:result?p.again:p.run}</button>
   {pending&&<progress aria-label={p.busy}/>}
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
   <div className="panelhead"><h2 className="cat-title"><Car/>{t.virtualEvRange}</h2><span className="status">{isQemu(s)?t.virtualEsp32:t.scenario}</span></div>
   {!isInteractive(s)?<p>{p.hwRange}</p>:<div className="inside">
    <div className="pair result">{([[t.normal,a],[t.eco,b]] as const).map(([name,km])=>
      <div key={name}><label>{name}</label><strong>{charge==null||pack<=0?'—':fmt(km,1)} <small>{t.km}</small></strong></div>)}</div>
    <div className="trip-note"><strong>{p.tripLabel(trip)}</strong><span>{note}</span></div>
    <Disclosure className="range-options" label={t.rangeSettings}>
      <p>{t.evRangeNote}</p>
      <div className="pair">{([['pack',t.packKwh],['trip',p.trip],['normal',t.normalWhKm],['eco',t.ecoWhKm]] as const).map(([key,label])=>
        <label key={key}>{label}<input type="number" min="0.1" max="9999" step="any" inputMode="decimal"
          value={settings[key]||''} onChange={e=>setSettings({...settings,[key]:asNum(e.target.value,0,9999)})}/></label>)}</div>
      {s.rangeAnalytics?.evPhysics?.cycles && <>
        <p className="hint-note">Projected EV drive-cycle physics (1650 kg ref vehicle · {s.rangeAnalytics.evPhysics.assumptions?.packKwh??40} kWh ref pack · separate from 1S bench demo):</p>
        <div className="table-scroll"><table><thead><tr><th>Cycle</th><th>Normal Wh/km</th><th>ECO Wh/km</th><th>Saved</th></tr></thead>
        <tbody>{(['urban','highway','mixed'] as const).map(prof=>{
          const c=s.rangeAnalytics?.evPhysics?.cycles?.[prof]; if(!c)return null
          return <tr key={prof}><td>{prof[0].toUpperCase()+prof.slice(1)}</td><td>{fmt(c.normal.whPerKm,1)}</td><td>{fmt(c.eco.whPerKm,1)}</td><td>{fmt(c.savingsPct,1)}%</td></tr>
        })}</tbody></table></div>
      </>}
      <button className="text" onClick={()=>setSettings(defaults)}><RotateCcw/>{p.reset}</button>
    </Disclosure>
   </div>}
 </section>
}

const aiText={
 en:{
  overview:'Overview',title:'Thermal AI',data:'Elvan AI · Simulated training',local:'Elvan AI · Local model',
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
 }
}
const previewOn=(s:Lab)=>isInteractive(s)||!!s.preview
function Insights({s,act}:{s:Lab,act:Command}){
 const lang=useLang(),a=aiText[lang],t=APP_TEXT[lang],r=raw(s),ai=r?.ai
 const rep=s.report,f=rep.forest,local=rep.origin==='research'
 const eAi=s.embeddedAi,tr=s.thermalRisk,tHist=s.thermalHistory||[]
 const percent=(n:number,d:number)=>d?fmt(n/d*100,1)+'%':'—'
 const shownVotes=eAi?.valid?eAi.votes:ai?.votes
 const shownTrees=eAi?.valid?eAi.trees:ai?.trees??100
 const shownSlope=eAi?.valid?eAi.slope:ai?.slope
 return <div className="analytics-bento insights">
 <section className="category-card static-card panel trend">
  <div className="panelhead"><h2 className="cat-title"><BrainCircuit/>{a.live}</h2><span className="status">{eAi?.valid?`ESP32 ${eAi.ver} · ${eAi.us} µs`:local?a.local:isQemu(s)?t.virtualEsp32+' · '+a.data:a.data}</span></div>
  <div className="inside">
   <h3 role="status">{!previewOn(s)&&!eAi?.valid?a.off:(tr?`${tr.level} · ${risk(s.current,lang)}`:risk(s.current,lang))}</h3>
   {shownVotes!=null?<><div className="between"><span>{a.votes}</span><b>{shownVotes} / {shownTrees}</b></div>
    <div className="vote-scale" aria-hidden="true"><i style={{width:100*shownVotes/shownTrees+'%'}}/></div></>:<p>{!isInteractive(s)&&!s.link?a.connect:previewOn(s)?a.waiting:a.about}</p>}
   <dl><dt>{a.slope}</dt><dd>{shownSlope!=null?fmt(shownSlope,3)+' °C/s':'—'}</dd>
    <dt>{a.difference}</dt><dd>{r&&r.tc!=null&&r.ta!=null?fmt(r.tc-r.ta,2)+' °C':'—'}</dd>
    {tr?.tteCutoffS!=null&&<><dt>Est. time to 45 °C</dt><dd>{fmt(tr.tteCutoffS,1)} s</dd></>}
    {eAi&&<><dt>Embedded latency</dt><dd>{eAi.valid?`${eAi.us} µs (streak ${eAi.streak})`:'Suspended'}</dd></>}
   </dl>
   {tr?.reasons?.length?<p>{tr.reasons.join(' · ')}</p>:null}
   <p>{local?a.research:a.demo}</p>
   {tHist.length>0&&<Disclosure label={`Thermal risk history (${tHist.length})`}>
    <dl>{tHist.slice(0,6).map((h,idx)=><React.Fragment key={idx}><dt>{clock(h.sec)} · {h.level}</dt><dd>{h.votes}/100 · {h.reason}</dd></React.Fragment>)}</dl>
   </Disclosure>}
   {isInteractive(s)?<div className="row">
    {sim(s)&&s.paused&&<button onClick={()=>act('pause',false)}><Play/>{a.pause}</button>}
    {s.scenario==='normal'?<button disabled={!s.link} onClick={()=>act('fault','heat')}><Thermometer/>{a.test}</button>:<button onClick={()=>act('restore')}><RotateCcw/>{t.restoreInputs}</button>}
   </div>:<button aria-pressed={!!s.preview} disabled={!s.link} onClick={()=>act('preview',!s.preview)}><Usb/>{s.preview?a.stop:a.start}</button>}
  </div>
 </section>
 <Chart rows={s.history} kind="tc" label={t.temperatureChart} offline={s.stale}/>
 <section className="category-card static-card panel">
  <h2 className="cat-title"><ChartSpline/>{a.results}</h2>
  <div className="inside">
   <div className="ai-scores">{[[a.recall,percent(f.tp,f.tp+f.fn)],[a.precision,percent(f.tp,f.tp+f.fp)],['F1',percent(2*f.tp,2*f.tp+f.fn+f.fp)]].map(([label,v])=><div key={label}><strong>{v}</strong><span>{label}</span></div>)}</div>
   <p>{f.tp} / {f.tp+f.fn} {a.detected} · {f.fn} {a.miss} · {f.fp} {a.false}</p>
   <Disclosure label={t.aiMethod}><p>{rep.trainRuns} {a.runs} · {rep.testRuns} {a.separate} · {rep.test} {a.held}</p><p>{a.method} {a.about}</p><p>Firmware applies a 2-frame persistence &amp; plausibility gate to cut quantized DS18B20 (0.0625 °C) noise false alerts (synthetic holdout only).</p>
    <div className="table-scroll"><table><thead><tr><th>{t.thModel}</th><th>{t.thDetected}</th><th>{t.thMissed}</th><th>{t.thFalseAlerts}</th></tr></thead>
    <tbody>{['forest','rule'].map(k=><tr key={k}><td>{k==='forest'?t.randomForest:t.slopeRule}</td><td>{rep[k].tp}</td><td>{rep[k].fn}</td><td>{rep[k].fp}</td></tr>)}</tbody></table></div>
   </Disclosure>
  </div>
 </section>
 <Training/>
 </div>
}

function RunStatus({s}:{s:Lab}){
 const lang=useLang(),t=APP_TEXT[lang],current=raw(s)
 const x=s.totals.NORMAL,y=s.totals.ECO
 const estimate=x.seconds>0&&y.seconds>0&&x.wh>0?(1-(y.wh/y.seconds)/(x.wh/x.seconds))*100:null
 return <div className="analytics-bento">
 <RangePlan s={s}/>
 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><Zap/>{t.energyComparison}</h2></div>
 {!isInteractive(s)?<p>{projectCopy[lang].hwPower}</p>:<div className="inside"><div className="table-scroll"><table><thead><tr><th>{t.thMode}</th><th>{t.thTime}</th><th>{t.thEnergy}</th><th>{t.thMean}</th></tr></thead><tbody>{Object.entries(s.totals).map(([mode,tot])=><tr key={mode}><td>{stateLabel(mode,lang)}</td><td>{fmt(tot.seconds,0)} s</td><td>{fmt(tot.wh*1000,2)} mWh</td><td>{tot.seconds?fmt(tot.wh*3600/tot.seconds,3)+' W':'—'}</td></tr>)}</tbody></table>
 </div><p>{estimate==null?t.energyEmpty:t.energySummary(fmt(Math.abs(estimate),1),estimate>=0)} {t.energyExcluded}</p></div>}</section>

 <section className="category-card static-card panel"><div className="panelhead"><h2 className="cat-title"><BatteryMedium/>{t.batteryEstimates}</h2></div>
 <div className="inside"><dl>
 <dt>{t.startingCharge}</dt><dd>{s.initial!=null?s.initial+'%':t.unknown}</dd><dt>{t.discharged}</dt><dd>{current?.ah!=null?fmt(current.ah*1000,3)+' mAh':'—'}</dd>
 <dt>{t.energyUsed}</dt><dd>{current?fmt(current.wh,5)+' Wh':'—'}</dd><dt>{t.runtimePresentLoad}</dt><dd>{s.rangeAnalytics?.estRuntimeMinActive!=null?fmt(s.rangeAnalytics.estRuntimeMinActive,1)+' min':current&&(current.soc??current.soc_ekf)!=null&&current.i!=null&&current.i>.005&&current.state==='RUNNING'?fmt(2.5*(current.soc??current.soc_ekf!)/100/current.i,2)+' h':'—'}</dd>
 {s.batteryAnalytics&&<><dt>Cumulative ({sourceLabel(s.batteryAnalytics.source,t)})</dt><dd>{fmt(s.batteryAnalytics.cumulativeAh,4)} Ah · {fmt(s.batteryAnalytics.equivalentCycles,3)} cycles</dd></>}
 </dl><Disclosure label="Electrical & SoH details"><dl><dt>{t.loadBus}</dt><dd>{current?fmt(current.bus,3)+' V':'—'}</dd><dt>{t.shuntDrop}</dt><dd>{current?fmt(current.shunt_mV,2)+' mV':'—'}</dd>
 <dt>Internal resistance</dt><dd>{s.batteryAnalytics?.resistance.r_int_ohm!=null?fmt(s.batteryAnalytics.resistance.r_int_ohm,3)+' Ω (step)':'Requires ≥50 mA step'}</dd>
 <dt>{t.stateOfHealth}</dt><dd>{s.batteryAnalytics?.sohPct!=null?fmt(s.batteryAnalytics.sohPct,1)+'%':'Insufficient data'}</dd>
 <dt>RUL research</dt><dd>{s.batteryAnalytics?.rulCycles!=null?`${s.batteryAnalytics.rulCycles} cycles`:'Insufficient multi-cycle history'}</dd></dl>
 <p>{s.batteryAnalytics?.sohNote||t.batteryCaveat}</p></Disclosure></div></section>
 <ProjectCheck/>
 </div>
}


function Archive({s}:{s:Lab}){
 const lang=useLang(),t=APP_TEXT[lang]
 const [runs,setRuns]=useState<any[]>([]),[selected,pick]=useState<number|null>(null),[recording,load]=useState<any>(null)
 const [filter,setFilter]=useState<'all'|'qemu'|'hardware'>('all')
 const [error,setError]=useState('')
 async function refresh(){
   try{
     const response=await fetch('/api/runs')
     if(!response.ok)throw Error()
     const all=await response.json()
     setError('');setRuns(all)
   }
   catch{setError(t.errHistoryOpen)}
 }
 useEffect(()=>{refresh()},[s.id])
 const shownRuns=filter==='all'?runs:runs.filter(r=>r.source===filter)
 const id=shownRuns.find(r=>r.id===selected)?.id??shownRuns[0]?.id
 const run=recording?.run===id?recording:null
 useEffect(()=>{if(!id)return;let live=true;load(null)
   fetch('/api/run/'+id+'.json').then(r=>{if(!r.ok)throw Error();return r.json()})
     .then(r=>{if(live){load(r);setError('')}}).catch(()=>{if(live)setError(t.errSessionUnavail)})
   return ()=>{live=false}
 },[id,runs])
 const valid=run?.samples.filter((r:Sample)=>r.valid)||[]
 const peak=(key:'tc'|'i',f=1)=>valid.length?fmt(valid.reduce((v:number,r:Sample)=>r[key]!=null?Math.max(r[key]!,v):v,-Infinity)*f):'—'
 return <div className="archive history-split"><section className="category-card static-card panel runlist"><div className="panelhead"><h2 className="cat-title"><Database/>{t.savedRuns}</h2><button className="icon" title={t.refreshRuns} aria-label={t.refreshRuns} onClick={refresh}><RefreshCw/></button></div>
 <Choices label="Filter history by source" kind="archive-filter">
   <button aria-pressed={filter==='all'} onClick={()=>setFilter('all')}>All</button>
   <button aria-pressed={filter==='qemu'} onClick={()=>setFilter('qemu')}>Virtual</button>
   <button aria-pressed={filter==='hardware'} onClick={()=>setFilter('hardware')}>USB</button>
 </Choices>
 <div className="runbuttons">{shownRuns.map(r=><button key={r.id} className={r.id===id?'chosen':''} onClick={()=>pick(r.id)}><strong>#{r.id} · {sourceLabel(r.source,t)}</strong><span>{date(r.started,lang)} · {t.framesCount(r.n)}</span></button>)}</div>
 </section>
 <div className="history-detail">
 {!error&&!shownRuns.length&&<section className="category-card static-card panel empty-runs">
   <History/><h2>No saved runs</h2>
   {filter==='all'?<a className="button" href="/">Open Workbench <ChevronRight/></a>:<button onClick={()=>setFilter('all')}>Show all runs</button>}
 </section>}
 {error&&<div className="notice amber">{error}</div>}{run&&<><div className="category-card static-card panel">
 <div className="panelhead"><h2 className="cat-title">{t.runNumber(id,sourceLabel(run.source,t))}</h2>
 <div className="row exports noPrint">
 <a className="button" href={'/api/run/'+id+'.csv'} download={true}><Download/>CSV</a>
 <a className="button" href={'/api/run/'+id+'.json'} download={true}>JSON</a>
 <button className="primary" onClick={()=>window.print()}><Printer/>{t.printPdf}</button></div></div>
 <div className="inside">
 <div className="triple result"><div><label>{t.peakCellTemp}</label><strong>{peak('tc')} <small>°C</small></strong></div><div><label>{t.peakCurrent}</label><strong>{peak('i',1000)} <small>mA</small></strong></div><div><label>{t.energyUsed}</label><strong>{fmt(valid.at(-1)?.wh,5)} <small>Wh</small></strong></div></div>
 <Disclosure label="Recording details">
   <p>{date(run.started,lang)} · {t.framesCount(run.samples.length)} · {t.invalidCount(run.samples.length-valid.length)} · {run.initial!=null?t.startChargePct(run.initial):t.initialChargeUnknown}{valid.at(-1)?.soc_ekf!=null?` · End EKF SoC ${fmt(valid.at(-1).soc_ekf,1)}%`:''}</p>
   <p>{run.source==='synthetic'?t.runSynthNote:run.source==='qemu'?t.runQemuNote:t.runHwNote} {t.refreshInclude}</p></Disclosure>
 </div></div>
 <Chart rows={run.samples.slice(-125)} kind="tc" label={t.finalTempWindow}/>
 <section className="category-card static-card panel events"><div className="panelhead"><h2 className="cat-title">{t.recordedEvents}</h2></div><div>{run.events.map((e:any,i:number)=><div key={i}><b className="mono">{clock(e.sec)}</b>{translateBackendText(e.message,lang)}</div>)}</div></section></>}</div>
 </div>
}
type UpdateInfo={installed:string,status:'idle'|'checking'|'current'|'available'|'downloading'|'ready'|'error',version?:string,percent?:number}
declare global {interface Window {
  bmsUpdates?:{status():Promise<UpdateInfo|null>,check():Promise<UpdateInfo|null>,onStatus?:(cb:(s:UpdateInfo)=>void)=>()=>void,restartAndInstall?:()=>void},
  bmsDesktop?:{isElectron:boolean,syncTheme?:(t:string)=>void,onThemeChange?:(cb:(t:string)=>void)=>()=>void,openAbout?:()=>Promise<boolean>}
}}
function AppUpdates(){
 const service=window.bmsUpdates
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
   idle:'Checks when Jeison BMS opens.',
   checking:'Checking for updates…',
   current:'You’re up to date.',
   available:'Update available · '+info.version,
   downloading:'Downloading '+(info.percent??0)+'%',
   ready:'Ready to install when you close the app.',
   error:'Couldn’t verify the update. Try again later.'
 }
 return <section className="category-card static-card panel updates">
  <div className="panelhead"><h2 className="cat-title"><Download/>App updates</h2><span className="status">v{info.installed}</span></div>
  <div className="inside"><p role="status">{words[info.status]}</p>
  {info.status==='downloading'&&<progress aria-label="Downloading update" max="100" value={info.percent}/>}
  {info.status==='checking'&&<progress aria-label="Checking for updates"/>}
  <button disabled={['checking','downloading'].includes(info.status)} onClick={()=>{
    if(info.status==='ready'&&service.restartAndInstall){service.restartAndInstall();return}
    service.check().then(setInfo).catch(()=>{})
  }}>
    <RefreshCw/>{info.status==='ready'?'Restart & install':'Check for updates'}</button></div>
 </section>
}
function AboutSuite({standalone=false}:{standalone?:boolean}){
 const a=ABOUT_SUITE_TEXT.en,sh=SHELL_TEXT.en
 const [sub,setSub]=useState<'app'|'dev'|'brand'>('app')
 return <div className="about-suite">
  <div className="ui-page-bar">
   <Choices kind="about-tabs" label={sh.about}>
    <button aria-pressed={sub==='app'} onClick={()=>setSub('app')}>{a.tabApp}</button>
    <button aria-pressed={sub==='dev'} onClick={()=>setSub('dev')}>{a.tabDev}</button>
    <button aria-pressed={sub==='brand'} onClick={()=>setSub('brand')}>{a.tabBrand}</button>
   </Choices>
  </div>
  {sub==='app'&&<div className="about-overview">
   <section className="category-card static-card panel product-info">
    <div className="about-id-row">
     <div className="about-emblem" aria-hidden="true">
      <BrandLogo/>
     </div>
     <div><h2>{sh.brand}</h2><p>{a.fromBrand}</p></div>
    </div>
    <p>Test a virtual battery circuit, run ESP32 firmware or monitor a board over USB.</p>
    {!standalone&&<a href="/guide" className="about-guide">Setup guide <ChevronRight/></a>}
   </section>
   <AppUpdates/>
   <section className="category-card static-card panel team-list">
    <h2 className="cat-title">Project team</h2>
    {a.team.map(([name,role])=><div key={name}><strong>{name}</strong><p>{role}</p></div>)}
   </section>
   <section className="category-card static-card panel feature-list">
    <h2 className="cat-title">{a.featuresTitle}</h2>
    {a.features.map(([title,desc])=><Disclosure key={title} label={title}><p>{desc}</p></Disclosure>)}
   </section>
   <div className="notice amber"><ShieldAlert/>Keep physical lithium cells disconnected. Use a supervised, current-limited supply for hardware checks.</div>
  </div>}
  {sub==='dev'&&<div className="about-bento two-col">
   <section className="category-card static-card panel">
    <div className="about-id-row">
     <img className="about-avatar" src={developerAvatar} alt={a.devName}/>
     <div><h2>{a.devName}</h2><p className="subtle">{a.devRole}</p></div>
    </div>
    <p>Software, thermal modelling and interface design.</p>
    <a className="button primary" href="https://jaiprakashpartha.vercel.app/" target="_blank" rel="noopener noreferrer">{a.visitPortfolio} <ExternalLink size={15}/></a>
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
  {sub==='brand'&&<div className="about-bento two-col">
   <section className="category-card static-card panel">
    <div className="panelhead"><h2 className="cat-title">{a.brandName}</h2></div>
    <p className="subtle">{a.brandTagline}</p>
    <div className="about-list">
     <a className="about-row" href={REPO_URL} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><ShieldCheck size={18}/></span><span className="about-row-text"><strong>{a.licenseTitle}</strong><span>{a.licenseDesc}</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href={REPO_URL} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Code2 size={18}/></span><span className="about-row-text"><strong>{a.sourceCodeTitle}</strong><span>{a.sourceCodeDesc}</span></span><ChevronRight size={18}/></a>
    </div>
   </section>
   <section className="category-card static-card panel">
    <div className="panelhead"><h2 className="cat-title">{a.noticeTitle}</h2></div>
    <div className="about-list">
     <a className="about-row" href={REPO_URL+'/issues'} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><Bug size={18}/></span><span className="about-row-text"><strong>{a.issuesTitle}</strong><span>{a.issuesDesc}</span></span><ChevronRight size={18}/></a>
     <a className="about-row" href={REPO_URL+'/releases'} target="_blank" rel="noopener noreferrer"><span className="about-row-icon"><History size={18}/></span><span className="about-row-text"><strong>{a.releasesTitle}</strong><span>{a.releasesDesc}</span></span><ChevronRight size={18}/></a>
     <div className="about-row static"><span className="about-row-icon"><Lock size={18}/></span><span className="about-row-text"><strong>{a.privacyTitle}</strong><span>{a.privacyDesc}</span></span></div>
     <div className="about-row static"><span className="about-row-icon"><Info size={18}/></span><span className="about-row-text"><strong>{a.disclaimerTitle}</strong><span>{a.disclaimerDesc}</span></span></div>
    </div>
   </section>
  </div>}
 </div>
}
function App(){
 const [s,set]=useState<Lab|null>(null)
 const {tab,go}=useLabPages()
 const [analysis,setAnalysis]=useState<'overview'|'charts'|'thermal'>('overview')
 const openAI=()=>{setAnalysis('thermal');go(2);window.scrollTo({top:0});document.getElementById('app-main-content')?.scrollTo({top:0})}
 useEffect(()=>{if(tab!==2)setAnalysis('overview')},[tab])
 const language='en' as const
 const [part,choose]=useState('esp'),[{net,row},selectPin]=useState({net:'',row:-1}),[dialog,show]=useState(''),[initial,setInitial]=useState(80)
 const [hwTarget,setHwTarget]=useState<'virtual'|'usb'>(()=>localStorage.getItem('bms-hw-target')==='usb'?'usb':'virtual')
 const [studioBusy,setStudioBusy]=useState(false)
 const [switching,setSwitching]=useState(false)
 const switchingTarget=useRef(false)
 const [message,say]=useState(''),[lost,offline]=useState(false),[busy,wait]=useState(false)
 const soundRef=useRef<BenchSound|null>(null)
 if(!soundRef.current)soundRef.current=new BenchSound()
 const [soundOn,setSoundOn]=useState<boolean>(()=>soundRef.current!.isEnabled())
 const toggleSound=()=>{
   const next=!(soundRef.current?.isEnabled()??soundOn)
   soundRef.current?.setEnabled(next)
   if(next)soundRef.current?.playClick()
   setSoundOn(next)
 }
 useEffect(()=>{
   const failed=()=>say('Could not save the desktop workspace. Save your sketch before closing.')
   window.addEventListener('bms-storage-failed',failed)
   return ()=>window.removeEventListener('bms-storage-failed',failed)
 },[])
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
       poll()
       timer=window.setInterval(poll,650)
     }else{
       offline(true)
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
 useEffect(()=>{
   const sound=soundRef.current
   if(!sound)return
   const unlock=()=>{if(sound.isEnabled())sound.unlock()}
   window.addEventListener('pointerdown',unlock,{passive:true})
   window.addEventListener('keydown',unlock,{passive:true})
   return ()=>{
     window.removeEventListener('pointerdown',unlock)
     window.removeEventListener('keydown',unlock)
     sound.dispose()
   }
 },[])
 useEffect(()=>{
   const sound=soundRef.current
   if(!sound)return
   const l=s?.local
   if(!s||lost||!l||!l.valid){sound.silence();return}
   const alarmConnected=!s.wires.includes('alarm')
   const sync=()=>sound.update({
     motorA:l.motor_a,
     motorB:l.motor_b,
     load:s.load??50,
     fault:l.state==='FAULT',
     alarmConnected,
     paused:s.paused,
     speed:s.speed
   })
   sync()
   if(!soundOn||s.paused||l.state!=='FAULT'||!alarmConnected)return
   const id=window.setInterval(sync,140)
   return ()=>clearInterval(id)
 },[s?.id,s?.local?.seq,s?.local?.state,s?.local?.motor_a,s?.local?.motor_b,s?.local?.valid,s?.load,s?.paused,s?.speed,s?.wires.join(','),lost,soundOn])
 // Serialize fast input without dropping the last slider value. Each command stays
 // tied to its original run, which the server checks before accepting the action.
 const act:Command=(cmd,value)=>{
   if(!s||lost)return Promise.resolve(false)
   if(soundOn&&(cmd==='arm'||cmd==='mode'||cmd==='fault'||cmd==='wire'||cmd==='restore')){
     soundRef.current?.playClick(cmd==='arm'||cmd==='fault')
   }
   commands.current=commands.current.then(async()=>{
   generation.current++
   wait(true)
   try{
    const res=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json','X-BMS':'local'},body:JSON.stringify({cmd,value,id:s.id}),signal:AbortSignal.timeout(5000)})
    const body=await res.json()
    if(!res.ok){say(body.error?translateBackendText(body.error,language):t.unableAction);return false}
    set(body);say('');return true
   }catch{
    say(t.connInterrupted)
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
 useEffect(()=>{
   if(s?.source==='qemu')setHwTarget('virtual')
   else if(s?.source==='hardware')setHwTarget('usb')
   else if(s?.source==='synthetic'&&!busy&&!studioBusy&&!switchingTarget.current){
     void act('source',hwTarget==='usb'?'hardware':'qemu')
   }
 },[s?.source,s?.id])
 const switchHwTarget=async(next:'virtual'|'usb'|'synthetic')=>{
   if(!s||lost||busy||studioBusy||switchingTarget.current)return
   const source=next==='virtual'?'qemu':next==='usb'?'hardware':'synthetic'
   if(source===s.source)return
   const boardTool=window.bmsBoard
   switchingTarget.current=true
   setSwitching(true)
   try{
     if(boardTool?.status){
       const state=await boardTool.status()
       if(state?.busy){say('Wait for the firmware task to finish.');return}
       if(source!=='qemu'&&(s.source==='qemu'||state?.qemu?.device?.running)){
         const stopped=await boardTool.run('qemu:stop')
         if(!stopped||stopped.error){say(stopped?.error||'Could not stop the virtual board.');return}
       }
     }
     if(await act('source',source) && next!=='synthetic'){
       setHwTarget(next)
       localStorage.setItem('bms-hw-target',next)
       await boardTool?.run('target:set','','',{target:next})
     }
   }catch{say('Could not switch devices. Try again.')}
   finally{switchingTarget.current=false;setSwitching(false)}
 }
 const current=s?raw(s):null
 const notices=s&&<>
   {((s.port&&(s.stale||!s.current?.valid))||s.note)&&<div className="notice amber linknote" role="status"><AlertTriangle/>{translateBackendText(s.note,language)||(!s.stale?t.staleInvalidHidden(translateBackendText(s.current?.reason||'',language)):isQemu(s)?'Virtual ESP32 is booting. Waiting for telemetry…':t.staleHardware)}</div>}
   {s.wires.length>0&&<div className="notice amber linknote"><Unplug/>{t.openWires}{s.wires.map(n=><button className="text" key={n} onClick={()=>openNet(n)}>{wireNames[n]}</button>)}<button className="text end" onClick={()=>act('restore')}>{t.restoreAll}</button></div>}
 </>
 const targetValue=hwTarget
 const selectorDisabled=!s||lost||busy||studioBusy||switching
 const targetSelector=<Picker
   className="hw-target-picker"
   label="Active device"
   value={targetValue}
   disabled={selectorDisabled}
   onChange={next=>void switchHwTarget(next as 'virtual'|'usb')}
   options={[
     {value:'virtual',label:t.virtualEsp32,icon:<Cpu/>},
     {value:'usb',label:t.usbEsp32,icon:<Usb/>}
   ]}
 />

 const statusSummary: IdeStatusSummary = {
   target: hwTarget,
   targetLabel: hwTarget === 'virtual' ? t.virtualEsp32 : t.usbEsp32,
   statusText: switching ? 'Switching' : !s || lost
     ? 'Offline'
     : s.local?.state === 'FAULT'
     ? t.fault
     : s.port && !s.stale
     ? s.local?.state === 'RUNNING'
       ? stateLabel(s.local.mode, language)
       : 'Live'
     : s.port && s.stale
     ? 'Starting'
     : 'Offline',
   tone: !s || lost ? 'idle' : s.local?.state === 'FAULT' ? 'fault' : s.port && !s.stale ? 'live' : s.port ? 'warn' : 'idle',
   frames: s?.total ?? 0,
   port: s?.port || ''
 }
 const splitIde = tab===6 && !lost && !!s

 const advisoryInline = s && <button className="telemetry-advisory" onClick={openAI}>
   <BrainCircuit/>
   <span>{t.thermalAdvisory}: <b>{isQemu(s)&&!s.port?'Waiting for board':(previewOn(s)||s.embeddedAi?.valid)?risk(s.current,language):t.hwAiOff}</b></span>

   <ChevronRight/>
 </button>
 const mappingCard = (
   <section className="category-card static-card panel mapping">
   <button className="icon print-pins" aria-label={t.printPdf} title={t.printPdf} onClick={()=>window.print()}><Printer/></button>
   <Disclosure label={<><Layers/>30-pin ESP32 connections</>}><p>{t.mappingLead}</p><div className="table-scroll">
   <table><thead><tr><th>{t.thComponent}</th><th>{t.thFrom}</th><th>{t.thTo}</th><th>{t.thCheck}</th></tr></thead><tbody>{PARTS.flatMap(rawP=>{const cp=getPartCopy(rawP,language);return cp.pins.map(([n,a,b,d],i)=><tr key={rawP.id+i}><td><button className="text" onClick={()=>openPart(rawP.id,n,true,i)}>{cp.name}</button></td><td data-label={t.thFrom}>{a}</td><td data-label={t.thTo}>{b}</td><td>{d}</td></tr>)})}</tbody></table></div></Disclosure></section>
 )

 const hasThermalAlert = Boolean(current && (current.warn || current.state === 'FAULT' || (current.ai && current.ai.votes > current.ai.trees / 2) || (current.hw_ai?.valid && current.hw_ai.votes > current.hw_ai.trees / 2)))
 const readings=s&&current?<Stats s={s} footer={hasThermalAlert?advisoryInline:undefined}/>:null
 const resetRun=()=>{if(s){setInitial(s.initial??80);show('new')}}
 const benchControls=s&&(
   hwTarget==='virtual'?<VirtualHardware s={s} act={act} go={go} reset={resetRun} readings={readings}/>:
   <Hardware s={s} act={act} go={go} readings={readings}/>
 )

 return <StudioShell tab={tab} go={go} splitIde={splitIde} statusSummary={statusSummary} targetSelector={targetSelector} soundOn={soundOn} onToggleSound={toggleSound}>
 {!s||lost?<div className="category-grid lab-grid"><section className="category-card static-card panel offline"><Plug/><h2>{lost?t.offlineTitle:t.startingTitle}</h2>
 {lost&&<><p>{t.offlineBody}</p><a className="button primary" href={REPO_URL+'/releases/latest'} target="_blank" rel="noopener noreferrer"><Download/>Download Windows app</a></>}</section></div>:<>
 {message&&<div className="toast" role="alert">{message}</div>}
 <div className="category-grid lab-grid">
  {tab===5&&<Workshop go={go} s={s} act={act}/>}
  {tab===6&&<Firmware s={s} go={go} act={act} target={hwTarget} onBusy={setStudioBusy} switchingTarget={switching} serialPlotter={(rows,off)=><Chart rows={rows} offline={off} className="bench-chart" label="Serial plotter"/>}/>}
  {tab===7&&<Guide key={targetValue} go={go} s={s} target={hwTarget}/>}
 {tab===2&&notices}
 {tab===0&&<WorkspaceColumns className="bench-layout" primary={
   <BenchMonitor s={s} act={act} select={id=>openPart(id)} inspect={openNet}/>
 }>
   <aside className="bench-inspector-panel" aria-label="Workbench inspector">
     {benchControls}
     {notices}
   </aside>
 </WorkspaceColumns>}
 {tab===1&&<>
   <WorkspaceColumns className="pin-layout" primary={
     <Circuit s={s} act={act} select={id=>openPart(id)} selected={part} net={net} inspect={openNet}/>
   }>
     {notices}
     <Pins s={s} id={part} setPart={id=>openPart(id,'',false)} net={net} row={row} onSelect={trace} act={act}/>
   </WorkspaceColumns>
   {mappingCard}
 </>}
 {tab===2&&<>
   <div className="ui-page-bar">
     <Choices kind="analysis-tabs" label={t.analysis}>
       <button aria-pressed={analysis==='overview'} onClick={()=>setAnalysis('overview')}>{aiText[language].overview}</button>
       <button aria-pressed={analysis==='charts'} onClick={()=>setAnalysis('charts')}>Charts</button>
       <button aria-pressed={analysis==='thermal'} onClick={()=>setAnalysis('thermal')}>{aiText[language].title}</button>
     </Choices>
   </div>
   {analysis==='thermal'?<Insights s={s} act={act}/>:analysis==='charts'?<div className="analytics-bento charts-view">
    <Chart rows={s.history} kind="tc" label={t.temperatureChart} offline={s.stale}/>
 <Chart rows={s.history} label={t.motorSupplyChart} offline={s.stale}/>
   </div>:<RunStatus s={s}/>}
 </>}
 {tab===3&&<Archive s={s}/>}
 {tab===4&&<AboutSuite/>}
 </div>
 {tab===1&&<PinBook/>}
 <dialog aria-labelledby="dialog-title" ref={modal} onCancel={()=>show('')}><button className="icon close" onClick={()=>show('')} aria-label={t.close}><X/></button>
 {dialog==='new'?<><h2 id="dialog-title">{t.dialogNewTitle}</h2><p>{t.dialogNewDesc}</p>
 <label>{t.dialogInitialCharge}<input type="number" min="1" max="100" value={initial||''} onChange={e=>setInitial(asNum(e.target.value,0,100))}/></label>
 <button className="primary full" disabled={!initial||busy} onClick={async()=>{if(await act('reset',initial))show('')}}>{t.dialogNewBtn}</button></>:null}
 </dialog>
 </>}
 </StudioShell>
}
function AboutWindow(){
 const sh=SHELL_TEXT.en
 useEffect(()=>{
   document.title='About · '+sh.brand
   const applySaved=()=>{
     const saved=localStorage.getItem('theme')||'auto'
     const effective=saved==='auto'?(window.matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'):saved
     document.documentElement.setAttribute('data-theme',effective)
     document.documentElement.setAttribute('data-theme-mode',saved)
   }
   applySaved()
   const off=window.bmsDesktop?.onThemeChange?.(effective=>{
     document.documentElement.setAttribute('data-theme',effective)
     document.documentElement.setAttribute('data-theme-mode',effective)
   })
   const overlay=document.getElementById('splash-overlay')
   if(overlay)overlay.remove()
   return ()=>{off?.()}
 },[sh.brand])

 return <div className="about-win-root bms">
  <header className="about-win-bar" role="banner">
   <span className="about-win-title">About {sh.brand}</span>
  </header>
  <main className="about-win-body">
   <AboutSuite standalone/>
  </main>
 </div>
}
const isStandaloneAbout = typeof window !== 'undefined' && new URLSearchParams(location.search).get('about') === '1'
createRoot(document.getElementById('root')!).render(isStandaloneAbout?<AboutWindow/>:<App/>)


function PinBook(){
 const lang=useLang(),t=APP_TEXT[lang],sh=SHELL_TEXT[lang],wireNames=WIRE_NAMES[lang]
 const idsList=[[],['ina','oled','cell','air'],['esp','buttons','driver'],['motors','power','strip','buzz']] as const
 const staticSvg=diagram.__html.replaceAll(/id="screen(\d)"><\/text>/g,(_:string,j:string)=>'id="book'+j+'">'+['READY','3.95 V','0 mA','29.0 °C'][Number(j)]+'</text>').replaceAll('id="','id="print-').replaceAll('url(#','url(#print-').replaceAll('filter="url(#print-soft)"','')
 return <div className="pinbook">{t.pinBookChapters.map(([heading,intro],i)=>{const ids=idsList[i];return <section key={heading}>
 <div className="booktop"><b>JEISON BMS  /  ESP32</b><span>{t.pinBookTop}　·　0{i+1} / 04</span></div>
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
