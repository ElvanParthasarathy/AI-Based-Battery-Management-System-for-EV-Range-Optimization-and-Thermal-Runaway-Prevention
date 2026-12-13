import React, { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Cable,
  Check,
  CheckCircle,
  ChevronRight,
  ChevronLeft,
  Code2,
  Cpu,
  Download,
  FlaskConical,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Undo2,
  Unplug,
  Usb
} from 'lucide-react'
import {
  blank,
  complete,
  groups,
  join,
  layout as original,
  names as deviceNames,
  normalize,
  prepared,
  ready,
  terminals,
  validateRig,
  VirtualBoard,
  wires
} from './virtual.js'
import { adviseForest } from './forest'
import drawCircuit from '../circuit.js'
import { Picker } from './Picker'
import { bindChoiceMotion } from './studio/choice-motion.js'
import monitor from './monitor.json'
import { WorkspaceColumns } from './IdeSplit'
import './workshop.css'

type Board = { at: Record<string, number[]>; links: string[] }
type Nav = { go: (page: number) => void }
type WorkshopProps = Nav & {
  s?: any
  act?: (cmd: string, value?: any) => Promise<boolean>
}
const names: Record<string, string> = deviceNames
const layout: Record<string, number[]> = original
const key = 'bms-assembly-v1'
const SIM_NETS = new Set([
  'sda', 'scl', 'cell', 'air', 'arm', 'eco', 'a', 'b', 'stby',
  'ma', 'mb', 'plus', 'vm', 'pack', 'alarm', 'led', 'usb'
])

function read(): Board {
  try {
    return normalize(JSON.parse(localStorage.getItem(key) || 'null') || complete())
  } catch {
    return complete()
  }
}

export function openNetsFromBoard(board: Board): string[] {
  const linked = new Set(board.links)
  const open = new Set<string>()
  for (const w of wires) {
    if (!linked.has(w.id) && SIM_NETS.has(w.net)) open.add(w.net)
  }
  return [...open].sort()
}

export function verified() {
  try {
    return ready(read()) && localStorage.getItem('bms-check') === monitor.sourceHash
  } catch {
    return false
  }
}
export const panel = 'category-card static-card panel'
export function LabTabs({ go, tab }: { tab: number } & Nav) {
  const tabs = [
    [5, 'Build', FlaskConical],
    [1, 'Pins', Cpu],
    [6, 'Studio', Code2],
    [7, 'Guide', BookOpen]
  ] as const
  return (
    <nav className="lab-links" aria-label="Development lab">
      {tabs.map(([i, label, Icon]) => (
        <button key={i} data-tool={i} aria-current={i === tab ? 'page' : undefined} onClick={() => go(i)}>
          <Icon />
          {label}
        </button>
      ))}
    </nav>
  )
}

const boxes: Record<string, number[]> = {
  esp: [411, 48, 232, 442, 146, 278],
  ina: [832, 182, 224, 150, 182, 122],
  oled: [832, 18, 224, 158, 182, 128],
  cell: [188, 435, 155, 40, 172, 46],
  air: [188, 488, 155, 40, 172, 46],
  buttons: [187, 78, 176, 97, 155, 85],
  driver: [174, 186, 179, 190, 160, 170],
  motorA: [13, 30, 124, 165, 116, 155],
  motorB: [13, 236, 124, 165, 116, 155],
  strip: [752, 380, 300, 57, 204, 42],
  buzz: [706, 21, 102, 84, 90, 76],
  power: [715, 474, 340, 84, 276, 72],
  switch: [596, 485, 74, 66, 78, 70],
  rail: [0, 0, 165, 42, 165, 42]
}
const drawing = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
drawing.innerHTML = drawCircuit()
const art: Record<string, string> = {}
const defs = drawing.querySelector('defs')!.outerHTML
for (const k of Object.keys(layout)) {
  const id = k.startsWith('motor') ? 'motors' : k
  const src =
    k === 'switch'
      ? drawing.querySelector('[data-press="switch"]')
      : drawing.querySelectorAll('[data-part="' + id + '"]')[k === 'motorB' ? 1 : 0]
  const copy = src?.cloneNode(true) as SVGGElement | undefined
  copy?.querySelectorAll('title,.labname,[data-press="switch"],#motorA,#motorB').forEach(t => t.remove())
  art[k] =
    copy?.innerHTML ||
    '<rect width="165" height="42" rx="8" fill="#d8dbe1"/><path d="M6 10H159" stroke="#d44943" stroke-width="4"/><path d="M6 32H159" stroke="#3078c5" stroke-width="4"/><text x="82" y="26" font-size="13" fill="#172435" text-anchor="middle">3V3  •  GND</text>'
}
type Wire = (typeof wires)[number]
const colors: Record<string, string> = {
  logic: '#d2483a',
  gnd: '#73809a',
  sda: '#2585c4',
  scl: '#ab63ce',
  pack: '#e97b34',
  plus: '#e97b34',
  vm: '#e97b34',
  usb: '#728296',
  cell: '#049a9d',
  air: '#357fbd',
  ma: '#c18a2f',
  mb: '#da597b'
}
const tint = (w: Wire) => colors[w.net] || '#1c9a75'
function clamp(id: string, x: number, y: number) {
  return [
    Math.max(8, Math.min(992 - boxes[id][4], Math.round(x / 10) * 10)),
    Math.max(10, Math.min(662 - boxes[id][5], Math.round(y / 10) * 10))
  ]
}
const pads: Record<string, Record<string, number[]>> = {
  ina: { SCL: [855, 240], SDA: [855, 263], VCC: [908, 210], GND: [948, 210], 'VIN+': [985, 309], 'VIN−': [896, 309] },
  oled: { SCL: [855, 111], SDA: [855, 132], VCC: [855, 90], GND: [855, 69] },
  driver: {
    AIN1: [332, 270], BIN1: [332, 293], STBY: [332, 316],
    AO1: [194, 226], AO2: [194, 247], BO1: [194, 306], BO2: [194, 327],
    VM: [221, 355], GND: [301, 355], VCC: [329, 209],
    AIN2: [326, 225], BIN2: [326, 243], PWMA: [235, 199], PWMB: [260, 199]
  },
  cell: { DQ: [319, 455], VDD: [310, 448], GND: [310, 462] },
  air: { DQ: [319, 508], VDD: [310, 501], GND: [310, 515] },
  motorA: { M1: [115, 53], M2: [115, 74] },
  motorB: { M1: [115, 259], M2: [115, 280] },
  buttons: { ARM: [248, 113], ECO: [341, 122], COM: [245, 137] },
  power: { 'P+': [730, 516], 'P−': [780, 516] },
  switch: { COM: [659, 507], ON: [658, 528] },
  rail: { '3V3': [12, 10], GND: [149, 32], 'USB host': [83, 21] },
  strip: { DIN: [765, 402], GND: [765, 419] },
  buzz: { IN: [716, 50], GND: [716, 73] }
}
function socket(id: string, pin: string, at: Record<string, number[]>, right: boolean) {
  const [x, y] = at[id]
  const box = boxes[id]
  const coord = pads[id]?.[pin]
  // Match the nested SVG's centered "meet" scaling, including any letterboxing.
  if (coord) {
    const scale = Math.min(box[4] / box[2], box[5] / box[3])
    return [0, 1].map(i => at[id][i] + box[i+4]/2 + (coord[i] - box[i] - box[i+2]/2) * scale)
  }
  if (id === 'esp') {
    if (pin === 'USB-C') return [x + box[4] / 2, y + box[5] - 8]
    const n = pin.replace('GPIO', '')
    const left = ['EN', 'VP', 'VN', '34', '35', '32', '33', '25', '26', '27', '14', '12', '13', 'GND', 'VIN']
    const other = ['23', '22', 'TX', 'RX', '21', '19', '18', '5', '17', '16', '4', '2', '15', 'GND', '3V3']
    return [x + (left.includes(n) ? 17 : 129), y + ((61 + 23 * (left.includes(n) ? left : other).indexOf(n)) * box[5]) / 442]
  }
  const terms = terminals(id)
  return [x + (right ? box[4] : 0), y + (box[5] * (1 + terms.indexOf(pin))) / (terms.length + 1)]
}

const supplies = new Set(['logic', 'gnd', 'usb', 'plus', 'vm', 'pack'])
type WireView = 'all' | 'signal' | 'power'

// Keep the standard layout's wires in the gaps between parts. When a part
// moves, its leads follow the terminals instead of using the original lanes.
function leadPath(w: Wire, at: Board['at']) {
  const right = at[w.a][0] < at[w.b][0]
  const [x,y] = socket(w.a,w.p,at,right)
  const [u,v] = socket(w.b,w.q,at,!right)
  const start = 'M' + x + ' ' + y
  const across = (lane: number) => start + 'H' + lane + 'V' + v + 'H' + u
  const down = (lane: number) => start + 'V' + lane + 'H' + u + 'V' + v
  const moved = [w.a,w.b].some(id => at[id].some((n,i) => n !== layout[id][i]))
  if (moved) return Math.abs(x-u) > Math.abs(y-v) ? across((x+u)/2) : down((y+v)/2)
  switch (w.net) {
    case 'ma': case 'mb': return across(w.q === 'M1' ? 172 : 157)
    case 'arm': return start + 'H401V28H' + u + 'V' + v
    case 'eco': return across(388)
    case 'a': return across(375)
    case 'b': return across(388)
    case 'stby': return across(401)
    case 'cell': return across(414)
    case 'air': return across(425)
    case 'sda': return across(w.b === 'oled' ? 734 : 724)
    case 'scl': return across(w.b === 'oled' ? 748 : 711)
    case 'alarm': return across(609)
    case 'led': return across(647)
    case 'usb': return down(408)
    case 'pack': return across(610)
    case 'plus': return start + 'H693V511H971V392H' + u + 'V' + v
    case 'vm': return start + 'V399H637V675H180V418H' + u + 'V' + v
    case 'logic': case 'gnd': {
      const ground = w.net === 'gnd'
      if (w.a === 'esp') return start + 'H' + (ground ? 433 : 599) + 'V' + (ground ? 427 : 416) + 'H' + u + 'V' + v
      if (w.a === 'power') return across(626)
      if (w.b === 'cell' || w.b === 'air') return across(ground ? 404 : 395)
      if (w.b === 'buttons') return start + 'H431V168H' + u + 'V' + v
      if (w.b === 'driver') {
        if (w.q === 'GND') return down(424)
        if (w.q.startsWith('PWM')) return start + 'H365V197H' + u + 'V' + v
        return across(ground ? 360 : 370)
      }
      const lane = ground ? 683 : 696
      if (w.b === 'ina') return start + 'H' + lane + 'V222H' + u + 'V' + v
      if (w.b === 'buzz') return across(619)
      return across(lane)
    }
    default: return across((x+u)/2)
  }
}

function Assembly({
  board,
  select,
  chosen,
  change,
  remove,
  focus,
  live,
  wireLock,
  view
}: {
  view: WireView
  board: Board
  select: (id: string) => void
  chosen: string
  change: (b: Board, layoutOnly?: boolean) => void
  remove: (w: Wire) => void
  focus?: Wire
  live: any
  wireLock?: boolean
}) {
  const svg = useRef<SVGSVGElement>(null)
  const [offset, setOffset] = useState<null | { id: string; pos: number[] }>(null)
  const drag = useRef<null | { id: string; x: number; y: number; p: number[] }>(null)
  const visible = (w: Wire) => w === focus || view === 'all' || (view === 'power') === supplies.has(w.net)
  const at = offset ? { ...board.at, [offset.id]: offset.pos } : board.at
  function point(x: number, y: number) {
    return new DOMPoint(x, y).matrixTransform(svg.current!.getScreenCTM()!.inverse())
  }
  const place = (id: string, p = layout[id]) => {
    if (!names[id]) return
    change({ ...board, at: { ...board.at, [id]: clamp(id, p[0], p[1]) } }, !!board.at[id])
    select(id)
  }
  return (
    <svg
      className="assembly"
      ref={svg}
      viewBox="0 0 1000 700"
      aria-label="Virtual breadboard. Select a component to see its terminals."
      onDragOver={e => e.preventDefault()}
      onDrop={e => {
        e.preventDefault()
        const id = e.dataTransfer.getData('text/plain')
        if (!Object.hasOwn(layout, id)) return
        const p = point(e.clientX, e.clientY)
        place(id, [p.x - boxes[id][4] / 2, p.y - boxes[id][5] / 2])
      }}
    >
      <g dangerouslySetInnerHTML={{ __html: defs }} />
      <defs>
        <pattern id="holes" width="20" height="20" patternUnits="userSpaceOnUse">
          <circle cx="10" cy="10" r="1.25" fill="var(--dots)" />
        </pattern>
      </defs>
      <rect width="1000" height="700" fill="url(#holes)" />
      {Object.keys(layout)
        .filter(id => !at[id])
        .map(id => (
          <g key={id} className="slot" transform={'translate(' + layout[id].join(' ') + ')'} onClick={() => place(id)}>
            <rect width={boxes[id][4]} height={boxes[id][5]} rx={14} strokeDasharray="8 6" strokeWidth={2} />
            <text x={boxes[id][4] / 2} y={boxes[id][5] / 2 + 6} textAnchor="middle">
              + {names[id]}
            </text>
          </g>
        ))}
      {wires
        .filter(w => visible(w) && at[w.a] && at[w.b] && (board.links.includes(w.id) || w === focus))
        .sort((a,b) => Number(a === focus) - Number(b === focus))
        .map(w => {
          const secondary = view === 'all' && (w.net === 'logic' || w.net === 'gnd')
          return (
            <path
              key={w.id}
              onClick={() => {
                if (!wireLock && board.links.includes(w.id)) remove(w)
              }}
              fill="none"
              className="lead"
              stroke={tint(w)}
              strokeOpacity={w === focus ? 1 : focus ? 0.22 : secondary ? 0.38 : 0.92}
              strokeWidth={w === focus ? 5 : secondary ? 2.4 : 3.2}
              strokeLinejoin="round"
              strokeDasharray={board.links.includes(w.id) ? undefined : '8 6'}
              d={leadPath(w,at)}
            >
              <title>
                {names[w.a]} {w.p} → {names[w.b]} {w.q}
              </title>
            </path>
          )
        })}
      {Object.keys(at).map(id => {
        const [x, y] = at[id]
        const [vx, vy, vw, vh, width, height] = boxes[id]
        const ledLit = live && board.links.some(l => l.includes('strip.DIN'))
        const buzzLit = live && board.links.some(l => l.includes('buzz.IN'))
        return (
          <g
            key={id}
            transform={'translate(' + x + ' ' + y + ')'}
            className={
              'module ' +
              id +
              (chosen === id ? ' chosen' : '') +
              ((live?.motor_a && id === 'motorA') || (live?.motor_b && id === 'motorB') ? ' spinning' : '')
            }
            role="button"
            aria-label={names[id]}
            tabIndex={0}
            onKeyDown={e => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                select(id)
              } else if (e.key.startsWith('Arrow')) {
                e.preventDefault()
                place(id, [
                  x + 10 * (Number(e.key === 'ArrowRight') - Number(e.key === 'ArrowLeft')),
                  y + 10 * (Number(e.key === 'ArrowDown') - Number(e.key === 'ArrowUp'))
                ])
              }
            }}
            onPointerDown={e => {
              if (!e.isPrimary || e.button !== 0) return
              const p = point(e.clientX, e.clientY)
              drag.current = { id, x: p.x, y: p.y, p: [x, y] }
              e.currentTarget.setPointerCapture(e.pointerId)
            }}
            onPointerMove={e => {
              const d = drag.current
              if (d?.id !== id) return
              const p = point(e.clientX, e.clientY)
              if (Math.hypot(p.x - d.x, p.y - d.y) > 6) setOffset({ id, pos: clamp(id, d.p[0] + p.x - d.x, d.p[1] + p.y - d.y) })
            }}
            onPointerUp={() => {
              if (drag.current?.id === id) {
                if (offset) place(id, offset.pos)
                else select(id)
              }
              drag.current = null
              setOffset(null)
            }}
            onPointerCancel={() => {
              drag.current = null
              setOffset(null)
            }}
          >
            <rect className="outline" x="-5" y="-5" width={width + 10} height={height + 10} rx="14" />
            <svg width={width} height={height} viewBox={[vx, vy, vw, vh].join(' ')} dangerouslySetInnerHTML={{ __html: art[id] }} />
            {id === 'oled' && live?.display && (
              <g fill="#72dbfe" textAnchor="middle" fontSize="13" fontFamily="monospace">
                <text x="102" y="48">
                  {live.state}
                </text>
                <text x="102" y="68">
                  {live.valid ? live.v.toFixed(2) + ' V   ' + Math.round(live.i * 1000) + ' mA' : live.reason || 'No data'}
                </text>
                <text x="102" y="88">
                  {live.valid ? live.tc.toFixed(1) + ' °C' : ''}
                </text>
              </g>
            )}
            {id === 'strip' &&
              ledLit &&
              Array.from({ length: 8 }, (_, i) => (
                <circle
                  key={i}
                  cx={23 + i * 22.5}
                  cy={20}
                  r={6}
                  fill={
                    live.warn || !live.valid
                      ? '#ff5a4a'
                      : live.soc != null && i < Math.ceil(live.soc / 12.5)
                      ? '#33d1ab'
                      : live.motor_a
                      ? '#33d1ab'
                      : '#879297'
                  }
                />
              ))}
            {id === 'buzz' && buzzLit && (live.warn || live.reason) && (
              <circle cx="42" cy="36" r="36" stroke="#e35037" fill="none" strokeWidth="5" />
            )}
            <text className="module-name" x={width / 2} y={height + 23} textAnchor="middle">
              {names[id]}
            </text>
          </g>
        )
      })}
      {wires
        .filter(w => visible(w) && board.links.includes(w.id))
        .flatMap(w => {
          const right = at[w.a][0] < at[w.b][0]
          return [socket(w.a, w.p, at, right), socket(w.b, w.q, at, !right)].map(([x, y], i) => (
            <circle key={w.id + i} cx={x} cy={y} r={3.8} stroke="white" strokeWidth={1} fill={tint(w)} pointerEvents="none" />
          ))
        })}
      {focus &&
        at[focus.a] &&
        at[focus.b] &&
        [
          socket(focus.a, focus.p, at, at[focus.a][0] < at[focus.b][0]),
          socket(focus.b, focus.q, at, at[focus.a][0] >= at[focus.b][0])
        ].map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={8} stroke="white" strokeWidth={3} fill={tint(focus)} pointerEvents="none" />
        ))}
    </svg>
  )
}

function Rig({ board, row, setRow, test, go, qemuLive, act }: { board: Board; row: any; setRow: (r: any) => void; test: () => void; qemuLive: boolean; act?: (cmd: string, value?: any) => Promise<boolean> } & Nav) {
  const vm = useRef<VirtualBoard | null>(null)
  const [drive, setDrive] = useState(false)
  const [charge, setCharge] = useState(80)
  const [fault, setFault] = useState('normal')
  const [paused, pause] = useState(false)
  const [records, log] = useState<any[]>([])
  const [error, warn] = useState('')
  const hasDesktop = typeof window !== 'undefined' && Boolean((window as any).bmsBoard)

  const update = (r: any) => {
    const last = vm.current as any
    const ai = adviseForest(last.previous, r)
    last.previous = r
    const record = { ...r, ai }
    setRow(record)
    log(old => [...old.slice(-119), record])
  }
  function start(bench: boolean) {
    try {
      const machine = new VirtualBoard(board, bench, charge)
      vm.current = machine
      setDrive(bench)
      warn('')
      log([])
      setFault('normal')
      pause(false)
      update(machine.row)
    } catch (err) {
      warn(String(err))
    }
  }
  function tick() {
    if (vm.current) update(vm.current.tick(fault))
  }
  useEffect(() => {
    if (!row || paused) return
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [!!row, paused, fault])
  function push(k: string) {
    vm.current?.press(k)
    tick()
  }

  return (
    <section className={panel + ' rig'}>
      <div className="panelhead">
        <h2 className="cat-title">
          <Cpu />
          Virtual ESP32
        </h2>
        <span className={'status ' + (qemuLive || row ? 'green' : '')}>
          {qemuLive ? 'QEMU live' : row ? (paused ? 'Paused' : row.state) : 'Off'}
        </span>
      </div>
      {qemuLive ? (
        <div className="inside">
          <p>Wire changes affect the running virtual board.</p>
          <div className="lab-actions compact">
            <button className="primary" onClick={() => go(0)}>
              Open Bench
              <ArrowRight />
            </button>
            <button onClick={() => go(6)}>
              Open Studio
              <Code2 />
            </button>
          </div>
        </div>
      ) : !row ? (
        <>
          <label className="between">
            Battery at start <b>{charge}%</b>
          </label>
          <input
            style={{ '--fill': (charge - 10) / 0.9 + '%' } as React.CSSProperties}
            type="range"
            aria-label="Starting charge"
            min="10"
            max="100"
            step="5"
            value={charge}
            onChange={e => setCharge(+e.target.value)}
          />
          <button className="primary full" onClick={test}>
            <CheckCircle />
            Run six checks
          </button>
          <button className="full" onClick={() => start(true)}>
            <Play />
            Try virtual motors
          </button>
          <button className="full" onClick={() => start(false)}>
            <Cpu />
            Preview USB monitor
          </button>
          {hasDesktop && (
            <button
              className="full"
              onClick={() => {
                localStorage.setItem('bms-hw-target', 'virtual')
                go(6)
              }}
            >
              <Code2 />
              Compile & run in QEMU ESP32
            </button>
          )}

        </>
      ) : (
        <>
          <div className="lab-values">
            <span>
              Cell<b>{row.valid ? row.v.toFixed(2) + ' V' : '—'}</b>
            </span>
            <span>
              Current<b>{row.valid ? Math.round(row.i * 1000) + ' mA' : '—'}</b>
            </span>
            <span>
              Heat<b>{row.valid ? row.tc.toFixed(1) + ' °C' : '—'}</b>
            </span>
          </div>
          <p role="status">
            {row.reason ||
              (!drive
                ? 'USB preview · motor outputs off'
                : row.motor_a
                ? row.motor_b
                  ? 'Both motors on'
                  : 'Motor A only'
                : 'Press Start to spin the wheels.')}
          </p>
          {row.ai && (
            <p>
              Thermal AI · {row.ai.votes}/{row.ai.trees} votes for rapid heating
            </p>
          )}
          <div className="lab-actions">
            {(drive || row.reason) && (
              <button className="primary" onClick={() => push('arm')}>
                {row.reason ? 'Clear fault' : row.motor_a ? 'Stop' : 'Start'}
              </button>
            )}
            {drive && (
              <button disabled={!row.motor_a || row.warn} onClick={() => push('eco')}>
                {row.eco ? 'Normal' : 'ECO'}
              </button>
            )}
            <button onClick={() => pause(!paused)}>
              {paused ? <Play /> : <Pause />}
              {paused ? 'Resume' : 'Pause'}
            </button>
            {paused && <button onClick={tick}>Step</button>}
          </div>
          <Picker
            className="full"
            label="Virtual input"
            value={fault}
            onChange={setFault}
            options={Object.entries({
              normal: 'Normal readings',
              heat: 'Heat rise',
              battery: 'Battery disconnected',
              probe: 'Cell probe unplugged',
              air: 'Air probe unplugged',
              ina: 'INA219 disconnected',
              oled: 'OLED disconnected',
              over: 'Motor overload',
              freeze: 'Frozen readings'
            }).map(([value, label]) => ({ value, label, disabled: value === 'over' && !row.motor_a }))}
          />
          {fault !== 'normal' && (
            <button
              onClick={() => {
                setFault('normal')
                if (vm.current) update(vm.current.tick())
              }}
            >
              Restore inputs
            </button>
          )}
          <details>
            <summary>Virtual serial monitor</summary>
            <pre className="lab-log">
              {records
                .slice(-8)
                .map(r => '#' + r.seq + ' ' + r.state + ' ' + (r.valid ? r.v.toFixed(3) + ' V   ' + r.tc.toFixed(2) + ' °C' : r.reason))
                .join('\n')}
            </pre>
            <button onClick={() => saveFile('virtual-esp32.json', JSON.stringify({ source: 'synthetic', samples: records }, null, 2))}>
              <Download />
              Save last {records.length} samples
            </button>
          </details>
          <button
            onClick={() => {
              vm.current = null
              setRow(null)
            }}
          >
            <Unplug />
            Power off
          </button>
        </>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  )
}

export function saveFile(filename: string, contents: string) {
  const a = document.createElement('a')
  a.download = filename
  a.href = URL.createObjectURL(new Blob([contents], { type: 'text/plain;charset=utf-8' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 3000)
}

export function Workshop({ go, s, act }: WorkshopProps) {
  const [board, set] = useState<Board>(read)
  const [undo, remember] = useState<Board[]>([])
  const [chosen, select] = useState('esp')
  const [pick, pin] = useState<{ id: string; p: string } | null>(null)
  const [error, warn] = useState('')
  const [row, setRow] = useState<any>(null)
  const [result, show] = useState<ReturnType<typeof validateRig> | null>(null)
  const [wireView, setWireView] = useState<WireView>('all')
  const [zoom, magnify] = useState(false)
  const [manual, switchTool] = useState(false)
  const [focus, highlight] = useState<Wire>()
  const ok = prepared(board)
  const done = ok.every(Boolean)
  const index = ok.findIndex(v => !v)
  const next = groups[index]
  const unplaced = next?.parts.find(k => !board.at[k])
  const lead = wires.find(w => w.group === index && !board.links.includes(w.id))
  const [notice, note] = useState('')
  const qemuLive = Boolean(s?.source === 'qemu' && s?.port && s?.qemuProfile === 'virtual')

  function change(b: Board, layoutOnly = false) {
    remember(h => [...h.slice(-64), board])
    set(b)
    if (!layoutOnly) {
      setRow(null)
      show(null)
      pin(null)
      highlight(undefined)
      if (qemuLive && act) {
        void act('wires', openNetsFromBoard(b))
      }
    }
    warn('')
  }
  useEffect(() => {
    try {
      localStorage.setItem(key, JSON.stringify(board))
      if (!done) localStorage.removeItem('bms-check')
    } catch {
      note('Storage full. Your changes will last until you leave this page.')
    }
  }, [board])

  const liveOverlay = qemuLive && s?.local
    ? {
        ...s.local,
        display: s.oled ? s.oled.ok : !openNetsFromBoard(board).includes('sda') && !openNetsFromBoard(board).includes('scl')
      }
    : row

  function remove(w: Wire) {
    change({ ...board, links: board.links.filter(k => k !== w.id) })
    highlight(w)
  }
  function choose(id: string) {
    select(id)
    if (board.at[id] && !row) {
      switchTool(true)
    }
  }
  function tap(p: string) {
    if (!pick) {
      pin({ id: chosen, p })
      warn('')
      return
    }
    if (pick.id === chosen && p === pick.p) {
      pin(null)
      return
    }
    const b = join(board, pick.id, pick.p, chosen, p)
    if (!b) {
      warn('Those pins do not match. Try the highlighted connection.')
      return
    }
    if (b.links.length === board.links.length) {
      warn('Already connected. Choose a different pin.')
      return
    }
    change(b)
    switchTool(false)
  }
  function addStep(all = false) {
    const b = { at: { ...board.at }, links: [...board.links] }
    for (const part of next.parts)
      if (!b.at[part]) {
        b.at[part] = layout[part]
        if (!all) break
      }
    if (all || !unplaced)
      for (const w of wires)
        if (w.group === index && !b.links.includes(w.id)) {
          b.links.push(w.id)
          if (!all) break
        }
    change(b)
    switchTool(false)
  }
  function test() {
    try {
      const r = validateRig(board, adviseForest)
      show(r)
      if (r.passed)
        try {
          localStorage.setItem('bms-check', monitor.sourceHash)
        } catch {}
    } catch (e) {
      warn(String(e))
    }
  }
  const leftColumn = (
    <div className="build-left-pane">
      <section className={panel + ' build-board'}>
        <div className="panelhead">
          <h2 className="cat-title">
            <FlaskConical />
            Wiring
          </h2>
          <div className="row">
            <span className="subtle">{board.links.length} / {wires.length}</span>
            <Picker label="Visible wires" value={wireView} onChange={v => setWireView(v as WireView)}
              options={[{value:'all',label:'All wires'},{value:'signal',label:'Signals'},{value:'power',label:'Power'}]}/>
          </div>
        </div>
        <div className={'board-scroll' + (zoom ? ' zoom' : '')}>
          <Assembly
            board={board}
            select={choose}
            chosen={chosen}
            change={change}
            remove={remove}
            focus={focus || (!unplaced ? lead : undefined)}
            live={liveOverlay}
            wireLock={Boolean(row)}
            view={wireView}
          />
        </div>
        <div className="lab-actions compact">
          <button onClick={() => magnify(!zoom)}>{zoom ? 'Fit' : 'Zoom'}</button>
          <button
            disabled={!undo.length || !!row}
            onClick={() => {
              const b = undo[undo.length - 1]
              change(b)
              remember(undo.slice(0, -1))
            }}
          >
            <Undo2 />
            Undo
          </button>
          <button
            onClick={() =>
              change({ ...board, at: Object.fromEntries(Object.keys(board.at).map(k => [k, layout[k]])) }, true)
            }
          >
            Tidy
          </button>
          <button
            disabled={!!row}
            onClick={() => {
              change(done ? blank() : complete())
              switchTool(false)
            }}
          >
            {done ? 'Build from scratch' : 'Wire all'}
          </button>
        </div>
        {row&&<p>Power off before changing wires.</p>}
      </section>
    </div>
  )

  const rightColumn = (
    <>
      {!done && (
        <section className={panel + ' build-step'}>
          <div className="panelhead">
            <h2 className="cat-title">{next.title}</h2>
            <span className="status">Step {index + 1} of 8</span>
          </div>
          <div className="build-track">
            {ok.map((yes, i) => (
              <i key={i} data-done={yes} />
            ))}
          </div>
          <p>{next.hint}</p>
          {!unplaced && lead && (
            <div className="lead-pair">
              <strong>
                {names[lead.a]}
                <small>{lead.p}</small>
              </strong>
              <ArrowRight style={{ color: tint(lead) }} />
              <strong>
                {names[lead.b]}
                <small>{lead.q}</small>
              </strong>
            </div>
          )}
          <button className="primary full" data-next onClick={() => addStep()}>
            {unplaced ? <Plus /> : <Cable />}
            {unplaced ? 'Place ' + names[unplaced] : 'Connect this wire'}
          </button>
          <button onClick={() => addStep(true)}>Complete this step</button>
        </section>
      )}
      {result && (
        <section className={panel + ' checks'}>
          <div className="panelhead">
            <h2 className="cat-title">
              <CheckCircle />
              {result.passed ? 'All six checks passed' : 'Review checks'}
            </h2>
          </div>
          {result.checked.map(([name, ok]) => (
            <div className="between" key={String(name)}>
              {name}
              <b>{ok ? 'Pass' : 'Fail'}</b>
            </div>
          ))}
          <p>
            Simulated heat rise · AI at {result.alert}s, load limited at {result.limited}s, cutoff at {result.cutoff}s. No board was accessed.
          </p>
          <button className="primary" onClick={() => go(6)}>
            Open Studio <ChevronRight />
          </button>
        </section>
      )}
      {(done || qemuLive) && <Rig board={board} row={row} setRow={setRow} test={test} go={go} qemuLive={qemuLive} act={act} />}
      {!row && (
        <details className={panel + ' lab-parts'} >
          <summary>
            Parts tray{' '}
            <span>
              {Object.keys(board.at).length} / {Object.keys(names).length}
            </span>
          </summary>
          <div className="parts-shelf">
            {Object.keys(layout).map(k => (
              <button
                key={k}
                draggable
                onDragStart={e => e.dataTransfer.setData('text/plain', k)}
                onClick={() => {
                  if (!board.at[k]) {
                    change({ ...board, at: { ...board.at, [k]: layout[k] } })
                    select(k)
                  } else {
                    select(k)
                    switchTool(true)
                  }
                }}
              >
                {board.at[k] ? <Check /> : <Plus />}
                {names[k]}
              </button>
            ))}
          </div>
        </details>
      )}
      {!row && (
        <section className={panel + ' terminals'}>
          <button
            className="between"
            aria-expanded={manual}
            onClick={() => {
              switchTool(!manual)
              pin(null)
              warn('')
            }}
          >
            <Cable />
            Wire by hand <span>{manual ? '−' : '+'}</span>
          </button>
          {manual && (
            <>
              <p>
                {pick
                  ? 'From ' + names[pick.id] + ' · ' + pick.p + '. Select another part and pin.'
                  : 'Select a part, then tap its starting pin.'}
              </p>
              <Picker
                className="full"
                value={chosen}
                label="Component"
                onChange={select}
                options={Object.entries(names).map(([value, label]) => ({
                  value,
                  label,
                  disabled: !board.at[value]
                }))}
              />
              {board.at[chosen] ? (
                <div className="pin-bank">
                  {terminals(chosen).map(p => (
                    <button key={p} aria-pressed={chosen === pick?.id && pick.p === p} onClick={() => tap(p)}>
                      {p}
                    </button>
                  ))}
                </div>
              ) : (
                <button onClick={() => change({ ...board, at: { ...board.at, [chosen]: layout[chosen] } })}>
                  Place {names[chosen]}
                </button>
              )}
              {pick && (
                <button
                  onClick={() => {
                    pin(null)
                    warn('')
                  }}
                >
                  Cancel wire
                </button>
              )}
              {board.at[chosen] && (
                <button
                  onClick={() => {
                    const at = { ...board.at }
                    delete at[chosen]
                    change(normalize({ ...board, at }))
                  }}
                >
                  Remove {names[chosen]}
                </button>
              )}
            </>
          )}
        </section>
      )}
      {(error || notice) && (
        <div className="notice amber" role="alert">
          {error || notice}
        </div>
      )}
      {!row && (
        <details className={panel + ' connections'}>
          <summary>All connections</summary>
          {wires.map(w => (
            <button
              key={w.id}
              className="wire-summary"
              disabled={!board.at[w.a] || !board.at[w.b]}
              onMouseEnter={() => highlight(w)}
              onMouseLeave={() => highlight(undefined)}
              onFocus={() => highlight(w)}
              onBlur={() => highlight(undefined)}
              onClick={() =>
                board.links.includes(w.id) ? remove(w) : change({ ...board, links: [...board.links, w.id] })
              }
            >
              {board.links.includes(w.id) ? <Unplug /> : <Plus />}
              {names[w.a]} {w.p} → {names[w.b]} {w.q}
            </button>
          ))}
        </details>
      )}
      <p className="subtle">Keep the physical 18650 disconnected.</p>
    </>
  )
  return <WorkspaceColumns className="workshop" primary={leftColumn}>{rightColumn}</WorkspaceColumns>
}

export function Guide({ go, s }: Nav & { s?: any }) {
  const board = read()
  const ok = prepared(board)
  const checksDone = verified()
  const [mode, setMode] = useState<'virtual' | 'physical'>('virtual')
  const [boardInfo, setBoardInfo] = useState<any>(null)
  const pillRef = useRef<HTMLDivElement>(null)
  React.useLayoutEffect(() => bindChoiceMotion(pillRef.current), [])

  useEffect(() => {
    const tool = (window as any).bmsBoard
    if (!tool?.status) return
    tool.status().then((st: any) => st && setBoardInfo(st)).catch(() => {})
  }, [s?.source, s?.port])

  const qemuReady = Boolean(boardInfo?.qemu?.runtime?.available)
  const compilerReady = Boolean(boardInfo?.tools)
  const compiled = Boolean(boardInfo?.compiledVirtual || boardInfo?.compiled)
  const qemuFlashed = Boolean(boardInfo?.qemu?.device?.flashed)
  const qemuRunning = Boolean(s?.source === 'qemu' && s?.port)
  const usbRunning = Boolean(s?.source === 'hardware' && s?.port)

  const virtualSteps: Array<[string, string, number, string, boolean]> = [
    ['Explore the circuit', 'Open Virtual Build to see the 14 parts and 41 connections.', 5, 'Open Build', ok.some(Boolean)],
    ['Assemble the example', 'Follow all eight wiring steps or choose Wire all to load the example.', 5, 'Complete wiring', ok.every(Boolean)],
    ['Check the connections', 'Choose Run six checks in Virtual Build and review the results.', 5, 'Run six checks', checksDone],
    ['Select Virtual ESP32', 'In Firmware Studio, choose Virtual ESP32 under Device.', 6, 'Open Studio', boardInfo?.target !== 'usb'],
    ['Prepare the compiler & QEMU', 'Install the verified Espressif QEMU 9.2.2 runtime and Arduino CLI + ESP32 2.0.17 core once.', 6, 'Prepare tools', qemuReady && compilerReady],
    ['Compile the firmware', 'Choose Virtual sensors or Bare chip, then compile BMS_Monitor.ino.', 6, 'Compile in Studio', compiled],
    ['Flash the virtual board', 'Choose Flash & Start Virtual ESP32 and wait for verification.', 6, 'Flash Virtual ESP32', qemuFlashed],
    ['Start monitoring', 'Start the virtual board and look for live readings on the Workbench.', 0, 'Open Workbench', qemuRunning && (s?.total ?? 0) > 0],
    ['Test Normal and ECO modes', 'Click Start motors, observe both wheels and power draw, then switch to ECO to verify Motor B stops.', 0, 'Open Workbench', qemuRunning && s?.current?.mode === 'ECO'],
    ['Run thermal scenarios', 'Inject Heat rise or unplug a virtual probe in Fault tests / Pins and watch the ESP32 firmware trip and latch.', 0, 'Try Fault tests', false],
    ['Review AI predictions', 'Open Analysis → Thermal AI to inspect the 100-tree Random Forest votes and train a practice model.', 2, 'Open Analysis', false],
    ['Export results', 'Choose Virtual in History, then export CSV, JSON or PDF.', 3, 'Open History', false]
  ]

  const physicalSteps: Array<[string, string, number, string, boolean]> = [
    ['Connect the bare ESP32 through USB', 'Use a verified USB data cable with only the classic 30-pin CP2102 ESP32 connected (no battery or motors).', 6, 'Check Studio', false],
    ['Detect the correct device', 'Verify the CP210x / CH340 USB-UART COM port appears in Studio or Bench (Bluetooth ports are automatically rejected).', 6, 'Refresh ports', usbRunning],
    ['Prepare the compiler', 'Install Arduino CLI 1.5.1, ESP32 core 2.0.17, and sensor/OLED libraries in Studio.', 6, 'Prepare tools', compilerReady],
    ['Review the firmware', 'Confirm BENCH_OUTPUTS is 0 in BMS_Monitor.ino so motor outputs remain safely disabled.', 6, 'Inspect sketch', false],
    ['Confirm the upload target', 'Choose USB ESP32 under Device and verify the COM port before proceeding.', 6, 'Select USB target', boardInfo?.target === 'usb'],
    ['Flash the monitor firmware', 'Compile and upload after confirming the warning prompt. Keep USB connected until verification passes.', 6, 'Upload in Studio', Boolean(boardInfo?.uploaded)],
    ['Check serial messages', 'Choose USB on the Workbench and check that the accepted frame count increases.', 0, 'Open Workbench', usbRunning && (s?.total ?? 0) > 0],
    ['Review the pin guide', 'Check GPIO21/22 (I²C), GPIO14/13 (DS18B20 + 4.7kΩ pull-ups), GPIO25/26/27 (TB6612), and GPIO32/33 (buttons).', 1, 'Open Pin guide', false],
    ['Verify the sensor setup under supervision', 'Connect sensors only on a supervised cell-free, current-limited bench supply after checking wiring and shunt values.', 1, 'Inspect Pins', false],
    ['Begin read-only monitoring', 'Record verified USB telemetry in History and optionally enable read-only Thermal AI preview in Analysis.', 3, 'Open History', false]
  ]

  const steps = mode === 'virtual' ? virtualSteps : physicalSteps
  const [step,setStep] = useState(0)
  const currentStep = useRef<HTMLElement>(null)
  const [title,copy,dest,label] = steps[step]
  const jumpToStep = (index: number) => {
    setStep(index)
    currentStep.current?.scrollIntoView({block:'nearest'})
  }
  const changeMode = (next: typeof mode) => {
    if (mode !== next) { setMode(next); setStep(0) }
  }

  return (
    <>
      <div className="ui-page-bar">
        <div
          ref={pillRef}
          className="preference-pill guide-mode-switch"
          role="group"
          aria-label="Guide mode"
          style={{ '--preference-count': 2 } as React.CSSProperties}
        >
          <button aria-pressed={mode === 'virtual'} onClick={() => changeMode('virtual')}>
            <Cpu />
            Virtual ESP32
          </button>
          <button aria-pressed={mode === 'physical'} onClick={() => changeMode('physical')}>
            <Usb />
            USB ESP32
          </button>
        </div>
      </div>
      <div className="guide-grid">
        <section ref={currentStep} className={panel + ' guide-current'}>
          <div className="between">
            <span className="subtle">Step {step+1} of {steps.length}</span>
            <div className="row">
              <button className="icon" aria-label="Previous step" disabled={!step} onClick={()=>setStep(step-1)}><ChevronLeft/></button>
              <button className="icon" aria-label="Next step" disabled={step===steps.length-1} onClick={()=>setStep(step+1)}><ChevronRight/></button>
            </div>
          </div>
          <div aria-live="polite"><h2 className="cat-title">{title}</h2><p>{copy}</p></div>
          <button className="primary" onClick={()=>go(dest)}>{label}<ArrowRight/></button>
        </section>
        <nav className={panel + ' guide-steps'} aria-label="Setup steps">
          {steps.map(([name,,,,done],i)=>
            <button key={name} aria-current={i===step?'step':undefined} onClick={()=>jumpToStep(i)}>
              <span>{done?<Check aria-label="Complete"/>:i+1}</span>{name}
            </button>)}
        </nav>
        <div className="guide-support stack">
          <div className="notice amber"><AlertTriangle/>Keep the physical cell disconnected. Run heat and overload tests only on the virtual board.</div>
          {mode==='virtual'&&<details className={panel + ' guide-wiring'}>
            <summary>Wiring progress <span>{ok.filter(Boolean).length} / {groups.length}</span></summary>
            {groups.map((g,i)=><div className="between" key={g.title}><span>{g.title}</span><small>{ok[i]?'Wired':'Incomplete'}</small></div>)}
            <button onClick={()=>go(1)}>Pin Guide <ChevronRight/></button>
          </details>}
        </div>
      </div>
    </>
  )
}
