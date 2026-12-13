import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle,
  Code2,
  Cpu,
  Download,
  FileCode2,
  Play,
  RefreshCw,
  RotateCcw,
  Terminal,
  Upload,
  Usb,
  Wrench
} from 'lucide-react'
import { Picker } from './Picker'
import { bindChoiceMotion } from './studio/choice-motion.js'
import { panel, saveFile, verified } from './Workshop'
import { wires as labWires } from './virtual.js'
// @ts-ignore Vite loads the actual Arduino source as plain text.
import sketchText from '../firmware/BMS_Monitor/BMS_Monitor.ino?raw'

const stock: string = sketchText.replaceAll('\r\n', '\n')
const localKey = 'bms-sketch-1'
const stockKey = 'bms-base-1'
const targetKey = 'bms-hw-target'
const profileKey = 'bms-qemu-profile'

export type QemuRuntimeInfo = {
  available: boolean
  source?: string
  error?: string
}
export type QemuDeviceInfo = {
  flashExists?: boolean
  flashCorrupt?: boolean
  flashed?: boolean
  profile?: string
  sketchHash?: string
  firmwareLabel?: string
  flashedAt?: string
  running?: boolean
}
export type BoardProgress = {
  percent: number | null
  phase?: string
  label?: string
} | null
export type BoardStatus = {
  busy: boolean
  tools: boolean
  prebuilt?: { virtual?: boolean; production?: boolean }
  stage: string
  progress?: BoardProgress
  compiled: string
  compiledVirtual?: string
  compiledProfile?: string
  error: string
  log: string
  uploaded: string
  target?: 'virtual' | 'usb'
  qemu?: {
    runtime: QemuRuntimeInfo
    device: QemuDeviceInfo
  }
}
type Port = { port: string; kind: string; label: string; usb: boolean }
declare global {
  interface Window {
    bmsBoard?: {
      status(): Promise<BoardStatus>
      onStatus?: (callback: (status: BoardStatus) => void) => () => void
      run: (action: string, s?: string, port?: string, options?: Record<string, any>) => Promise<BoardStatus>
      importIno?: () => Promise<{ name: string; content: string } | null>
      exportIno?: (source: string, name?: string) => Promise<boolean>
    }
  }
}

export function FlashTerminal({
  status,
  busy,
  error,
  compact = false,
  showTerminal = true
}: {
  status?: BoardStatus | null
  busy: boolean
  error?: string
  compact?: boolean
  showTerminal?: boolean
}) {
  const [open, setOpen] = useState(false)
  const termRef = useRef<HTMLPreElement>(null)
  const logText = status?.log || ''
  const lines = useMemo(
    () =>
      logText
        .split('\n')
        .map(l => l.trimEnd())
        .filter(Boolean),
    [logText]
  )
  const latestLine = lines.length ? lines[lines.length - 1] : ''
  const pct = typeof status?.progress?.percent === 'number' ? Math.max(0, Math.min(100, status.progress.percent)) : null
  const errMsg = error || status?.error || ''
  const show = busy || Boolean(errMsg) || (showTerminal && Boolean(logText))

  useEffect(() => {
    if (busy || errMsg) setOpen(true)
  }, [busy, errMsg])

  useEffect(() => {
    const el = termRef.current
    if (!el || !open) return
    el.scrollTop = el.scrollHeight
  }, [logText, open])

  if (!show) return null

  const headline = status?.progress?.label || status?.stage || (busy ? 'Working…' : 'Ready')

  return (
    <div className={'flash-terminal-panel' + (compact ? ' compact' : '')}>
      <div className="flash-progress-head">
        <strong role="status" className="flash-stage-label">
          {headline}
        </strong>
        {busy && (
          <span className="flash-pct-pill">
            {pct !== null ? `${pct}%` : 'Working…'}
          </span>
        )}
      </div>
      {busy &&
        (pct !== null ? (
          <progress value={pct} max={100} aria-label={`${headline} (${pct}%)`} />
        ) : (
          <progress aria-label={headline} />
        ))}
      {busy && latestLine && latestLine !== headline && (
        <div className="flash-live-line" title={latestLine}>
          <code>{latestLine}</code>
        </div>
      )}
      {showTerminal && logText && (
        <div className="bms-terminal-box">
          <div className="bms-terminal-bar">
            <span>
              <Terminal /> Terminal output
            </span>
            <button type="button" className="bms-terminal-toggle" onClick={() => setOpen(v => !v)}>
              {open ? 'Hide' : 'Show'}
            </button>
          </div>
          {open && (
            <pre ref={termRef} className="lab-log bms-terminal">
              {logText.slice(-8000)}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}

const readDraft = () => {
  try {
    return localStorage.getItem(localKey) ?? stock
  } catch {
    return stock
  }
}

function escapeHtml(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

const KEYWORDS = new Set([
  'void', 'bool', 'int', 'long', 'float', 'double', 'char', 'uint8_t', 'uint16_t', 'uint32_t',
  'int16_t', 'int32_t', 'size_t', 'const', 'constexpr', 'static', 'struct', 'class', 'explicit',
  'inline', 'if', 'else', 'for', 'while', 'return', 'break', 'continue', 'true', 'false', 'nullptr'
])

function highlightCppLines(lines: string[]): string {
  let inBlock = false
  return lines
    .map(line => {
      if (!line) return ' '
      if (inBlock) {
        const end = line.indexOf('*/')
        if (end < 0) return `<span class="tok-comment">${escapeHtml(line)}</span>`
        inBlock = false
        return (
          `<span class="tok-comment">${escapeHtml(line.slice(0, end + 2))}</span>` +
          highlightCppLine(line.slice(end + 2))
        )
      }
      const start = line.indexOf('/*')
      if (start >= 0) {
        const close = line.indexOf('*/', start + 2)
        if (close < 0) {
          inBlock = true
          return (
            highlightCppLine(line.slice(0, start)) +
            `<span class="tok-comment">${escapeHtml(line.slice(start))}</span>`
          )
        }
      }
      return highlightCppLine(line)
    })
    .join('\n')
}

function highlightCppLine(line: string): string {
  if (!line) return ''
  const tokenRe = /(\/\/.*$|\/\*.*?\*\/|"(?:\\.|[^"\\])*"|^\s*#\w+|\b\d+(?:\.\d+)?f?\b|\b[A-Za-z_]\w*\b)/gm
  let out = ''
  let last = 0
  for (const m of line.matchAll(tokenRe)) {
    const idx = m.index ?? 0
    if (idx > last) out += escapeHtml(line.slice(last, idx))
    const tok = m[0]
    let cls = ''
    if (tok.startsWith('//') || tok.startsWith('/*')) cls = 'tok-comment'
    else if (tok.startsWith('"')) cls = 'tok-string'
    else if (tok.trimStart().startsWith('#')) cls = 'tok-pre'
    else if (/^\d/.test(tok)) cls = 'tok-num'
    else if (KEYWORDS.has(tok)) cls = 'tok-kw'
    out += cls ? `<span class="${cls}">${escapeHtml(tok)}</span>` : escapeHtml(tok)
    last = idx + tok.length
  }
  if (last < line.length) out += escapeHtml(line.slice(last))
  return out
}

function explainError(raw: string): string {
  if (!raw) return ''
  if (/BENCH_OUTPUTS/i.test(raw)) return 'Physical USB boards require BENCH_OUTPUTS 0 for safety. Restore or set BENCH_OUTPUTS 0 before uploading to USB.'
  if (/setup\(\)|loop\(\)/i.test(raw)) return 'Add both setup() and loop() functions so the sketch compiles for ESP32.'
  if (/checksum|SHA256|verification/i.test(raw)) return 'Download verification failed. Check your internet connection and click Retry.'
  if (/classic ESP32|Chip is/i.test(raw)) return 'The connected board did not identify as a classic ESP32 (ESP32-WROOM / CP2102).'
  if (/Disconnect the serial monitor/i.test(raw)) return 'Stop the active serial monitor before writing firmware.'
  if (/corrupt|flash size/i.test(raw)) return 'The virtual flash image needs repair. Use Reset virtual flash or Restore bundled firmware.'
  if (/sketch changed/i.test(raw)) return 'You edited the sketch after the last build. Compile the updated sketch before flashing.'
  return 'Review the compiler or tool message below, fix the issue, and retry.'
}

function readSavedBoardWires(): string[] {
  try {
    const saved = JSON.parse(localStorage.getItem('bms-assembly-v1') || 'null')
    if (!saved || !Array.isArray(saved.links)) return []
    const linked = new Set<string>(saved.links)
    const missing = new Set<string>()
    for (const w of labWires) {
      if (!linked.has(w.id)) missing.add(w.net)
    }
    return [...missing]
  } catch {
    return []
  }
}

function Segmented({
  label,
  kind,
  children
}: {
  label: string
  kind: string
  children: React.ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const count = React.Children.count(children) || 2
  React.useLayoutEffect(() => bindChoiceMotion(ref.current), [])
  return (
    <div
      ref={ref}
      className={'preference-pill ' + kind}
      role="group"
      aria-label={label}
      style={{ '--preference-count': count } as React.CSSProperties}
    >
      {children}
    </div>
  )
}

export function Firmware({
  s,
  go,
  act
}: {
  s: {
    port: string
    source: string
    qemuProfile?: string
    link: boolean
    current: any
    stale: boolean
    total: number
    bad: number
    serialLog?: string[]
    initial?: number | null
    load?: number | null
  }
  go: (i: number) => void
  act: (cmd: string, value?: any) => Promise<boolean>
}) {
  const tool = window.bmsBoard
  const [status, set] = useState<BoardStatus>()
  const [ports, devices] = useState<Port[]>([])
  const [port, pick] = useState('')
  const [target, setTarget] = useState<'virtual' | 'usb'>(() =>
    localStorage.getItem(targetKey) === 'usb' ? 'usb' : 'virtual'
  )
  const [profile, setProfile] = useState<'virtual' | 'production'>(() =>
    localStorage.getItem(profileKey) === 'production' ? 'production' : 'virtual'
  )
  const [source, edit] = useState(readDraft)
  const [notice, note] = useState('')
  const [waiting, wait] = useState(false)
  const [backup, save] = useState<string | null>(null)
  const [raw, stream] = useState<any[]>([])
  const [serialView, setSerialView] = useState<'all' | 'json'>('all')
  const [lastAction, setLastAction] = useState<{ action: string; options?: Record<string, any> } | null>(null)

  const area = useRef<HTMLTextAreaElement>(null)
  const gutter = useRef<HTMLDivElement>(null)
  const pre = useRef<HTMLPreElement>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const [position, locate] = useState(1)

  const busy = !!status?.busy || waiting
  const selected = ports.find(x => x.port === port)
  const ok = verified()
  const custom = source !== stock
  const compiledProd = !!status?.compiled && status.compiled === source && status.tools
  const compiledVirt = !!status?.compiledVirtual && status.compiledVirtual === source && status.tools
  const compiled = target === 'usb' ? compiledProd : profile === 'virtual' ? compiledVirt : compiledProd

  const qemuRuntime = status?.qemu?.runtime
  const qemuDevice = status?.qemu?.device
  const qemuRunning = Boolean(qemuDevice?.running || (s.source === 'qemu' && s.port))
  const usbConnected = Boolean(s.source === 'hardware' && s.port)

  const lines = useMemo(() => source.split('\n'), [source])
  const highlightedHtml = useMemo(() => highlightCppLines(lines), [lines])

  const scan = async () => {
    if (!tool) return
    try {
      const found: Port[] = (await (await fetch('/api/ports')).json()).filter(
        (x: Port) => x.usb && x.kind === 'usb'
      )
      devices(found)
      pick(
        old =>
          found.find(x => x.port === old)?.port ||
          found.find(x => x.port === s.port)?.port ||
          (found.length === 1 ? found[0].port : '')
      )
    } catch {
      devices([])
      pick('')
    }
  }

  useEffect(() => {
    if (!tool) return
    let live = true
    const read = () =>
      tool
        .status()
        .then(q => {
          if (live && q) set(q)
        })
        .catch(() => {
          if (live) note('Studio connection interrupted. Reopen this page.')
        })
    read()
    scan()
    const offStatus = tool.onStatus?.(q => {
      if (live && q) set(q)
    })
    const tick = setInterval(read, 900)
    const usb = setInterval(scan, 2000)
    return () => {
      live = false
      offStatus?.()
      clearInterval(tick)
      clearInterval(usb)
    }
  }, [s.port, s.source])

  useEffect(() => {
    stream([])
  }, [s.port, s.source])
  useEffect(() => {
    if (s.port && s.current) stream(prev => [...prev.slice(-59), s.current])
  }, [s.port, s.current?.seq])

  function write(v: string) {
    edit(v)
    note('')
    try {
      if (v === stock) {
        localStorage.removeItem(localKey)
        localStorage.removeItem(stockKey)
      } else {
        localStorage.setItem(localKey, v)
      }
    } catch {
      note('Draft storage unavailable. Export the .ino file to keep your edits.')
    }
  }

  async function run(action: string, options: Record<string, any> = {}) {
    if (!tool || busy) return
    note('')
    setLastAction({ action, options })
    wait(true)
    try {
      const mergedOptions = {
        profile,
        wires: readSavedBoardWires(),
        initial: s.initial ?? 80,
        load: s.load ?? 50,
        drive: profile === 'virtual',
        ...options
      }
      const r = await tool.run(action, source, port, mergedOptions)
      if (r) set(r)
      else note('Studio busy. Try again.')
    } catch {
      note('Could not start this task. Check your installation and try again.')
    } finally {
      wait(false)
    }
  }

  async function switchTarget(next: 'virtual' | 'usb') {
    if (next === target || busy) return
    setTarget(next)
    localStorage.setItem(targetKey, next)
    if (!tool) return
    if (next === 'usb' && qemuRunning) {
      await run('qemu:stop')
      await act('source', 'hardware')
    } else if (next === 'virtual' && usbConnected) {
      await act('disconnect', s.port)
      await act('source', 'qemu')
    }
    await tool.run('target:set', '', '', { target: next }).then(r => r && set(r)).catch(() => {})
  }

  function switchProfile(next: 'virtual' | 'production') {
    if (next === profile || busy) return
    setProfile(next)
    localStorage.setItem(profileKey, next)
  }

  async function importSketch() {
    if (busy) return
    if (tool?.importIno) {
      try {
        const picked = await tool.importIno()
        if (picked?.content) {
          save(source)
          write(picked.content)
          note(`Imported ${picked.name}`)
        }
      } catch (err: any) {
        note(String(err?.message || 'Could not import sketch.'))
      }
      return
    }
    fileInput.current?.click()
  }

  async function exportSketch() {
    if (tool?.exportIno) {
      try {
        await tool.exportIno(source, 'BMS_Monitor.ino')
        return
      } catch {}
    }
    saveFile('BMS_Monitor.ino', source)
  }

  function syncScroll() {
    const ta = area.current
    if (!ta) return
    if (gutter.current) gutter.current.scrollTop = ta.scrollTop
    if (pre.current) {
      pre.current.scrollTop = ta.scrollTop
      pre.current.scrollLeft = ta.scrollLeft
    }
  }

  const targetBanner =
    target === 'virtual'
      ? `Target: Virtual ESP32 (${profile === 'virtual' ? 'Virtual circuit' : 'Production bare'})`
      : `Target: USB ESP32${selected ? ' · ' + selected.port : ' · No port selected'}`

  const compileHint = !tool
    ? 'Install the Windows app to compile, emulate, and flash ESP32 firmware.'
    : busy
    ? 'Keep Jekel BMS open while this task runs.'
    : !compiled
    ? 'Sketch has not been compiled for the active target/profile yet. Compile before flashing.'
    : target === 'virtual'
    ? 'Compiled build matches the editor. Ready to flash Virtual ESP32.'
    : usbConnected
    ? 'Disconnect the USB serial monitor before uploading.'
    : !ok
    ? 'Run all six virtual checks in Build before uploading to physical hardware.'
    : !selected
    ? ports.length
      ? 'Select the USB ESP32 COM port.'
      : 'Connect your bare classic ESP32 with a USB data cable.'
    : 'Ready to verify chip ID and upload to ' + selected.port + '.'

  const uploadUsbReady = compiledProd && !!selected && !busy && !usbConnected && ok
  const flashVirtualReady = compiled && !busy && !!qemuRuntime?.available

  return (
    <div className="workgrid workshop studio-tools">
      <div className="stack">
        {/* Card 3 - Firmware editor */}
        <section className={panel + ' editor'}>
          <div className="panelhead">
            <h2 className="cat-title">
              <FileCode2 />
              BMS_Monitor.ino
            </h2>
            <span className="status">{custom ? 'Local draft' : 'Bundled sketch'}</span>
          </div>
          <p>
            Classic 30-pin ESP32 · esp32:esp32:esp32 · 115200 baud · Real Arduino C++ source compiled locally.
          </p>
          <div className="code-editor">
            <div className="code-gutter" ref={gutter} aria-hidden="true">
              {lines.map((_, idx) => (
                <span key={idx} className={idx + 1 === position ? 'active' : undefined}>
                  {idx + 1}
                </span>
              ))}
            </div>
            <div className="code-stage">
              <pre
                className="code-highlight"
                ref={pre}
                aria-hidden="true"
                dangerouslySetInnerHTML={{ __html: highlightedHtml }}
              />
              <textarea
                aria-label="Arduino sketch"
                ref={area}
                wrap="off"
                spellCheck={false}
                autoCorrect="off"
                autoCapitalize="off"
                readOnly={busy}
                value={source}
                maxLength={140000}
                onScroll={syncScroll}
                onSelect={e =>
                  locate(source.slice(0, e.currentTarget.selectionStart).split('\n').length)
                }
                onChange={e => write(e.target.value)}
                onKeyDown={e => {
                  if (e.key === 'Tab' && !e.shiftKey && !busy && e.ctrlKey) {
                    e.preventDefault()
                    const a = e.currentTarget
                    a.setRangeText('  ', a.selectionStart, a.selectionEnd, 'end')
                    write(a.value)
                  }
                }}
              />
            </div>
          </div>
          <input
            ref={fileInput}
            type="file"
            accept=".ino,.txt"
            hidden
            onChange={async e => {
              const f = e.target.files?.[0]
              e.target.value = ''
              if (!f) return
              if (f.size > 140000) {
                note('Sketch must be under 140 KB.')
                return
              }
              const txt = (await f.text()).replaceAll('\r\n', '\n')
              save(source)
              write(txt)
              note(`Imported ${f.name}`)
            }}
          />
          <div className="between">
            <small>
              Line {position} of {lines.length} · {compiled ? 'Build synced' : 'Uncompiled'}
            </small>
            <div className="lab-actions compact">
              <button disabled={busy} onClick={importSketch}>
                <Upload />
                Import .ino
              </button>
              <button onClick={exportSketch}>
                <Download />
                Export .ino
              </button>
              <button
                disabled={busy || (!custom && !backup)}
                onClick={() => {
                  if (custom) {
                    save(source)
                    write(stock)
                  } else if (backup) {
                    write(backup)
                    save(null)
                  }
                }}
              >
                <RotateCcw />
                {!custom && backup ? 'Undo' : 'Restore'}
              </button>
            </div>
          </div>
          {custom && (
            <div className="notice amber">
              <AlertTriangle />
              Edited sketch: previous builds are invalidated until you recompile. Physical USB uploads require BENCH_OUTPUTS 0.
            </div>
          )}
        </section>

        {/* Card 5 - Serial monitor */}
        {tool && (
          <section className={panel + ' serial'}>
            <div className="panelhead">
              <h2 className="cat-title">
                <Terminal />
                Serial monitor
              </h2>
              <span className={'status ' + (s.port && !s.stale ? 'green' : '')}>
                <i />
                {s.port || 'Offline'}
              </span>
            </div>
            {s.port ? (
              <>
                <div className="between">
                  <p>
                    {s.stale
                      ? 'Waiting for telemetry…'
                      : s.current?.valid
                      ? 'Receiving valid telemetry'
                      : s.current?.reason || 'Booting / sensor check'}{' '}
                    · {s.total} accepted · {s.bad} rejected
                  </p>
                  <Segmented label="Serial log view" kind="serial-tabs">
                    <button
                      aria-pressed={serialView === 'all'}
                      onClick={() => setSerialView('all')}
                    >
                      UART0 raw
                    </button>
                    <button
                      aria-pressed={serialView === 'json'}
                      onClick={() => setSerialView('json')}
                    >
                      Decoded JSON
                    </button>
                  </Segmented>
                </div>
                <pre className="lab-log">
                  {serialView === 'all'
                    ? (s.serialLog?.length ? s.serialLog.slice(-60).join('\n') : 'Listening at 115200 baud…')
                    : raw
                        .slice()
                        .reverse()
                        .map(r => JSON.stringify(r))
                        .join('\n') || 'Waiting for valid JSON frames…'}
                </pre>
                <div className="lab-actions compact">
                  {s.source === 'qemu' ? (
                    <button disabled={busy} onClick={() => run('qemu:stop')}>
                      Stop Virtual ESP32
                    </button>
                  ) : (
                    <button onClick={() => act('disconnect', s.port)}>Disconnect monitor</button>
                  )}
                  <button disabled={busy} onClick={() => go(0)}>
                    Open Bench
                    <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <>
                <p>
                  Start Virtual ESP32 or connect USB ESP32 to inspect real-time boot messages and 115200-baud JSON frames.
                </p>
                <button disabled={busy} onClick={() => go(0)}>
                  Open Bench
                  <ArrowRight />
                </button>
              </>
            )}
          </section>
        )}
      </div>

      <div className="stack">
        {/* Card 1 - Device selection */}
        <section className={panel + ' device-select'}>
          <div className="panelhead">
            <h2 className="cat-title">
              <Cpu />
              Device selection
            </h2>
            <span className={'status ' + (target === 'virtual' ? 'green' : '')}>{target === 'virtual' ? 'QEMU' : 'USB'}</span>
          </div>
          <div className="target-banner" role="status">
            {target === 'virtual' ? <Cpu /> : <Usb />}
            <strong>{targetBanner}</strong>
          </div>
          <Segmented label="Target device" kind="hw-target-switch">
            <button
              aria-pressed={target === 'virtual'}
              disabled={busy}
              onClick={() => switchTarget('virtual')}
            >
              <Cpu />
              Virtual ESP32
            </button>
            <button
              aria-pressed={target === 'usb'}
              disabled={busy}
              onClick={() => switchTarget('usb')}
            >
              <Usb />
              USB ESP32
            </button>
          </Segmented>

          {target === 'virtual' ? (
            <div className="inside">
              <label className="subtle">Virtual firmware profile</label>
              <Segmented label="Virtual firmware profile" kind="profile-switch">
                <button
                  aria-pressed={profile === 'virtual'}
                  disabled={busy}
                  onClick={() => switchProfile('virtual')}
                >
                  Virtual circuit
                </button>
                <button
                  aria-pressed={profile === 'production'}
                  disabled={busy}
                  onClick={() => switchProfile('production')}
                >
                  Production bare
                </button>
              </Segmented>
              <p>
                {profile === 'virtual'
                  ? 'Hybrid QEMU mode: runs compiled ESP32 code bridged to your Build/Pins virtual sensors, OLED, and motors.'
                  : 'Bare-board mode: flashes unmodified BMS_Monitor.ino to QEMU with no virtual sensors (expects "INA219 unavailable").'}
              </p>
            </div>
          ) : (
            tool && (
              <div className="inside">
                <div className="row">
                  <Picker
                    className="port"
                    label="Upload port"
                    value={port}
                    disabled={busy || !ports.length || usbConnected}
                    onChange={pick}
                    options={[
                      { value: '', label: ports.length ? 'Choose USB port' : 'Waiting for USB' },
                      ...ports.map(p => ({ value: p.port, label: p.port + ' · ' + p.label }))
                    ]}
                  />
                  <button className="icon" disabled={busy} onClick={scan} aria-label="Refresh USB ports">
                    <RefreshCw />
                  </button>
                </div>
                <p>USB only. Keep physical lithium cells, motor driver, and external modules disconnected while flashing.</p>
              </div>
            )
          )}
        </section>

        {/* Card 2 - Connection status */}
        {tool && (
          <section className={panel + ' connection-card'}>
            <div className="panelhead">
              <h2 className="cat-title">
                <Usb />
                Connection status
              </h2>
              <span
                className={
                  'status ' +
                  (target === 'virtual'
                    ? qemuRunning
                      ? 'green'
                      : qemuRuntime?.available
                      ? ''
                      : 'amber'
                    : usbConnected
                    ? 'green'
                    : '')
                }
              >
                <i />
                {target === 'virtual'
                  ? qemuRunning
                    ? 'Running'
                    : qemuRuntime?.available
                    ? 'Stopped'
                    : 'Runtime needed'
                  : usbConnected
                  ? 'Connected'
                  : selected
                  ? 'Port ready'
                  : 'Offline'}
              </span>
            </div>

            {target === 'virtual' ? (
              <div className="inside">
                <dl>
                  <dt>QEMU runtime</dt>
                  <dd>{qemuRuntime?.available ? 'Espressif QEMU 9.2.2 ✓' : 'Not installed'}</dd>
                  <dt>Virtual 4 MB flash</dt>
                  <dd>
                    {qemuDevice?.flashCorrupt
                      ? 'Corrupted'
                      : qemuDevice?.flashed
                      ? qemuDevice.firmwareLabel || 'Flashed ✓'
                      : qemuDevice?.flashExists
                      ? 'Blank (0xFF)'
                      : 'Not created'}
                  </dd>
                  <dt>Active profile</dt>
                  <dd>{qemuDevice?.profile || 'None'}</dd>
                </dl>
                {!qemuRuntime?.available ? (
                  <div className="lab-actions compact">
                    <button className="primary" disabled={busy} onClick={() => run('qemu:install')}>
                      <Download />
                      Install Virtual ESP32 runtime
                    </button>
                    <button disabled={busy} onClick={() => run('qemu:import-local')}>
                      Import local QEMU folder…
                    </button>
                  </div>
                ) : !qemuDevice?.flashExists || qemuDevice?.flashCorrupt ? (
                  <button className="primary full" disabled={busy} onClick={() => run('qemu:create')}>
                    <Cpu />
                    {qemuDevice?.flashCorrupt ? 'Repair 4 MB virtual flash' : 'Create virtual ESP32'}
                  </button>
                ) : (
                  <div className="lab-actions compact">
                    {!qemuRunning ? (
                      <button
                        className="primary"
                        disabled={busy || !qemuDevice?.flashed}
                        onClick={() => run('qemu:start')}
                      >
                        <Play />
                        Start Virtual ESP32
                      </button>
                    ) : (
                      <>
                        <button disabled={busy} onClick={() => run('qemu:restart')}>
                          <RefreshCw />
                          Restart
                        </button>
                        <button disabled={busy} onClick={() => run('qemu:stop')}>
                          Stop
                        </button>
                      </>
                    )}
                    {qemuRunning && (
                      <button className="primary" onClick={() => go(0)}>
                        Open Bench
                        <ArrowRight />
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="inside">
                <dl>
                  <dt>Selected port</dt>
                  <dd>{selected ? `${selected.port} · ${selected.label}` : 'None'}</dd>
                  <dt>Serial monitor</dt>
                  <dd>{usbConnected ? `Active (${s.total} frames)` : 'Disconnected'}</dd>
                </dl>
                {usbConnected && (
                  <div className="lab-actions compact">
                    <button disabled={busy} onClick={() => act('disconnect', s.port)}>
                      Disconnect {s.port}
                    </button>
                    <button className="primary" onClick={() => go(0)}>
                      Open Bench
                      <ArrowRight />
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>
        )}

        {/* Card 4 - Compile and flash */}
        <section className={panel + ' setup'}>
          <div className="panelhead">
            <h2 className="cat-title">
              <Play />
              Compile and flash
            </h2>
            <span className={'status ' + (compiled ? 'green' : '')}>{compiled ? 'Compiled' : 'Not built'}</span>
          </div>

          <div className="studio-step">
            <b>{ok ? '✓' : '1'}</b>
            <div>
              <strong>Verify virtual wiring</strong>
              <p>{ok ? 'All six virtual circuit checks passed.' : 'Optional for QEMU; required before USB upload.'}</p>
            </div>
          </div>

          <div className="studio-step">
            <b>{compiled ? '✓' : '2'}</b>
            <div>
              <strong>Compile sketch</strong>
              <p>
                {compiled
                  ? `Verified ${target === 'virtual' && profile === 'virtual' ? 'Virtual Circuit' : 'Production'} build ready.`
                  : status?.tools
                  ? 'Shared Arduino CLI & ESP32 core ready.'
                  : target === 'virtual' && !custom && status?.prebuilt?.[profile]
                  ? 'Precompiled bundled firmware ready (zero compiler download needed). Compiler downloads only for custom C++ edits.'
                  : 'Custom compile downloads Arduino CLI + ESP32 2.0.17 once into your shared Jekel BMS folder.'}
              </p>
            </div>
          </div>

          {tool ? (
            <button
              className="primary full"
              disabled={busy || !source.trim()}
              onClick={() => run(target === 'virtual' ? 'qemu:compile' : 'compile')}
            >
              <Play />
              {busy
                ? 'Working…'
                : status?.tools
                ? target === 'virtual'
                  ? `Compile for Virtual ESP32 (${profile === 'virtual' ? 'circuit' : 'bare'})`
                  : 'Compile for USB ESP32'
                : target === 'virtual' && !custom && status?.prebuilt?.[profile]
                ? 'Verify precompiled bundled build (instant)'
                : 'Prepare shared compiler & compile'}
            </button>
          ) : (
            <p className="subtle">Compile and flash tools run inside the Windows Jekel BMS desktop app.</p>
          )}

          {tool && (
            <>
              <div className="studio-step">
                <b>{target === 'virtual' ? (qemuDevice?.flashed ? '✓' : '3') : status?.uploaded ? '✓' : '3'}</b>
                <div>
                  <strong>{target === 'virtual' ? 'Flash & boot Virtual ESP32' : 'Flash physical USB ESP32'}</strong>
                  <p>
                    {target === 'virtual'
                      ? 'Flashes 4 bootloader/app binaries via esptool 5.7.0, verifies byte-for-byte, and boots QEMU.'
                      : 'Requires confirmation, classic ESP32 chip_id check, and BENCH_OUTPUTS 0.'}
                  </p>
                </div>
              </div>

              {target === 'virtual' ? (
                <>
                  <button
                    className="primary full"
                    disabled={!flashVirtualReady}
                    onClick={() => run('qemu:flash', { autoStart: true })}
                  >
                    <Upload />
                    Flash, verify & start Virtual ESP32
                  </button>
                  <details>
                    <summary>Virtual flash recovery options</summary>
                    <div className="lab-actions compact">
                      <button
                        disabled={busy}
                        onClick={() => run('qemu:restore-bundled', { profile })}
                      >
                        <RotateCcw />
                        Restore bundled firmware
                      </button>
                      <button disabled={busy} onClick={() => run('qemu:reset-flash')}>
                        Reset virtual flash
                      </button>
                    </div>
                  </details>
                </>
              ) : (
                <>
                  <button disabled={!uploadUsbReady} onClick={() => run('upload')}>
                    <Upload />
                    Upload{selected ? ' to ' + selected.port : ''}
                  </button>
                  {status?.uploaded && (
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={async () => {
                        if (s.source === 'hardware' || (await act('source', 'hardware'))) go(0)
                      }}
                    >
                      Open Hardware on Bench
                      <ArrowRight />
                    </button>
                  )}
                </>
              )}
            </>
          )}
          {busy && <FlashTerminal status={status} busy={busy} compact showTerminal={false} />}
          <p>{compileHint}</p>
        </section>

        {/* Card 6 - Tools and troubleshooting */}
        {tool && (
          <section className={panel + ' build-log'}>
            <div className="panelhead">
              <h2 className="cat-title">
                <Wrench />
                Tools & status
              </h2>
            </div>
            <FlashTerminal status={status} busy={Boolean(status?.busy || waiting)} error={status?.error} />
            {status?.error && (
              <div className="notice amber" role="alert">
                <AlertTriangle />
                <div>
                  <strong>Action needed:</strong> {explainError(status.error)}
                  <pre className="lab-log">{status.error}</pre>
                  {lastAction && !busy && (
                    <button onClick={() => run(lastAction.action, lastAction.options)}>
                      <RefreshCw />
                      Retry
                    </button>
                  )}
                </div>
              </div>
            )}
            <details>
              <summary>Toolchain & repair</summary>
              <p>
                Arduino CLI 1.5.1 · ESP32 2.0.17 · Espressif QEMU 9.2.2 · esptool 5.7.0 · OneWire · DallasTemperature · Adafruit BusIO, GFX & SSD1306.
              </p>
              <div className="lab-actions compact">
                <button disabled={busy} onClick={() => run('repair')}>
                  Repair compiler
                </button>
                <button disabled={busy} onClick={() => run('qemu:install')}>
                  Install / verify QEMU
                </button>
                <button disabled={busy} onClick={() => run('qemu:import-local')}>
                  Import local QEMU…
                </button>
              </div>
            </details>
          </section>
        )}

        {notice && (
          <div className="notice" role="status">
            <CheckCircle />
            {notice}
          </div>
        )}
        <button onClick={() => go(7)}>
          Open beginner setup guide
          <ArrowRight />
        </button>
      </div>
    </div>
  )
}
