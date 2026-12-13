import forestData from './forestData.json'

type TreeNode = number | [number, number, TreeNode, TreeNode]
const TREES = forestData.trees as TreeNode[]
const REPORT = forestData.report

const LIMITS = { low: 3.20, high: 4.25, current: 0.35, warn: 40, stop: 45 }
const FAULTS: Record<string, string> = {
  normal: 'Normal inputs',
  heat: 'Heat rise',
  over: 'Overcurrent',
  sag: 'Low voltage',
  high: 'High voltage',
  probe: 'Probe loss',
  ina: 'INA219 loss',
  ambient: 'Hot air',
  freeze: 'Frozen sensors',
  stall: 'Motor overload',
  stop: 'Emergency stop'
}
const NETS = new Set([
  'sda', 'scl', 'cell', 'air', 'arm', 'eco', 'a', 'b', 'stby',
  'ma', 'mb', 'plus', 'vm', 'pack', 'alarm', 'led', 'usb'
])
const CAPACITY = 2.5
const SHUNT = 0.1
const STORAGE_KEY = 'bms-browser-runs-v1'

function roundTo(n: number, digits: number): number {
  const f = 10 ** digits
  return Math.round((n + Number.EPSILON) * f) / f
}

function nowIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

function cleanCell(x: unknown): string {
  const s = x == null ? '' : String(x)
  return /^[=+\-@]/.test(s.trimStart()) ? "'" + s : s
}

function csvEscape(val: unknown): string {
  const s = cleanCell(val)
  return /[",\r\n]/.test(s) ? '"' + s.replaceAll('"', '""') + '"' : s
}

function condition(v: number, i: number, tc: number, ta: number): string {
  if (v < LIMITS.low) return 'Low voltage'
  if (v > LIMITS.high) return 'High voltage'
  if (i > LIMITS.current) return 'Overcurrent'
  if (i < -0.005) return 'Reverse current'
  if (Math.max(tc, ta) >= LIMITS.stop) return 'Temperature limit'
  return ''
}

function voteForest(x: number[]): number {
  let votes = 0
  for (let node of TREES) {
    while (Array.isArray(node)) {
      node = x[node[0]] <= node[1] ? node[2] : node[3]
    }
    votes += node
  }
  return votes
}

export function adviseForest(a: any, b: any) {
  if (!a || !a.valid || !b || !b.valid || b.seq !== a.seq + 1) return null
  const dt = (b.ms - a.ms) / 1000
  if (dt < 0.5 || dt > 1.6) return null
  const slope = (b.tc - a.tc) / dt
  const x = [b.v, b.i, b.tc, b.ta, b.tc - b.ta, slope, b.w]
  return { votes: voteForest(x), trees: TREES.length, origin: REPORT.origin, slope: roundTo(slope, 3) }
}

class Simulator {
  initial: number
  sec = 0
  seq = 0
  state = 'READY'
  reason = ''
  ah = 0
  wh = 0
  tc = 29
  ta = 27
  fault = 'normal'
  eco = false
  warn = false
  open = new Set<string>()
  load = 50
  age = 0
  latest: any = null
  events: [number, string][] = []

  constructor(initial = 80) {
    if (initial < 1 || initial > 100) throw new Error('Choose a charge between 1 and 100%.')
    this.initial = initial
    this.event('Controller ready. Both motors are off.')
    this.sample()
  }

  event(msg: string) {
    this.events.push([this.sec, msg])
  }

  get soc(): number {
    return Math.max(0, this.initial - (100 * this.ah) / CAPACITY)
  }

  private hasAny(keys: string[]): boolean {
    return keys.some(k => this.open.has(k))
  }

  outputs(): [boolean, boolean] {
    const enabled = this.state === 'RUNNING' && !this.hasAny(['stby', 'pack', 'plus', 'vm'])
    const a = enabled && !this.hasAny(['ma', 'a'])
    const b = enabled && !this.warn && !this.eco && !this.hasAny(['mb', 'b'])
    return [a, b]
  }

  measure(): [number, number, number, number] {
    const [a, b] = this.outputs()
    const s = this.soc / 100
    const ocv = s < 0.10 ? 3.15 + 3.5 * s : s < 0.8 ? 3.5 + 0.64 * (s - 0.1) : 3.948 + 1.26 * (s - 0.8)
    const drag = this.load / 100
    const ia = a ? ((0.065 + 0.117 * drag + 0.002 * Math.sin(this.sec * 0.69)) * ocv) / 3.95 : 0
    const ib = b ? ((0.068 + 0.115 * drag + 0.0025 * Math.cos(this.sec * 0.87)) * ocv) / 3.95 : 0
    let i = ia + ib
    if ((this.fault === 'over' || this.fault === 'stall') && (a || b)) {
      i = this.fault === 'over' ? 0.44 : 0.61
    }
    let v = ocv - 0.11 * i
    if (this.fault === 'sag') v = 3.05
    if (this.fault === 'high') v = 4.32
    if (this.hasAny(['pack', 'plus'])) v = 0
    const ta = this.fault === 'ambient' ? 46 : this.ta
    const tc = this.fault === 'heat' ? Math.min(48, this.tc + this.age * 0.8) : this.tc
    return [roundTo(v, 5), roundTo(i, 5), roundTo(tc, 2), roundTo(ta, 2)]
  }

  invalid(): string {
    if (this.fault === 'freeze' && this.age >= 2) return 'Local sensors stale'
    if (this.fault === 'probe' || this.open.has('cell')) return 'Cell probe missing'
    if (this.open.has('air')) return 'Ambient probe missing'
    if (this.fault === 'ina' || this.hasAny(['sda', 'scl'])) return 'INA219 unavailable'
    return ''
  }

  sample() {
    const invalid = this.invalid()
    let [v, i, tc, ta] = this.measure()
    const why = invalid || (this.fault === 'stop' ? 'Emergency stop' : condition(v, i, tc, ta))
    const prev = this.warn
    this.warn = !invalid && Math.max(tc, ta) >= LIMITS.warn
    if (why && this.state !== 'FAULT') {
      this.reason = why
      this.state = 'FAULT'
      this.eco = false
      const trigger = invalid ? 'invalid readings' : `${v.toFixed(2)} V, ${(i * 1000).toFixed(0)} mA, ${Math.max(tc, ta).toFixed(1)} °C`
      this.event(`${why} at ${trigger}. Cutoff latched.`)
    } else if (!why && this.warn && !prev) {
      this.event('40 °C warning. Motor B inhibited.')
    }
    if (this.fault === 'freeze' && this.age < 2 && !why) return
    if (!why && prev !== this.warn) [v, i, tc, ta] = this.measure()
    const [a, b] = this.outputs()
    const mode = this.state !== 'RUNNING' ? 'OFF' : this.warn ? 'LIMITED' : this.eco ? 'ECO' : 'NORMAL'
    const row: any = {
      source: 'synthetic',
      ms: this.sec * 1000,
      seq: this.seq,
      valid: !invalid,
      reason: this.reason,
      state: this.state,
      mode,
      eco: this.eco,
      warn: this.warn,
      motor_a: a,
      motor_b: b,
      scenario: this.fault,
      disconnected: [...this.open].sort().join(' '),
      load: this.load,
      v,
      i,
      tc,
      ta,
      soc: roundTo(this.soc, 6),
      w: roundTo(v * i, 6),
      ah: roundTo(this.ah, 9),
      wh: roundTo(this.wh, 9),
      bus: roundTo(v - i * SHUNT, 5),
      shunt_mV: roundTo(i * SHUNT * 1000, 3)
    }
    if (invalid) {
      for (const name of ['v', 'i', 'tc', 'ta', 'soc', 'w', 'ah', 'wh', 'bus', 'shunt_mV']) row[name] = null
    }
    this.seq += 1
    this.latest = row
  }

  ready(): boolean {
    return (
      !this.invalid() &&
      this.fault === 'normal' &&
      !this.warn &&
      !condition(...this.measure()) &&
      !this.open.has('arm') &&
      this.soc > 0
    )
  }

  action(kind: string, value?: any) {
    if (kind === 'arm') {
      if (this.open.has('arm')) throw new Error('Reconnect the ARM wire first.')
      if (this.state === 'RUNNING') {
        this.state = 'READY'
        this.eco = false
        this.event('Stopped by ARM button.')
      } else if (!this.ready()) {
        throw new Error('Restore valid inputs before clearing or starting.')
      } else if (this.state === 'FAULT') {
        this.state = 'READY'
        this.reason = ''
        this.event('Fault cleared. Use ARM separately to run.')
      } else {
        this.state = 'RUNNING'
        this.event('Armed in NORMAL mode.')
      }
    } else if (kind === 'eco' || kind === 'mode') {
      if (this.state !== 'RUNNING' || this.warn || this.open.has('eco')) {
        throw new Error('ECO needs an active run, connected button and no heat warning.')
      }
      if (kind === 'mode' && value !== 'NORMAL' && value !== 'ECO') {
        throw new Error('Unknown motor mode.')
      }
      const target = kind === 'eco' ? !this.eco : value === 'ECO'
      if (target === this.eco) return
      this.eco = target
      this.event(this.eco ? 'ECO selected. Only motor A requested.' : 'NORMAL selected. Both motors requested.')
    } else if (kind === 'fault') {
      if (typeof value !== 'string' || !(value in FAULTS)) throw new Error('Unknown test.')
      const [a, b] = this.outputs()
      if ((value === 'over' || value === 'stall') && !(a || b)) throw new Error('Run a motor first.')
      this.fault = value
      this.age = 0
      this.event(value === 'normal' ? 'Inputs restored.' : 'Test started • ' + FAULTS[value])
    } else if (kind === 'load') {
      if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 100) {
        throw new Error('Invalid load.')
      }
      this.load = value
      this.event(`Motor drag set to ${value}%.`)
    } else if (kind === 'wire') {
      if (typeof value !== 'string' || !NETS.has(value)) throw new Error('Unknown wire.')
      if (this.open.has(value)) {
        this.open.delete(value)
        this.event(value.toUpperCase() + ' reconnected.')
      } else {
        this.open.add(value)
        this.event(value.toUpperCase() + ' disconnected.')
      }
    } else if (kind === 'restore') {
      this.open.clear()
      this.fault = 'normal'
      this.age = 0
      this.load = 50
      this.event('All wires and test inputs restored. Fault latch retained if set.')
    } else {
      throw new Error('Unknown simulator command.')
    }
    this.sample()
  }

  tick() {
    const row = this.latest
    this.sec += 1
    this.age += 1
    if (row.valid && this.state === 'RUNNING' && this.fault !== 'freeze') {
      this.ah += row.i / 3600
      this.wh += (row.v * row.i) / 3600
    }
    this.ta = 27 + 0.18 * Math.sin(this.sec / 91)
    const [a, b] = this.outputs()
    const i = row.valid && (a || b) ? row.i : 0
    this.tc += (this.ta + 38 * i * i - this.tc) / 160
    this.sample()
  }
}

type StoredRun = {
  id: number
  started: string
  source: string
  initial: number
  events: { sec: number; message: string }[]
  samples: any[]
}

export class BrowserLab {
  private sim!: Simulator
  private id = 0
  private speed = 1
  private paused = false
  private nextMs = 0
  private total = 0
  private history: any[] = []
  private events: { sec: number; message: string }[] = []
  private totals: Record<string, { seconds: number; wh: number }> = {}
  private archive: StoredRun[] = []
  private activeRun!: StoredRun
  private persistTimer = 0

  constructor() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]')
      if (Array.isArray(saved)) {
        this.archive = saved
        this.id = saved.reduce((m: number, r: any) => Math.max(m, Number(r?.id) || 0), 0)
      }
    } catch {
      this.archive = []
    }
    this.newRun(80)
  }

  private persistNow() {
    if (this.persistTimer) {
      window.clearTimeout(this.persistTimer)
      this.persistTimer = 0
    }
    try {
      const trimmed = this.archive.slice(-10).map(r => ({
        ...r,
        samples: r.samples.slice(-300)
      }))
      localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed))
    } catch {
      // Ignore quota errors in restricted browsing modes.
    }
  }

  private persist() {
    if (this.persistTimer) return
    this.persistTimer = window.setTimeout(() => this.persistNow(), 1200)
  }

  newRun(initial = 80) {
    this.sim = new Simulator(initial)
    this.paused = false
    this.total = 0
    this.history = []
    this.events = []
    this.totals = {
      NORMAL: { seconds: 0, wh: 0 },
      ECO: { seconds: 0, wh: 0 },
      LIMITED: { seconds: 0, wh: 0 }
    }
    this.nextMs = performance.now() + 1000 / this.speed
    this.id += 1
    this.activeRun = {
      id: this.id,
      started: nowIso(),
      source: 'synthetic',
      initial,
      events: [],
      samples: []
    }
    this.archive.push(this.activeRun)
    this.archive = this.archive.slice(-20)
    this.sync()
    this.persist()
  }

  private pushEvent(sec: number, msg: string) {
    const entry = { sec, message: msg }
    this.events.push(entry)
    this.events = this.events.slice(-100)
    this.activeRun.events.push(entry)
  }

  private record(row: any) {
    const last = this.history.at(-1) || null
    row.ai = adviseForest(last, row)
    if (
      last &&
      last.valid &&
      row.valid &&
      row.ms === last.ms &&
      row.seq === last.seq + 1 &&
      row.tc === last.tc &&
      row.ta === last.ta
    ) {
      row.ai = last.ai
    }
    if (last && last.valid && row.valid && last.mode in this.totals) {
      const dt = (row.ms - last.ms) / 1000
      if (dt > 0 && dt <= 1.6 && row.seq === last.seq + 1 && !last.disconnected) {
        const tot = this.totals[last.mode]
        tot.seconds += dt
        tot.wh += Math.max(0, row.wh - last.wh)
      }
    }
    this.history.push(row)
    this.history = this.history.slice(-180)
    this.total += 1
    this.activeRun.samples.push({ received: nowIso(), ...row })
    if (this.activeRun.samples.length > 1000) {
      this.activeRun.samples = this.activeRun.samples.slice(-1000)
    }
  }

  private sync() {
    for (const [sec, msg] of this.sim.events) this.pushEvent(sec, msg)
    this.sim.events = []
    if (this.sim.open.has('usb')) return
    const last = this.history.at(-1)
    if (!last || last.seq !== this.sim.latest.seq) {
      this.record({ ...this.sim.latest })
    }
  }

  step(): boolean {
    const t = performance.now()
    if (this.paused || t < this.nextMs) return false
    const count = Math.min(this.speed, Math.max(1, Math.floor(((t - this.nextMs) * this.speed) / 1000) + 1))
    for (let k = 0; k < count; k++) {
      this.sim.tick()
      this.sync()
    }
    this.nextMs = Math.max(t, this.nextMs + (count * 1000) / this.speed)
    this.persist()
    return true
  }

  action(cmd: string, value?: any, session?: number) {
    if (session !== undefined && session !== this.id) {
      throw new Error('Run changed. Refresh and try again.')
    }
    if (cmd === 'reset') {
      if (typeof value !== 'number' || value < 1 || value > 100) {
        throw new Error('Invalid initial charge.')
      }
      this.newRun(value)
    } else if (cmd === 'speed') {
      if (value !== 1 && value !== 5 && value !== 20 && value !== 60) {
        throw new Error('Unknown speed.')
      }
      this.speed = value
      this.nextMs = performance.now() + 1000 / this.speed
    } else if (cmd === 'pause') {
      this.paused = !this.paused
      this.nextMs = performance.now() + 1000 / this.speed
    } else if (cmd === 'step' && this.paused) {
      this.sim.tick()
      this.sync()
    } else {
      this.sim.action(cmd, value)
      this.sync()
    }
    this.persistNow()
    return this.state()
  }

  state() {
    const s = this.sim
    const last = this.history.at(-1) || null
    const link = !s.open.has('usb')
    const stale = !link || !last || s.sec - last.ms / 1000 >= 3
    return {
      id: this.id,
      source: 'synthetic',
      port: '',
      note: '',
      bad: 0,
      link,
      stale,
      current: stale ? null : last,
      local: s.latest,
      sec: s.sec,
      total: this.total,
      speed: this.speed,
      paused: this.paused,
      load: s.load,
      initial: s.initial,
      scenario: s.fault,
      wires: [...s.open].sort(),
      nets: [...NETS].sort(),
      ready: s.ready(),
      report: REPORT,
      totals: this.totals,
      events: this.events.slice(-30).reverse(),
      history: this.history.slice(-125).map(r => ({
        v: r.v, i: r.i, w: r.w, tc: r.tc, ta: r.ta,
        ms: r.ms, seq: r.seq, valid: r.valid, state: r.state, mode: r.mode, soc: r.soc
      }))
    }
  }

  runs() {
    return this.archive
      .filter(r => r.samples.length > 0)
      .slice()
      .reverse()
      .map(r => ({
        id: r.id,
        started: r.started,
        source: r.source,
        initial: r.initial,
        n: r.samples.length
      }))
  }

  runDetail(runId: number) {
    const r = this.archive.find(x => x.id === runId)
    if (!r) throw new Error('Unknown run')
    return {
      run: r.id,
      started: r.started,
      source: r.source,
      initial: r.initial,
      events: r.events,
      samples: r.samples
    }
  }

  exportBlob(runId: number, kind: 'csv' | 'json'): Blob {
    const data = this.runDetail(runId)
    if (kind === 'json') {
      return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' })
    }
    const keys = 'source seq ms valid state reason mode warn motor_a motor_b scenario disconnected load v i tc ta w soc ah wh bus shunt_mV'.split(' ')
    const header = ['run', 'received_utc', 'initial_pct', ...keys, 'heat_votes', 'trees', 'slope_C_s', 'training_source']
    const lines = [header.map(csvEscape).join(',')]
    for (const d of data.samples) {
      const ai = d.ai || {}
      const row = [runId, d.received, data.initial, ...keys.map(k => d[k]), ai.votes ?? '', ai.trees ?? (d.ai ? 21 : ''), ai.slope ?? '', ai.origin ?? (d.ai ? 'synthetic' : '')]
      lines.push(row.map(csvEscape).join(','))
    }
    return new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' })
  }

  projectCheck() {
    const rig = new Simulator(80)
    rig.action('arm')

    const meanWatts = (mode: string) => {
      const start = rig.wh
      for (let k = 0; k < 10; k++) {
        if (rig.latest.mode !== mode) return null
        rig.tick()
      }
      return roundTo((rig.wh - start) * 360, 4)
    }

    const normal = meanWatts('NORMAL')
    rig.action('mode', 'ECO')
    const eco = meanWatts('ECO')
    const [a0, b0] = rig.outputs()
    const reduced = a0 && !b0
    rig.action('mode', 'NORMAL')
    rig.action('fault', 'heat')
    const startSec = rig.sec
    let alert: number | null = null
    let limited: number | null = null
    let cutoff: number | null = null
    for (let k = 0; k < 35; k++) {
      const prev = rig.latest
      rig.tick()
      const sample = rig.latest
      const advice = adviseForest(prev, sample)
      const elapsed = rig.sec - startSec
      if (alert === null && advice && advice.votes > TREES.length / 2) alert = elapsed
      const [oa, ob] = rig.outputs()
      if (limited === null && sample.mode === 'LIMITED' && oa && !ob) limited = elapsed
      if (rig.state === 'FAULT' && rig.reason === 'Temperature limit' && !oa && !ob) {
        cutoff = elapsed
        break
      }
    }

    rig.action('restore')
    const [r1a, r1b] = rig.outputs()
    const latched = rig.state === 'FAULT' && !r1a && !r1b
    rig.action('arm')
    const [r2a, r2b] = rig.outputs()
    const ready = rig.state === 'READY' && !r2a && !r2b
    rig.action('arm')
    const [r3a, r3b] = rig.outputs()
    const restart = ready && r3a && r3b
    const passed = Boolean(
      normal && eco && eco < normal && reduced && alert !== null && limited !== null &&
      cutoff !== null && alert < limited && limited < cutoff && latched && restart
    )
    return { normal, eco, reduced, alert, limited, cutoff, latched, restart, passed }
  }
}
