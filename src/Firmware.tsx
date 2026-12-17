import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Code2,
  Cpu,
  Download,
  FileCode2,
  Play,
  Square,
  RefreshCw,
  RotateCcw,
  Terminal,
  Upload,
  Usb,
  Wrench
} from './Icons'
import { Group, Panel, Separator, usePanelRef } from './IdeSplit'
import { EDITOR_LANGUAGES, MonacoEditor, languageFromFilename, type CompilerMarker } from './MonacoEditor'
import { XtermView } from './XtermView'
import { Picker } from './Picker'
import { M3Progress } from './M3Progress'
import { bindChoiceMotion } from './studio/choice-motion.js'
import { panel, saveFile, verified } from './Workshop'
import { wires as labWires } from './virtual.js'
// @ts-ignore Vite loads the actual Arduino source as plain text.
import sketchText from '../firmware/BMS_Monitor/BMS_Monitor.ino?raw'

const stock: string = sketchText.replaceAll('\r\n', '\n')
const localKey = 'bms-sketch-1'
const stockKey = 'bms-base-1'
const profileKey = 'bms-qemu-profile'

export type BoardProbeInfo = {
  ok?: boolean
  port?: string
  chip?: string
  flashMb?: number | null
  checkedAt?: string
} | null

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
  probe?: BoardProbeInfo
  toolchain?: any
  diagnostics?: CompilerMarker[]
  coreResults?: any[]
  libResults?: any[]
  error: string
  log: string
  uploaded: string
  target?: 'virtual' | 'usb'
  qemu?: {
    runtime: QemuRuntimeInfo
    device: QemuDeviceInfo
  }
}
type Port = { port: string; kind: string; label: string; usb: boolean; usbInterface?: string }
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
  showTerminal = true,
  defaultOpen = false
}: {
  status?: BoardStatus | null
  busy: boolean
  error?: string
  compact?: boolean
  showTerminal?: boolean
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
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
      {busy && <M3Progress value={pct} aria-label={pct !== null ? `${headline} (${pct}%)` : headline} />}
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
  if (/virtual.*corrupt|virtual.*flash size|flash image.*corrupt/i.test(raw)) return 'The virtual flash image needs repair. Use Reset virtual flash or Restore bundled firmware.'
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

type DockTab = 'shell' | 'terminal' | 'serial' | 'toolchain'

export function Firmware({
  s,
  go,
  act,
  target,
  onBusy,
  switchingTarget,
  serialPlotter
}: {
  s: {
    port: string
    source: string
    qemuProfile?: string
    baud?: number
    link: boolean
    current: any
    stale: boolean
    total: number
    bad: number
    serialLog?: string[]
    serialEntries?: { ts: string; text: string }[]
    history?: any[]
    initial?: number | null
    load?: number | null
    embeddedAi?: any
    diagnostics?: any
  }
  go: (i: number) => void
  act: (cmd: string, value?: any) => Promise<boolean>
  target: 'virtual' | 'usb'
  onBusy: (busy: boolean) => void
  switchingTarget: boolean
  serialPlotter?: (rows: any[], offline: boolean) => React.ReactNode
}) {
  const tool = window.bmsBoard
  const hasShell = Boolean(window.bmsTerminal)
  const dockRef = usePanelRef()
  const [status, set] = useState<BoardStatus>()
  const [ports, devices] = useState<Port[]>([])
  const [port, pick] = useState('')
  const [profile, setProfile] = useState<'virtual' | 'production'>(() =>
    localStorage.getItem(profileKey) === 'production' ? 'production' : 'virtual'
  )
  const [source, edit] = useState(readDraft)
  const [fileName, setFileName] = useState('BMS_Monitor.ino')
  const [langMode, setLangMode] = useState('cpp')
  const [notice, note] = useState('')
  const [waiting, wait] = useState(false)
  const [backup, save] = useState<string | null>(null)
  const [raw, stream] = useState<any[]>([])
  const [serialView, setSerialView] = useState<'all' | 'json' | 'plot'>('all')
  const [showTimestamps, setShowTimestamps] = useState(true)
  const [baud, setBaud] = useState<number>(() => Number(localStorage.getItem('bms-serial-baud') || 115200) || 115200)
  const [toolchainTab, setToolchainTab] = useState<'health' | 'boards' | 'libs'>('health')
  const [coreQuery, setCoreQuery] = useState('esp32')
  const [libQuery, setLibQuery] = useState('')
  const [jumpTo, setJumpTo] = useState<{ line: number; col: number; seq: number } | null>(null)
  const [dockTab, setDockTab] = useState<DockTab>(hasShell ? 'shell' : 'terminal')
  const [dockCollapsed, setDockCollapsed] = useState(false)
  const [dockAnimating, setDockAnimating] = useState(false)
  const dockAnimTimerRef = useRef<number | null>(null)
  const [lastAction, setLastAction] = useState<{ action: string; options?: Record<string, any> } | null>(null)

  useEffect(() => {
    return () => {
      if (dockAnimTimerRef.current !== null) window.clearTimeout(dockAnimTimerRef.current)
    }
  }, [])

  const fileInput = useRef<HTMLInputElement>(null)
  const [position, locate] = useState({ line: 1, col: 1 })

  const boardBusy = !!status?.busy || waiting
  const busy = boardBusy || switchingTarget
  useEffect(() => {
    onBusy(boardBusy)
    return () => onBusy(false)
  }, [boardBusy, onBusy])
  const selected = ports.find(x => x.port === port)
  const ok = verified()
  const custom = source !== stock
  const activeBoardLabel = 'ESP32 DevKit V1 (30-pin)'
  const probe = status?.probe?.port === port && selected ? status?.probe : null
  const compiledUsb = !!status?.tools && status?.compiled === source
  const compiledQemuProd = !!status?.compiled && status.compiled === source && (!!status?.tools || (!custom && !!status?.prebuilt?.production))
  const compiledVirt = !!status?.compiledVirtual && status.compiledVirtual === source && (!!status?.tools || (!custom && !!status?.prebuilt?.virtual))
  const compiled = target === 'usb' ? compiledUsb : profile === 'virtual' ? compiledVirt : compiledQemuProd

  const qemuRuntime = status?.qemu?.runtime
  const qemuDevice = status?.qemu?.device
  const qemuRunning = Boolean(qemuDevice?.running || (s.source === 'qemu' && s.port))
  const usbConnected = Boolean(s.source === 'hardware' && s.port)

  const linesCount = useMemo(() => source.split('\n').length, [source])

  useEffect(() => {
    if (busy || status?.error) {
      setDockTab('terminal')
      if (dockRef.current?.isCollapsed?.()) {
        dockRef.current.expand()
      }
    }
  }, [busy, status?.error, dockRef])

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
      if (live && q) {
        set(q)

      }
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
          setFileName(picked.name)
          setLangMode(languageFromFilename(picked.name))
          note(`Opened ${picked.name}`)
        }
      } catch (err: any) {
        note(String(err?.message || 'Could not import file.'))
      }
      return
    }
    fileInput.current?.click()
  }

  async function exportSketch() {
    if (tool?.exportIno) {
      try {
        await tool.exportIno(source, fileName)
        return
      } catch {}
    }
    saveFile(fileName, source)
  }

  function stopDockAnimation() {
    if (dockAnimTimerRef.current !== null) {
      window.clearTimeout(dockAnimTimerRef.current)
      dockAnimTimerRef.current = null
    }
    setDockAnimating(false)
  }

  function triggerDockTransition(action: () => void) {
    stopDockAnimation()
    setDockAnimating(true)
    window.requestAnimationFrame(() => {
      action()
      dockAnimTimerRef.current = window.setTimeout(() => {
        dockAnimTimerRef.current = null
        setDockAnimating(false)
      }, 240)
    })
  }

  function toggleDockCollapse() {
    const p = dockRef.current
    if (!p) return
    const isShut = p.isCollapsed() || p.getSize().asPercentage <= 10
    setDockCollapsed(!isShut)
    triggerDockTransition(() => {
      if (isShut) p.expand()
      else p.collapse()
    })
  }

  function selectDockTab(next: DockTab) {
    setDockTab(next)
    const p = dockRef.current
    if (p && (p.isCollapsed() || p.getSize().asPercentage <= 10)) {
      setDockCollapsed(false)
      triggerDockTransition(() => p.expand())
    }
  }

  const compileHint = !tool
    ? 'Install Jeison BMS for Windows to compile, emulate, and flash ESP32 firmware.'
    : busy
    ? 'Keep Jeison BMS open while this task runs.'
    : !compiled
    ? target === 'usb'
      ? `Compile BMS_Monitor for ${activeBoardLabel} before uploading.`
      : 'Compile before flashing.'
    : target === 'virtual'
    ? 'Ready to flash.'
    : usbConnected
    ? 'Disconnect the USB serial monitor before uploading.'
    : !ok
    ? 'Run all six virtual checks in Build before uploading to physical hardware.'
    : !selected
    ? ports.length
      ? 'Select the USB ESP32 COM port.'
      : `Connect your bare ${activeBoardLabel} with a USB data cable.`
    : `Ready to verify chip ID and upload to ${selected.port} (${activeBoardLabel}).`

  const uploadUsbReady = compiledUsb && !!selected && !busy && !usbConnected && ok
  const flashVirtualReady = compiled && !busy && !!qemuRuntime?.available

  const editorPane = (
    <section className={panel + ' editor studio-editor-pane'}>
      <div className="studio-editor-bar">
        <div className="row">
          <h2 className="cat-title">
            <FileCode2 />
            {fileName}
          </h2>
          <span className="status">{custom ? 'Local draft' : 'Bundled sketch'}</span>

        </div>
        <div className="studio-editor-actions">
          <Picker
            label="Editor language"
            value={langMode}
            onChange={v => {
              setLangMode(v)
              const spec = EDITOR_LANGUAGES.find(x => x.value === v)
              if (spec && fileName.includes('.')) {
                const stem = fileName.replace(/\.[^.]+$/, '')
                setFileName(stem + spec.ext)
              }
            }}
            options={EDITOR_LANGUAGES.map(l => ({ value: l.value, label: l.label }))}
          />
          <button disabled={busy} onClick={importSketch}>
            <Upload />
            Open
          </button>
          <button onClick={exportSketch}>
            <Download />
            Save
          </button>
          <button
            disabled={busy || (!custom && !backup && langMode === 'cpp')}
            onClick={() => {
              if (custom || langMode !== 'cpp') {
                save(source)
                write(stock)
                setFileName('BMS_Monitor.ino')
                setLangMode('cpp')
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

      <div className="code-editor monaco-container">
        <MonacoEditor
          value={source}
          language={langMode}
          readOnly={busy}
          markers={langMode === 'cpp' ? status?.diagnostics : []}
          jumpTo={jumpTo}
          onChange={write}
          onCursor={(line, col) => locate({ line, col })}
        />
        <small className="editor-position">Ln {position.line}, Col {position.col} · {linesCount} lines</small>
      </div>
      <input
        ref={fileInput}
        type="file"
        accept=".ino,.cpp,.c,.h,.hpp,.py,.js,.ts,.tsx,.json,.md,.ps1,.bat,.html,.css,.txt"
        hidden
        onChange={async e => {
          const f = e.target.files?.[0]
          e.target.value = ''
          if (!f) return
          if (f.size > 140000) {
            note('File must be under 140 KB.')
            return
          }
          const txt = (await f.text()).replaceAll('\r\n', '\n')
          save(source)
          write(txt)
          setFileName(f.name)
          setLangMode(languageFromFilename(f.name))
          note(`Opened ${f.name}`)
        }}
      />

      {custom && langMode === 'cpp' && (
        <div className="notice amber">
          <AlertTriangle />
          Edited sketch: previous builds are invalidated until you recompile. Physical USB uploads require BENCH_OUTPUTS 0.
        </div>
      )}
    </section>
  )

  const bottomDockPane = (
    <section
      className={panel + ' build-log studio-bottom-dock'}
      data-collapsed={dockCollapsed ? 'true' : 'false'}
      aria-label="Terminal and Serial Monitor"
    >
      <div className="studio-dock-header">
        <div className="studio-dock-tabs" role="tablist" aria-label="Bottom panel views">
          <button
            type="button"
            role="tab"
            className="studio-dock-tab"
            aria-selected={dockTab === 'shell'}
            onClick={() => selectDockTab('shell')}
          >
            <Terminal />
            Shell
          </button>
          <button
            type="button"
            role="tab"
            className="studio-dock-tab"
            aria-selected={dockTab === 'terminal'}
            onClick={() => selectDockTab('terminal')}
          >
            <Play />
            <span>Build<span className="tab-detail"> & Flash</span></span>
          </button>
          <button
            type="button"
            role="tab"
            className="studio-dock-tab"
            aria-selected={dockTab === 'serial'}
            onClick={() => selectDockTab('serial')}
          >
            <Code2 />
            <span>Serial<span className="tab-detail"> Monitor</span></span>
          </button>
          <button
            type="button"
            role="tab"
            className="studio-dock-tab"
            aria-selected={dockTab === 'toolchain'}
            onClick={() => selectDockTab('toolchain')}
          >
            <Wrench />
            Toolchain
          </button>
        </div>
        <div className="row">
          <span className={'status ' + (busy ? 'amber' : s.port && !s.stale ? 'green' : '')}>
            <i />
            {busy ? status?.progress?.label || 'Working…' : s.port ? (s.stale ? 'Booting' : s.port) : 'Idle'}
          </span>
            <button
              type="button"
              className="icon dock-toggle-btn"
              style={{ width: 28, height: 28 }}
              title={dockCollapsed ? 'Expand terminal panel' : 'Collapse terminal panel'}
              aria-label={dockCollapsed ? 'Expand terminal panel' : 'Collapse terminal panel'}
              aria-expanded={!dockCollapsed}
              onClick={toggleDockCollapse}
            >
              <ChevronDown className="dock-chevron" size={15} />
            </button>
        </div>
      </div>

      <div className={'studio-dock-body' + (dockTab === 'shell' ? ' is-xterm' : '')} aria-hidden={dockCollapsed}>
          {dockTab === 'shell' && <XtermView />}
          {dockTab === 'terminal' && (
            <>
              {tool ? (
                <>
                  <FlashTerminal status={status} busy={busy} error={status?.error} />
                  {!busy && !status?.error && !status?.log && (
                    <p className="subtle">
                      Build and flash progress will appear here.
                    </p>
                  )}
                  {status?.diagnostics && status.diagnostics.length > 0 && (
                    <div className="lab-actions compact" role="list" aria-label="Compiler diagnostics">
                      {status.diagnostics.slice(0, 8).map((d, idx) => (
                        <button
                          key={idx}
                          type="button"
                          title={d.message}
                          onClick={() => setJumpTo({ line: d.line, col: d.col, seq: Date.now() + idx })}
                        >
                          {d.severity === 'error' ? 'Err' : 'Warn'} L{d.line}:{d.col} · {d.message.slice(0, 48)}
                        </button>
                      ))}
                    </div>
                  )}
                  {busy && tool && (
                    <div className="lab-actions compact">
                      <button type="button" onClick={() => void tool.run('task:cancel')}>
                        Cancel active task
                      </button>
                    </div>
                  )}
                  {status?.error && (
                    <div className="notice amber" role="alert">
                      <AlertTriangle />
                      <div>
                        {explainError(status.error)}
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
                </>
              ) : (
                <p className="subtle">Terminal tools require the Windows desktop runtime.</p>
              )}
            </>
          )}

          {dockTab === 'serial' && (
            <>
              {s.port ? (
                <>
                  <div className="between">
                    <p>
                      {s.stale
                        ? 'Waiting for telemetry…'
                        : s.current?.valid
                        ? 'Receiving valid telemetry'
                        : s.current?.reason || 'Booting / sensor check'}{' '}
                      · {s.baud || baud} baud · {s.total} accepted · {s.bad} rejected
                    </p>
                    <div className="row">
                      {serialView === 'all' && (
                        <button
                          type="button"
                          onClick={() => setShowTimestamps(v => !v)}
                          aria-pressed={showTimestamps}
                        >
                          {showTimestamps ? 'Timestamps: On' : 'Timestamps: Off'}
                        </button>
                      )}
                      <Segmented label="Serial log view" kind="serial-tabs">
                        <button aria-pressed={serialView === 'all'} onClick={() => setSerialView('all')}>
                          UART0 raw
                        </button>
                        <button aria-pressed={serialView === 'json'} onClick={() => setSerialView('json')}>
                          Decoded JSON
                        </button>
                        <button aria-pressed={serialView === 'plot'} onClick={() => setSerialView('plot')}>
                          Plotter
                        </button>
                      </Segmented>
                    </div>
                  </div>
                  {serialView === 'plot' ? (
                    serialPlotter ? (
                      serialPlotter(s.history || [], s.stale)
                    ) : (
                      <p className="subtle">Plotter requires live session history.</p>
                    )
                  ) : (
                    <pre className="lab-log">
                      {serialView === 'all'
                        ? showTimestamps && s.serialEntries?.length
                          ? s.serialEntries.slice(-60).map(e => `[${e.ts}] ${e.text}`).join('\n')
                          : s.serialLog?.length
                          ? s.serialLog.slice(-60).join('\n')
                          : `Listening at ${s.baud || baud} baud…`
                        : raw
                            .slice()
                            .reverse()
                            .map(r => JSON.stringify(r))
                            .join('\n') || 'Waiting for valid JSON frames…'}
                    </pre>
                  )}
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
                <p className="subtle">
                  Start Virtual ESP32 or connect USB ESP32 to inspect real-time UART0 boot messages and 115200-baud JSON telemetry.
                </p>
              )}
            </>
          )}

          {dockTab === 'toolchain' && (
            <>
              <div className="between">
                <Segmented label="Toolchain tools" kind="toolchain-tabs">
                  <button aria-pressed={toolchainTab === 'health'} onClick={() => setToolchainTab('health')}>
                    Health &amp; Reuse
                  </button>
                  <button aria-pressed={toolchainTab === 'boards'} onClick={() => setToolchainTab('boards')}>
                    Board Manager
                  </button>
                  <button aria-pressed={toolchainTab === 'libs'} onClick={() => setToolchainTab('libs')}>
                    Library Manager
                  </button>
                </Segmented>
                {tool && (
                  <button disabled={busy} onClick={() => run('toolchain:health')}>
                    <RefreshCw />
                    Check health
                  </button>
                )}
              </div>

              {toolchainTab === 'health' && (
                <>
                  <dl>
                    <dt>Jeison CLI &amp; Core</dt>
                    <dd>
                      {status?.toolchain?.cliExists ? `arduino-cli ${status.toolchain.cliVersion || '?'}` : 'Not installed'} ·{' '}
                      {status?.toolchain?.espCore ? `esp32:esp32 ${status.toolchain.espCore.installed}` : 'ESP32 core missing'}
                    </dd>
                    <dt>Flasher &amp; Emulator</dt>
                    <dd>
                      esptool {status?.toolchain?.esptoolOk ? 'Ready' : 'Missing'} · boot_app0 {status?.toolchain?.bootApp0Ok ? 'Ready' : 'Missing'} ·{' '}
                      {qemuRuntime?.available ? 'QEMU 9.2.2 Ready' : 'QEMU Missing'}
                    </dd>
                    <dt>Required Jeison Libraries</dt>
                    <dd>
                      {status?.toolchain
                        ? status.toolchain.requiredMissing?.length
                          ? `Missing: ${status.toolchain.requiredMissing.join(', ')}`
                          : 'All 5 bundled/installed'
                        : 'Run Check health'}
                    </dd>
                    <dt>Local Arduino IDE Discovery</dt>
                    <dd>
                      {status?.toolchain?.localArduino?.arduinoIdeInstalled
                        ? `Found Arduino IDE (${status.toolchain.localArduino.installedPackages?.length || 0} core(s), ${
                            status.toolchain.localArduino.hasLibraryIndex ? 'cached library index' : 'no index'
                          })`
                        : 'Not detected (standalone mode)'}
                    </dd>
                    <dt>Build Caches</dt>
                    <dd>
                      Physical: {status?.toolchain?.artifacts?.esp32?.ready ? 'Built' : 'Empty'} · Virtual:{' '}
                      {status?.toolchain?.artifacts?.virtual?.ready ? 'Built' : 'Empty'}
                    </dd>
                  </dl>
                  {tool && (
                    <div className="lab-actions compact">
                      <button disabled={busy} onClick={() => run('toolchain:reuse')}>
                        Reuse local Arduino
                      </button>
                      <button disabled={busy} onClick={() => run('lib:prepare-jekel')}>
                        Prepare Jeison libraries
                      </button>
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
                  )}
                </>
              )}

              {toolchainTab === 'boards' && (
                <>
                  {tool ? (
                    <>
                      <div className="lab-actions compact">
                        <input
                          type="text"
                          value={coreQuery}
                          onChange={e => setCoreQuery(e.target.value)}
                          placeholder="Search board platforms (e.g. esp32)"
                          aria-label="Search board platforms"
                        />
                        <button disabled={busy} onClick={() => run('core:search', { query: coreQuery || 'esp32' })}>
                          Search platforms
                        </button>
                        <button disabled={busy} onClick={() => run('core:install', { core: 'esp32:esp32@2.0.17' })}>
                          Install pinned esp32@2.0.17
                        </button>
                      </div>
                      <pre className="lab-log">
                        {status?.toolchain?.cores?.length
                          ? 'Installed platforms:\n' +
                            status.toolchain.cores
                              .map((c: any) => `- ${c.id} (installed ${c.installed}, latest ${c.latest})`)
                              .join('\n')
                          : 'No board platforms installed in Jeison store yet.'}
                        {status?.coreResults?.length
                          ? '\n\nSearch results:\n' +
                            status.coreResults.map((c: any) => `- ${c.id} · ${c.name} (latest ${c.latest})`).join('\n')
                          : ''}
                      </pre>
                      {status?.toolchain?.cores?.some((c: any) => c.id === 'esp32:esp32') && (
                        <div className="lab-actions compact">
                          <button disabled={busy} onClick={() => run('core:upgrade', { core: 'esp32:esp32' })}>
                            Upgrade esp32:esp32
                          </button>
                          <button disabled={busy} onClick={() => run('core:remove', { core: 'esp32:esp32' })}>
                            Remove esp32:esp32
                          </button>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="subtle">Board Manager requires the Windows desktop runtime.</p>
                  )}
                </>
              )}

              {toolchainTab === 'libs' && (
                <>
                  {tool ? (
                    <>
                      <div className="lab-actions compact">
                        <input
                          type="text"
                          value={libQuery}
                          onChange={e => setLibQuery(e.target.value)}
                          placeholder="Search Arduino libraries (e.g. INA219)"
                          aria-label="Search Arduino libraries"
                        />
                        <button disabled={busy || !libQuery.trim()} onClick={() => run('lib:search', { query: libQuery.trim() })}>
                          Search
                        </button>
                        <button disabled={busy} onClick={() => run('lib:prepare-jekel')}>
                          Prepare 5 Jeison libs
                        </button>
                        <button disabled={busy} onClick={() => run('lib:import-local')}>
                          Import .zip…
                        </button>
                      </div>
                      {status?.libResults && status.libResults.length > 0 && (
                        <div className="lab-actions compact">
                          {status.libResults.slice(0, 8).map((l: any) => (
                            <button
                              key={l.name}
                              disabled={busy}
                              title={l.sentence || l.name}
                              onClick={() => run('lib:install', { lib: l.name })}
                            >
                              + {l.name} {l.version ? `(${l.version})` : ''}
                            </button>
                          ))}
                        </div>
                      )}
                      <pre className="lab-log">
                        {status?.toolchain?.libraries?.length
                          ? `Installed libraries (${status.toolchain.libraries.length}):\n` +
                            status.toolchain.libraries
                              .map((l: any) => `- ${l.name} @ ${l.version}${l.latest && l.latest !== l.version ? ` (update ${l.latest})` : ''}`)
                              .join('\n')
                          : 'No user libraries installed yet.'}
                      </pre>
                      {status?.toolchain?.libraries?.length > 0 && (
                        <div className="lab-actions compact">
                          {status?.toolchain?.libraries?.slice(0, 6).map((l: any) => (
                            <button key={l.name} disabled={busy} onClick={() => run('lib:remove', { lib: l.name })}>
                              Remove {l.name}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="subtle">Library Manager requires the Windows desktop runtime.</p>
                  )}
                </>
              )}
            </>
          )}
        </div>
    </section>
  )

  const inspectorRail = (
    <div className="ide-inspector-stack firmware-inspector">
      <section className={panel + ' device-select connection-card'}>
        <div className="panelhead">
          <h2 className="cat-title">
            {target === 'virtual' ? <Cpu /> : <Usb />}
            Board setup
          </h2>
        </div>

        {target === 'virtual' ? (
          <div className="inside">
            <Segmented label="Virtual firmware mode" kind="profile-switch">
              <button aria-pressed={profile === 'virtual'} disabled={busy} onClick={() => switchProfile('virtual')}>
                Virtual sensors
              </button>
              <button aria-pressed={profile === 'production'} disabled={busy} onClick={() => switchProfile('production')}>
                Bare chip
              </button>
            </Segmented>
            <details className="device-info">
              <summary>Board details</summary>
              <p>
              {profile === 'virtual'
                ? 'Bridges compiled ESP32 firmware with your Build/Pins sensors, OLED, and motors.'
                : 'Runs unmodified BMS_Monitor.ino on a bare ESP32 with no external sensors.'}
              </p>
                {tool&&<dl>
                  <dt>Emulator</dt>
                  <dd>{qemuRuntime?.available ? 'QEMU 9.2.2' : 'Missing'}</dd>
                  <dt>Virtual Flash</dt>
                  <dd>
                    {qemuDevice?.flashCorrupt
                      ? 'Needs repair'
                      : qemuDevice?.flashed
                      ? qemuDevice.firmwareLabel || 'Ready'
                      : 'Blank'}
                  </dd>
                  <dt>Embedded AI</dt>
                  <dd>{s.embeddedAi?.valid ? `${s.embeddedAi.ver} · ${s.embeddedAi.us} µs` : 'rf-100-v1 (5.3 KB RO)'}</dd>
                  {s.diagnostics?.fw_ver && (
                    <>
                      <dt>Firmware &amp; Integrity</dt>
                      <dd>{s.diagnostics.fw_ver} · {s.diagnostics.cal_ok ? 'INA CAL ok' : 'CAL check'} · {s.diagnostics.crc_ok ? 'CRC-8 ok' : 'Legacy frame'}</dd>
                    </>
                  )}
                  {s.diagnostics?.free_heap != null && (
                    <>
                      <dt>ESP32 Free Heap</dt>
                      <dd>{Math.round(s.diagnostics.free_heap / 1024)} KB{s.diagnostics.largest_blk != null ? ` (max blk ${Math.round(s.diagnostics.largest_blk / 1024)} KB)` : ''} · Jitter {s.diagnostics.jitter_ms ?? 0} ms</dd>
                    </>
                  )}
                  {s.diagnostics?.nvs_ok != null && (
                    <>
                      <dt>NVS Persistence</dt>
                      <dd>{s.diagnostics.nvs_ok ? `${s.diagnostics.nvs_boots ?? 0} boots · ${s.diagnostics.nvs_faults ?? 0} faults · ${((s.diagnostics.cum_ah ?? 0) as number).toFixed(4)} Ah` : 'Unavailable'}</dd>
                    </>
                  )}
                  <dt>Physical USB</dt>
                  <dd>Classic ESP32 · BENCH_OUTPUTS 0</dd>
                </dl>}
            </details>
            {tool && (
              <>
                {!qemuRuntime?.available ? (
                  <button className="primary full firmware-action" disabled={busy} onClick={() => run('qemu:install')}>
                    <Download />
                    Install QEMU Runtime
                  </button>
                ) : !qemuDevice?.flashExists || qemuDevice?.flashCorrupt ? (
                  <button className="primary full firmware-action" disabled={busy} onClick={() => run('qemu:create')}>
                    <Cpu />
                    {qemuDevice?.flashCorrupt ? 'Repair Virtual Flash' : 'Create Virtual ESP32'}
                  </button>
                ) : (
                  <div className="player-transport-row" role="group" aria-label="Virtual board controls">
                    <button
                      type="button"
                      className="icon player-circle"
                      title="Restart Virtual ESP32"
                      aria-label="Restart"
                      disabled={busy || !qemuRunning}
                      onClick={() => run('qemu:restart')}
                    >
                      <RefreshCw />
                    </button>
                    <button
                      type="button"
                      className="player-hero-btn"
                      data-tone={qemuRunning ? 'stop' : 'start'}
                      disabled={busy || (!qemuRunning && !qemuDevice?.flashed)}
                      onClick={() => run(qemuRunning ? 'qemu:stop' : 'qemu:start')}
                    >
                      {qemuRunning ? (
                        <>
                          <Square />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Play />
                          <span>Start</span>
                        </>
                      )}
                    </button>
                    <button
                      type="button"
                      className="icon player-circle"
                      title="Open Workbench"
                      aria-label="Bench"
                      onClick={() => go(0)}
                    >
                      <ArrowRight />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        ) : (
          <div className="inside">
            <strong>{activeBoardLabel}</strong>
            {tool ? (
              <>
                <Picker
                  className="port full"
                  label="Upload port"
                  value={port}
                  disabled={busy || !ports.length || usbConnected}
                  onChange={pick}
                  options={[
                    { value: '', label: ports.length ? 'Choose USB port' : 'Waiting for USB' },
                    ...ports.map(p => ({ value: p.port, label: p.port + ' · ' + p.label }))
                  ]}
                />
                <Picker
                  className="port full"
                  label="Serial baud rate"
                  value={String(baud)}
                  disabled={busy || usbConnected}
                  onChange={v => {
                    const nextBaud = Number(v) || 115200
                    setBaud(nextBaud)
                    localStorage.setItem('bms-serial-baud', String(nextBaud))
                  }}
                  options={[
                    { value: '115200', label: '115200 baud (BMS_Monitor default)' },
                    { value: '9600', label: '9600 baud' },
                    { value: '460800', label: '460800 baud' },
                    { value: '921600', label: '921600 baud' }
                  ]}
                />
                <p className="subtle">
                  Bare-board first test: connect only {activeBoardLabel} over a USB data cable with cells, sensors, and motors disconnected.
                </p>
                <div className="lab-actions compact">
                  <button disabled={busy || !port || usbConnected} onClick={() => run('probe')}>
                    <Cpu />
                    Detect chip and flash capacity
                  </button>
                </div>
                <details className="device-info" open={Boolean(probe?.ok || s.diagnostics?.board)}>
                  <summary>Board details</summary>
                  <dl>
                    <dt>Target profile</dt>
                    <dd>DOIT ESP32 DEVKIT V1 · 4 MB build layout</dd>
                    <dt>Detected chip</dt>
                    <dd>{probe?.chip || '—'}</dd>
                    <dt>Detected flash capacity</dt>
                    <dd>{probe?.flashMb != null ? probe.flashMb + ' MB' : '—'}</dd>
                    {s.diagnostics?.board && (
                      <>
                        <dt>Live firmware</dt>
                        <dd>
                          {s.diagnostics.board.toUpperCase()}
                          {s.diagnostics.flash_mb ? ' · ' + s.diagnostics.flash_mb + ' MB physical flash' : ''}
                          {s.diagnostics.bare_board ? ' · Bare-board mode' : ''}
                        </dd>
                      </>
                    )}
                    {s.diagnostics?.fw_ver && (
                      <>
                        <dt>Integrity</dt>
                        <dd>{s.diagnostics.fw_ver} · {s.diagnostics.cal_ok ? 'INA CAL ok' : 'INA absent/uncal'} · {s.diagnostics.nvs_ok ? 'NVS ok' : 'NVS off'}</dd>
                      </>
                    )}
                  </dl>
                </details>
                <div className="player-transport-row" role="group" aria-label="USB board controls">
                  <button
                    type="button"
                    className="icon player-circle"
                    title="Scan USB ports"
                    aria-label="Scan"
                    disabled={busy}
                    onClick={scan}
                  >
                    <RefreshCw />
                  </button>
                  <button
                    type="button"
                    className="player-hero-btn"
                    data-tone={usbConnected ? 'stop' : 'start'}
                    disabled={busy || (!usbConnected && !port)}
                    onClick={() => (usbConnected ? act('disconnect', s.port) : act('connect', { port, baud }))}
                  >
                    <Usb />
                    <span>{usbConnected ? 'Disconnect' : 'Connect'}</span>
                  </button>
                  <button
                    type="button"
                    className="icon player-circle"
                    title="Open Workbench"
                    aria-label="Bench"
                    onClick={() => go(0)}
                  >
                    <ArrowRight />
                  </button>
                </div>
              </>
            ) : (
              <p className="subtle">Physical USB detection runs inside the Windows desktop app.</p>
            )}
          </div>
        )}
      </section>

      <section className={panel + ' setup'}>
        <div className="panelhead">
          <h2 className="cat-title">
            <Play />
            Build & flash
          </h2>
          <span className={'status ' + (compiled ? 'green' : '')}>{compiled ? 'Ready' : 'Not built'}</span>
        </div>

        {(!tool || busy || (target === 'usb' && compiled)) && <p>{compileHint}</p>}

        {tool ? (
          <div className="inside">
            <button
              className="primary full firmware-action"
              disabled={busy || !source.trim()}
              onClick={() => run(target === 'virtual' ? 'qemu:compile' : 'compile')}
            >
              <Play />
              {busy
                ? 'Working…'
                : status?.tools
                ? 'Compile Firmware'
                : target === 'virtual' && !custom && status?.prebuilt?.[profile]
                ? 'Verify bundled build'
                : 'Prepare and compile'}
            </button>

            {target === 'virtual' ? (
              <button
                className="full firmware-action"
                disabled={!flashVirtualReady}
                onClick={() => run('qemu:flash', { autoStart: true })}
              >
                <Upload />
                Flash & start
              </button>
            ) : (
              <>
                <button className="full firmware-action" disabled={!uploadUsbReady} onClick={() => run('upload')}>
                  <Upload />
                  Upload{selected ? ' to ' + selected.port : ''}
                </button>
                {!ok&&!compiled&&<p>Run all six checks in Virtual Build before uploading.</p>}
              </>
            )}

            <details>
              <summary>Advanced tools</summary>
              <div className="lab-actions compact">
                {target === 'virtual' && (
                  <>
                    <button disabled={busy} onClick={() => run('qemu:restore-bundled', { profile })}>
                      <RotateCcw />
                      Restore bundled firmware
                    </button>
                    <button disabled={busy} onClick={() => run('qemu:reset-flash')}>
                      Reset virtual flash
                    </button>
                  </>
                )}
                <button disabled={busy} onClick={() => run('repair')}>
                  Repair compiler
                </button>
                <button disabled={busy} onClick={() => run('qemu:import-local')}>
                  Import local QEMU…
                </button>
              </div>
            </details>
          </div>
        ) : null}
      </section>

      {notice && (
        <div className="notice" role="status">
          <CheckCircle />
          {notice}
        </div>
      )}

    </div>
  )

  return (
    <div className="ide-split-root studio-ide-root">
      <Group orientation="horizontal" className="ide-group">
        <Panel defaultSize="62%" minSize="40%" className="ide-pane">
          <Group orientation="vertical" className={'ide-group' + (dockAnimating ? ' dock-animating' : '')}>
            <Panel defaultSize="66%" minSize="30%" className="ide-pane">
              {editorPane}
            </Panel>
            <Separator onPointerDown={stopDockAnimation} />
            <Panel
              panelRef={dockRef}
              defaultSize="34%"
              minSize="18%"
              collapsible
              collapsedSize="7%"
              onResize={size => {
                setDockCollapsed(Boolean(dockRef.current?.isCollapsed()) || size.asPercentage <= 10)
              }}
              className="ide-pane dock-panel"
            >
              {bottomDockPane}
            </Panel>
          </Group>
        </Panel>
        <Separator />
        <Panel defaultSize="38%" minSize={300} maxSize="54%" className="ide-pane">
          {inspectorRail}
        </Panel>
      </Group>
    </div>
  )
}
