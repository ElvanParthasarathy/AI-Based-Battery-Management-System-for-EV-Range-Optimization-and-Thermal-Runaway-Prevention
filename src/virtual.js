// Stock ESP32 sketch compiled for WebAssembly with virtual Arduino peripherals.
// Every input reaches setup()/loop() through emulated bus registers and GPIO.
import moduleData from './monitor.json' with {type:'json'}

export const layout={
  esp:[432,24],ina:[834,188],oled:[834,22],cell:[196,418],air:[196,488],
  buttons:[196,56],driver:[182,178],motorA:[24,34],motorB:[24,228],
  strip:[750,392],buzz:[692,26],power:[712,492],switch:[606,496],rail:[448,434]
}
export const names={esp:'ESP32',ina:'INA219',oled:'OLED',cell:'Cell probe',air:'Air probe',
  buttons:'Buttons',driver:'TB6612FNG',motorA:'Motor A',motorB:'Motor B',strip:'WS2812',buzz:'Buzzer',
  power:'Protected 18650',switch:'Rocker',rail:'Power rails'}
export const groups=[
 {title:'Controller',parts:['esp','rail'],hint:'Place the 30-pin ESP32 on the virtual breadboard. Its USB link powers the logic.'},
 {title:'Current and voltage',parts:['ina'],hint:'Connect the INA219 to the I²C bus. The virtual motor supply comes later.'},
 {title:'Temperature probes',parts:['cell','air'],hint:'Use separate data lines. Both virtual probes include a 4.7 kΩ pull-up to 3V3.'},
 {title:'Display',parts:['oled'],hint:'Share SDA and SCL with the INA219. The virtual OLED uses address 0x3C.'},
 {title:'Motor driver',parts:['driver'],hint:'Use separate direction inputs for channels A and B. STBY enables both.'},
 {title:'Wheels and controls',parts:['motorA','motorB','buttons'],hint:'Match each pair of motor terminals. The two push buttons connect to ground when pressed.'},
 {title:'Indicators',parts:['strip','buzz'],hint:'The LED bar and alarm are virtual indicators. Their physical supply and logic interfaces still need verification.'},
 {title:'Virtual battery',parts:['power','switch'],hint:'Simulation only. The protected pack is a single virtual part. Leave the physical cell disconnected.'}
]
const list=[]
function wire(from,to,net){
  const [a,p]=from.split('.'),[b,q]=to.split('.')
  const owner=[a,b].sort((x,y)=>index(x)-index(y))[1]
  list.push({id:from+'>'+to,a,b,p,q,net,group:index(owner)})
}
const index=k=>groups.findIndex(g=>g.parts.includes(k))
wire('rail.USB host','esp.USB-C','usb')
wire('esp.3V3','rail.3V3','logic')
wire('esp.GND','rail.GND','gnd')
for(const k of ['ina','cell','air','oled','driver']){
  wire('rail.3V3',k+(k==='cell'||k==='air'?'.VDD':'.VCC'),'logic')
  wire('rail.GND',k+'.GND','gnd')
}
for(const k of ['ina','oled']){
  wire('esp.GPIO21',k+'.SDA','sda')
  wire('esp.GPIO22',k+'.SCL','scl')
}
wire('esp.GPIO14','cell.DQ','cell')
wire('esp.GPIO13','air.DQ','air')
for(const [n,p,key] of [[25,'AIN1','a'],[26,'BIN1','b'],[27,'STBY','stby']])wire('esp.GPIO'+n,'driver.'+p,key)
for(const c of ['A','B']){
  wire('rail.GND','driver.'+c+'IN2','gnd')
  wire('rail.3V3','driver.PWM'+c,'logic')
  for(const n of [1,2])wire('driver.'+c+'O'+n,'motor'+c+'.M'+n,'m'+c.toLowerCase())
}
wire('esp.GPIO32','buttons.ARM','arm')
wire('esp.GPIO33','buttons.ECO','eco')
wire('rail.GND','buttons.COM','gnd')
wire('esp.GPIO18','strip.DIN','led')
wire('esp.GPIO23','buzz.IN','alarm')
for(const k of ['strip','buzz'])wire('rail.GND',k+'.GND','gnd')
wire('power.P+','switch.COM','pack')
wire('power.P−','rail.GND','gnd')
wire('switch.ON','ina.VIN+','plus')
wire('ina.VIN−','driver.VM','vm')
export const wires=list.sort((a,b)=>a.group-b.group)
export const terminals=k=>[...new Set(wires.flatMap(w=>w.a===k?[w.p]:w.b===k?[w.q]:[]))]
export const blank=()=>({at:{},links:[]})
export const complete=()=>({at:{...layout},links:wires.map(w=>w.id)})
export function normalize(obj){
  const board=blank()
  for(const key of Object.keys(layout)){
    const pt=obj?.at?.[key]
    if(Array.isArray(pt)&&pt.length===2&&pt.every(Number.isFinite))board.at[key]=pt
  }
  board.links=wires.filter(w=>board.at[w.a]&&board.at[w.b]&&Array.isArray(obj?.links)&&obj.links.includes(w.id)).map(w=>w.id)
  return board
}
export function join(board,a,p,b,q){
  const w=wires.find(w=>w.a===a&&w.p===p&&w.b===b&&w.q===q||w.a===b&&w.p===q&&w.b===a&&w.q===p)
  if(!w||!board.at[a]||!board.at[b])return null
  return {...board,links:Array.from(new Set([...board.links,w.id]))}
}
export const ready=board=>normalize(board).links.length===wires.length
export const prepared=board=>groups.map((g,i)=>g.parts.every(k=>board.at[k])&&wires.every(w=>w.group!==i||board.links.includes(w.id)))
let wasm
export class VirtualBoard {
  constructor(board,drive=true,charge=80){
    if(!ready(board))throw Error('Complete and check every virtual connection first.')
    wasm??=new WebAssembly.Module(Uint8Array.from(atob(moduleData.wasm),c=>c.charCodeAt(0)))
    this.io=new WebAssembly.Instance(wasm).exports
    this.io.boot(+drive,3)
    this.charge=charge
    this.heat=29
    this.drive=drive
    this.row=null
    this.tick()
  }
  text(i){
    const buf=new Uint8Array(this.io.memory.buffer)
    return new TextDecoder().decode(buf.subarray(i,buf.indexOf(0,i)))
  }
  press(key){
    const mask=key==='eco'?2:1
    if(this.pending)return
    this.pending=true
    // Advance long enough for the firmware debounce state to settle.
    for(const value of [mask,mask,0,0])this.io.step(0,0,0,0,3,value,40)
  }
  tick(fault='normal',drag=50){
    const o=this.io.output
    const amps=(o(8)+o(9))*(.066+.00116*drag)
    const ampsNow=fault==='over'&&amps ? .47 : (fault==='stall'&&amps ? .61 : amps)
    const soc=Math.max(0,this.charge-o(12)*40)
    const ocv=soc<10?3.15+.035*soc:soc<80?3.5+.0064*(soc-10):3.948+.0126*(soc-80)
    const volts=fault==='battery'||fault==='stop'?0:(fault==='sag'?3.05:(fault==='high'?4.32:ocv-.11*ampsNow))
    this.heat=fault==='heat'?Math.min(48,this.heat+.8):Math.max(29,this.heat-.8)
    const tcIn=fault==='por85'?85:(fault==='probe'?-127:this.heat)
    const taIn=fault==='air'?-127:(fault==='ambient'?46:27)
    const mask=(fault==='ina'?0:1)+(fault==='oled'?0:2)
    this.io.step(Math.max(0,Math.round((volts-.1*ampsNow)/.004)),Math.round(ampsNow*10000),
      tcIn,taIn,mask,0,fault==='freeze'?2200:(this.pending?840:1000))
    this.pending=false
    const valid=!!o(2)
    this.row={seq:o(0)-1,ms:o(1),source:'synthetic',valid,state:this.text(this.io.status()),reason:this.text(this.io.message()),
      warn:!!o(7),motor_a:!!o(8)&&!!volts,motor_b:!!o(9)&&!!volts,eco:!!o(10),wh:valid?o(11):null,ah:valid?o(12):null,soc:valid?soc:null,display:!!o(13),
      v:valid?o(3):null,i:valid?o(4):null,w:valid?o(3)*o(4):null,tc:valid?o(5):null,ta:valid?o(6):null,
      bus:valid?o(14):null,shunt_mV:valid?o(15):null,
      socEkf:valid?o(16):null,socConf:valid?o(17):0,ekfBiasMa:valid?o(23):0,calOk:!!o(24),
      aiValid:!!o(18)&&valid,aiVotes:valid?o(19):0,aiUs:valid?o(20):0,aiRisk:valid?o(21):0,aiStreak:valid?o(22):0}
    return this.row
  }
}
export function validateRig(board,advise){
  const monitor=new VirtualBoard(board,false)
  monitor.press('arm')
  const idle=monitor.tick()
  const drive=new VirtualBoard(board)
  drive.press('arm')
  const normal=drive.tick()
  drive.press('eco')
  const eco=drive.tick()
  drive.press('eco')
  let before=drive.tick(),alert=0,limited=0,cutoff=0
  for(let i=1;i<=30;i++){
    const row=drive.tick('heat')
    const ai=advise(before,row)
    if(!alert&&ai&&ai.votes>ai.trees/2)alert=i
    if(!limited&&row.warn&&row.motor_a&&!row.motor_b)limited=i
    if(row.state==='FAULT'&&!row.motor_a&&!row.motor_b){cutoff=i;break}
    before=row
  }
  const latched=drive.tick().state==='FAULT'
  const sensor=monitor.tick('probe')
  const checked=[
    ['USB monitor',idle.valid&&idle.state==='MONITOR'&&!idle.motor_a&&!idle.motor_b&&idle.display],
    ['Both wheels',normal.motor_a&&normal.motor_b],
    ['ECO saves power',eco.motor_a&&!eco.motor_b&&eco.w<normal.w],
    ['AI detects heating',!!alert&&alert<limited],
    ['Load limit and stop',!!limited&&cutoff>limited&&latched],
    ['Unplugged sensor',!sensor.valid&&sensor.state==='FAULT']
  ]
  return {checked,alert,limited,cutoff,passed:checked.every(c=>c[1])}
}
