import React, { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { ChevronDown, Plus, Terminal, X } from './Icons'

declare global {
  interface Window {
    bmsTerminal?: {
      list?: () => Promise<Array<{ id: string; shell: string; title: string }>>
      create: (shell?: 'powershell' | 'cmd', cols?: number, rows?: number) => Promise<{ id: string; shell: string; title: string }>
      write: (id: string, data: string) => void
      resize: (id: string, cols: number, rows: number) => void
      kill: (id: string) => Promise<boolean>
      killAll?: () => Promise<number>
      onData: (cb: (payload: { id: string; data: string }) => void) => () => void
      onExit: (cb: (payload: { id: string; exitCode: number }) => void) => () => void
    }
  }
}

type ShellTab = { id: string; shell: 'powershell' | 'cmd'; title: string; exited?: number }

const MAX_BUFFER_CHARS = 65536
let sharedTabs: ShellTab[] = []
let sharedActiveId = ''
let bridgeSubscribed = false
let autoSpawnAttempted = false
let pendingInit: Promise<void> | null = null
const sharedBuffers = new Map<string, string>()
const liveSubscribers = new Map<string, { onData: (data: string) => void; onExit: (exitCode: number) => void }>()
const storeListeners = new Set<() => void>()

function emitStore() {
  for (const listener of storeListeners) listener()
}

function appendBuffer(id: string, chunk: string) {
  const next = (sharedBuffers.get(id) || '') + chunk
  sharedBuffers.set(id, next.length > MAX_BUFFER_CHARS ? next.slice(-MAX_BUFFER_CHARS) : next)
}

function ensureBridgeSubscriptions(api: NonNullable<Window['bmsTerminal']>) {
  if (bridgeSubscribed) return
  bridgeSubscribed = true
  api.onData(payload => {
    if (!payload?.id || typeof payload.data !== 'string') return
    appendBuffer(payload.id, payload.data)
    liveSubscribers.get(payload.id)?.onData(payload.data)
  })
  api.onExit(payload => {
    if (!payload?.id) return
    const msg = `\r\n[Process exited with code ${payload.exitCode}]`
    appendBuffer(payload.id, msg)
    sharedTabs = sharedTabs.map(t => (t.id === payload.id ? { ...t, exited: payload.exitCode } : t))
    liveSubscribers.get(payload.id)?.onExit(payload.exitCode)
    emitStore()
  })
}

function xtermTheme(isDark: boolean) {
  return isDark
    ? {
        background: '#141416',
        foreground: '#e4e4e7',
        cursor: '#34d399',
        selectionBackground: 'rgba(52, 211, 153, 0.25)',
        scrollbarSliderBackground: 'rgba(255, 255, 255, 0.26)',
        scrollbarSliderHoverBackground: 'rgba(255, 255, 255, 0.46)',
        scrollbarSliderActiveBackground: 'rgba(255, 255, 255, 0.46)',
        black: '#18181b',
        red: '#f87171',
        green: '#34d399',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#e4e4e7'
      }
    : {
        background: '#ffffff',
        foreground: '#1d1d1f',
        cursor: '#067052',
        selectionBackground: 'rgba(6, 112, 82, 0.2)',
        scrollbarSliderBackground: 'rgba(15, 23, 42, 0.26)',
        scrollbarSliderHoverBackground: 'rgba(15, 23, 42, 0.48)',
        scrollbarSliderActiveBackground: 'rgba(15, 23, 42, 0.48)',
        black: '#1d1d1f',
        red: '#b52e25',
        green: '#0c7d5a',
        yellow: '#b45309',
        blue: '#1d4ed8',
        magenta: '#7e22ce',
        cyan: '#0e7490',
        white: '#e5e7eb'
      }
}

function ShellInstance({
  tab,
  active
}: {
  tab: ShellTab
  active: boolean
}) {
  const container = useRef<HTMLDivElement>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)

  useEffect(() => {
    const api = window.bmsTerminal
    const el = container.current
    if (!api || !el) return

    const isDark = () => document.documentElement.getAttribute('data-theme') === 'dark'
    const term = new XTerm({
      fontFamily: 'Consolas, "Cascadia Mono", ui-monospace, monospace',
      fontSize: 12.5,
      lineHeight: 1.35,
      cursorBlink: true,
      theme: xtermTheme(isDark()),
      scrollback: 2000
    })
    const fit = new FitAddon()
    term.loadAddon(fit)
    term.open(el)
    termRef.current = term
    fitRef.current = fit

    ensureBridgeSubscriptions(api)

    const initial = sharedBuffers.get(tab.id)
    if (initial) term.write(initial)

    let fitTimer = 0
    const syncScrollFade = () => {
      const buf = term.buffer.active
      const nextTop = buf.viewportY > 0 ? 'true' : 'false'
      const nextBottom = buf.viewportY < buf.baseY ? 'true' : 'false'
      if (el.dataset.fadeTop !== nextTop) el.dataset.fadeTop = nextTop
      if (el.dataset.fadeBottom !== nextBottom) el.dataset.fadeBottom = nextBottom
    }
    const doFit = () => {
      try {
        fit.fit()
        if (term.cols >= 20 && term.rows >= 4) {
          api.resize(tab.id, term.cols, term.rows)
        }
        syncScrollFade()
      } catch {}
    }
    const scheduleFit = () => {
      if (fitTimer) window.clearTimeout(fitTimer)
      fitTimer = window.setTimeout(doFit, 75)
    }
    requestAnimationFrame(doFit)

    const dScroll = term.onScroll(syncScrollFade)
    const dParsed = term.onWriteParsed(syncScrollFade)
    const dRender = term.onRender(syncScrollFade)
    const onInput = term.onData(data => api.write(tab.id, data))
    liveSubscribers.set(tab.id, {
      onData: data => term.write(data),
      onExit: exitCode => term.writeln(`\r\n[Process exited with code ${exitCode}]`)
    })

    const ro = new ResizeObserver(scheduleFit)
    ro.observe(el)

    const mo = new MutationObserver(() => {
      term.options.theme = xtermTheme(isDark())
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    return () => {
      if (fitTimer) window.clearTimeout(fitTimer)
      mo.disconnect()
      ro.disconnect()
      dScroll.dispose()
      dParsed.dispose()
      dRender.dispose()
      liveSubscribers.delete(tab.id)
      onInput.dispose()
      term.dispose()
      termRef.current = null
      fitRef.current = null
    }
  }, [tab.id])

  useEffect(() => {
    if (active) {
      requestAnimationFrame(() => {
        try {
          fitRef.current?.fit()
          termRef.current?.focus()
        } catch {}
      })
    }
  }, [active])

  return (
    <div
      ref={container}
      className="xterm-mount"
      style={{ display: active ? 'flex' : 'none', flexDirection: 'column', justifyContent: 'center', width: '100%', height: '100%' }}
    />
  )
}

export function XtermView() {
  const api = window.bmsTerminal
  const [tabs, setTabs] = useState<ShellTab[]>(() => sharedTabs)
  const [activeId, setActiveId] = useState<string>(() => sharedActiveId)
  const [err, setErr] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null)
  const menuAnchorRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sync = () => {
      setTabs([...sharedTabs])
      setActiveId(sharedActiveId)
    }
    storeListeners.add(sync)
    sync()
    return () => {
      storeListeners.delete(sync)
    }
  }, [])

  useEffect(() => {
    if (!menuOpen) return
    const updatePos = () => {
      const rect = menuAnchorRef.current?.getBoundingClientRect()
      if (!rect) return
      const width = 168
      const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width))
      const spaceBelow = window.innerHeight - rect.bottom
      const top = spaceBelow >= 130 ? rect.bottom + 6 : Math.max(8, rect.top - 118)
      setMenuPos({ top, left })
    }
    updatePos()
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null
      if (menuRef.current?.contains(target) || menuAnchorRef.current?.contains(target)) return
      setMenuOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('resize', updatePos)
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('resize', updatePos)
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menuOpen])

  function selectTab(id: string) {
    sharedActiveId = id
    emitStore()
  }

  async function sweepBackendTerminals() {
    if (!api) return
    if (typeof api.killAll === 'function') {
      await api.killAll().catch(() => 0)
      return
    }
    const ids = new Set(sharedTabs.map(t => t.id))
    for (let n = 1; n <= 200; n++) ids.add(`term-${n}`)
    const list = Array.from(ids)
    for (let i = 0; i < list.length; i += 40) {
      await Promise.all(list.slice(i, i + 40).map(id => api.kill(id).catch(() => false)))
    }
  }

  async function spawnShell(shell: 'powershell' | 'cmd', allowOrphanRecovery = false): Promise<boolean> {
    if (!api) return false
    setErr('')
    ensureBridgeSubscriptions(api)
    try {
      const created = await api.create(shell, 96, 20)
      const nextTab: ShellTab = {
        id: created.id,
        shell: created.shell === 'cmd' ? 'cmd' : 'powershell',
        title: created.title
      }
      if (!sharedTabs.some(t => t.id === nextTab.id)) {
        sharedTabs = [...sharedTabs, nextTab]
      }
      sharedActiveId = nextTab.id
      emitStore()
      return true
    } catch (e: any) {
      const msg = String(e?.message || 'Could not start shell session.')
      if (/maximum/i.test(msg)) {
        if (typeof api.list === 'function') {
          try {
            const live = await api.list()
            if (live.length > 0) {
              const byId = new Map(sharedTabs.map(t => [t.id, t]))
              sharedTabs = live.map(item => byId.get(item.id) || {
                id: item.id,
                shell: item.shell === 'cmd' ? 'cmd' : 'powershell',
                title: item.title
              })
              if (!sharedTabs.some(t => t.id === sharedActiveId)) {
                sharedActiveId = sharedTabs[0]?.id || ''
              }
              emitStore()
              setErr(msg)
              return false
            }
          } catch {}
        }
        if (allowOrphanRecovery && sharedTabs.length === 0) {
          await sweepBackendTerminals()
          return spawnShell(shell, false)
        }
      }
      setErr(msg)
      return false
    }
  }

  async function closeTab(id: string) {
    sharedTabs = sharedTabs.filter(t => t.id !== id)
    sharedBuffers.delete(id)
    if (sharedActiveId === id) {
      sharedActiveId = sharedTabs[sharedTabs.length - 1]?.id || ''
    }
    setErr('')
    emitStore()
    await api?.kill(id).catch(() => {})
  }

  async function resetAllTerminals() {
    if (!api) return
    setErr('')
    await sweepBackendTerminals()
    sharedTabs = []
    sharedActiveId = ''
    sharedBuffers.clear()
    emitStore()
    await spawnShell('powershell', false)
  }

  useEffect(() => {
    if (!api) return
    ensureBridgeSubscriptions(api)
    if (!pendingInit) {
      pendingInit = (async () => {
        if (typeof api.list === 'function') {
          try {
            const live = await api.list()
            if (live.length > 0) {
              const byId = new Map(sharedTabs.map(t => [t.id, t]))
              sharedTabs = live.map(item => byId.get(item.id) || {
                id: item.id,
                shell: item.shell === 'cmd' ? 'cmd' : 'powershell',
                title: item.title
              })
              if (!sharedTabs.some(t => t.id === sharedActiveId)) {
                sharedActiveId = sharedTabs[0]?.id || ''
              }
              autoSpawnAttempted = true
              emitStore()
              return
            }
          } catch {}
        }
        if (sharedTabs.length === 0 && !autoSpawnAttempted) {
          autoSpawnAttempted = true
          await spawnShell('powershell', true)
        }
      })().finally(() => {
        pendingInit = null
      })
    }
  }, [])

  if (!api) {
    return (
      <p className="subtle">
        Integrated PowerShell & Command Prompt sessions run inside the Jeison BMS desktop window.
      </p>
    )
  }

  return (
    <div className="xterm-shell-root">
      <div className="xterm-toolbar" role="tablist" aria-label="Terminal tabs">
        <div className="xterm-tab-strip">
          {tabs.map((t, idx) => (
            <div
              key={t.id}
              role="presentation"
              className={'xterm-shell-tab' + (t.id === activeId ? ' active' : '')}
              onAuxClick={e => {
                if (e.button === 1) {
                  e.preventDefault()
                  void closeTab(t.id)
                }
              }}
            >
              <button
                type="button"
                role="tab"
                aria-selected={t.id === activeId}
                className="xterm-shell-select"
                title={`${t.title} #${idx + 1}`}
                onClick={() => selectTab(t.id)}
              >
                <Terminal size={13} />
                <span>{t.shell === 'cmd' ? `CMD ${idx + 1}` : `PowerShell ${idx + 1}`}</span>
              </button>
              <button
                type="button"
                className="xterm-shell-close"
                title={`Close ${t.shell === 'cmd' ? 'CMD' : 'PowerShell'} ${idx + 1}`}
                aria-label={`Close ${t.title} ${idx + 1}`}
                onClick={() => void closeTab(t.id)}
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
        <div ref={menuAnchorRef} className="xterm-new-split">
          <button
            type="button"
            className="xterm-new-btn"
            onClick={() => {
              setMenuOpen(false)
              void spawnShell('powershell')
            }}
            title="New PowerShell tab"
            aria-label="New PowerShell tab"
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className="xterm-new-menu-btn"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            title="Choose terminal profile"
            aria-label="Choose terminal profile"
            onClick={() => setMenuOpen(o => !o)}
          >
            <ChevronDown size={13} />
          </button>
        </div>
      </div>
      {menuOpen && menuPos && createPortal(
        <div
          ref={menuRef}
          className="bms picker-menu xterm-profile-menu"
          data-open="true"
          role="menu"
          style={{ position: 'fixed', top: menuPos.top, left: menuPos.left, width: 176 }}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              void spawnShell('powershell')
            }}
          >
            <span className="picker-row-label"><Terminal size={14} />PowerShell</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false)
              void spawnShell('cmd')
            }}
          >
            <span className="picker-row-label"><Terminal size={14} />Command Prompt</span>
          </button>
          {tabs.length > 1 && (
            <button
              type="button"
              role="menuitem"
              className="danger-opt"
              onClick={() => {
                setMenuOpen(false)
                void resetAllTerminals()
              }}
            >
              <span className="picker-row-label"><X size={14} />Reset tabs</span>
            </button>
          )}
        </div>,
        document.body
      )}
      {err && (
        <div className="notice amber xterm-err-banner" role="alert">
          <span>{err}</span>
          {/maximum/i.test(err) && (
            <button type="button" onClick={() => void resetAllTerminals()}>
              Close all &amp; retry
            </button>
          )}
        </div>
      )}
      <div className="xterm-stage">
        {tabs.length === 0 ? (
          <div className="xterm-empty">
            <button type="button" className="primary" onClick={() => void spawnShell('powershell', true)}>
              Open PowerShell
            </button>
            <button type="button" onClick={() => void spawnShell('cmd', true)}>
              Open CMD
            </button>
          </div>
        ) : (
          tabs.map(t => <ShellInstance key={t.id} tab={t} active={t.id === activeId} />)
        )}
      </div>
    </div>
  )
}
