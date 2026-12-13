import React, { useEffect, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import '@xterm/xterm/css/xterm.css'
import { Plus, Trash2, X, Terminal } from 'lucide-react'

declare global {
  interface Window {
    bmsTerminal?: {
      create: (shell?: 'powershell' | 'cmd', cols?: number, rows?: number) => Promise<{ id: string; shell: string; title: string }>
      write: (id: string, data: string) => void
      resize: (id: string, cols: number, rows: number) => void
      kill: (id: string) => Promise<boolean>
      onData: (cb: (payload: { id: string; data: string }) => void) => () => void
      onExit: (cb: (payload: { id: string; exitCode: number }) => void) => () => void
    }
  }
}

type ShellTab = { id: string; shell: 'powershell' | 'cmd'; title: string; exited?: number }

function xtermTheme(isDark: boolean) {
  return isDark
    ? {
        background: '#141416',
        foreground: '#e4e4e7',
        cursor: '#34d399',
        selectionBackground: 'rgba(52, 211, 153, 0.25)',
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
        background: '#f8f8fa',
        foreground: '#1d1d1f',
        cursor: '#067052',
        selectionBackground: 'rgba(6, 112, 82, 0.2)',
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

    const doFit = () => {
      try {
        fit.fit()
        if (term.cols >= 20 && term.rows >= 4) {
          api.resize(tab.id, term.cols, term.rows)
        }
      } catch {}
    }
    requestAnimationFrame(doFit)

    const onInput = term.onData(data => api.write(tab.id, data))
    const offData = api.onData(payload => {
      if (payload.id === tab.id) term.write(payload.data)
    })
    const offExit = api.onExit(payload => {
      if (payload.id === tab.id) {
        term.writeln(`\r\n[Process exited with code ${payload.exitCode}]`)
      }
    })

    const ro = new ResizeObserver(() => requestAnimationFrame(doFit))
    ro.observe(el)

    const mo = new MutationObserver(() => {
      term.options.theme = xtermTheme(isDark())
    })
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })

    return () => {
      mo.disconnect()
      ro.disconnect()
      offData?.()
      offExit?.()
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
      style={{ display: active ? 'block' : 'none', width: '100%', height: '100%' }}
    />
  )
}

export function XtermView() {
  const api = window.bmsTerminal
  const [tabs, setTabs] = useState<ShellTab[]>([])
  const [activeId, setActiveId] = useState<string>('')
  const [err, setErr] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  async function spawnShell(shell: 'powershell' | 'cmd') {
    if (!api) return
    setErr('')
    try {
      const created = await api.create(shell, 96, 20)
      if (!mounted.current) {
        void api.kill(created.id)
        return
      }
      const nextTab: ShellTab = { id: created.id, shell, title: created.title }
      setTabs(prev => [...prev, nextTab])
      setActiveId(created.id)
    } catch (e: any) {
      setErr(String(e?.message || 'Could not start shell session.'))
    }
  }

  async function closeTab(id: string) {
    setTabs(prev => {
      const remaining = prev.filter(t => t.id !== id)
      if (activeId === id) {
        setActiveId(remaining[remaining.length - 1]?.id || '')
      }
      return remaining
    })
    await api?.kill(id).catch(() => {})
  }

  useEffect(() => {
    if (api && tabs.length === 0) {
      void spawnShell('powershell')
    }
  }, [])

  if (!api) {
    return (
      <p className="subtle">
        Integrated PowerShell & Command Prompt sessions run inside the Jekel BMS desktop window.
      </p>
    )
  }

  return (
    <div className="xterm-shell-root">
      <div className="xterm-toolbar">
        <div className="xterm-tab-strip">
          {tabs.map((t, idx) => (
            <div
              key={t.id}
              className={'xterm-shell-tab' + (t.id === activeId ? ' active' : '')}
            >
              <button type="button" className="xterm-shell-select" onClick={() => setActiveId(t.id)}>
                <Terminal size={12} />
                <span>
                  {t.title} #{idx + 1}
                </span>
              </button>
              <button
                type="button"
                className="xterm-shell-close"
                aria-label={`Close ${t.title}`}
                onClick={() => void closeTab(t.id)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
        <div className="xterm-actions">
          <button type="button" onClick={() => void spawnShell('powershell')} title="New PowerShell terminal">
            <Plus size={12} />
            PowerShell
          </button>
          <button type="button" onClick={() => void spawnShell('cmd')} title="New Command Prompt terminal">
            <Plus size={12} />
            CMD
          </button>
          {activeId && (
            <button
              type="button"
              onClick={() => void closeTab(activeId)}
              title="Terminate active terminal"
              aria-label="Terminate active terminal"
            >
              <Trash2 size={12} />
            </button>
          )}
        </div>
      </div>
      {err && (
        <div className="notice amber" role="alert">
          {err}
        </div>
      )}
      <div className="xterm-viewport">
        {tabs.length === 0 ? (
          <div className="xterm-empty">
            <button type="button" className="primary" onClick={() => void spawnShell('powershell')}>
              Open PowerShell
            </button>
            <button type="button" onClick={() => void spawnShell('cmd')}>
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
