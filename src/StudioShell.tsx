import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Activity,
  BookOpen,
  ChartNoAxesCombined,
  Code2,
  Cpu,
  Download,
  FlaskConical,
  Info,
  MonitorHeart,
  RefreshCw,
  Schedule,
  ShieldAlert,
  Unplug,
  Volume2,
  VolumeX,
  type IconComponentType
} from './Icons'
import { glyphs } from './studio/glyphs'
import { ripple } from './motion'
import { initializeStudioShell } from './studio/shell-runtime.js'
import { PAGE_COPY, SHELL_TEXT } from './i18n'
import './studio/pages.css'
import './studio/base.css'
import './studio/desktop-topbar.css'
import './studio/back.css'
import './studio/shell.css'
import './studio/preferences.css'


const extraPages = ['/lab', '/studio', '/guide']
const allPaths = [...PAGE_COPY.map(page => page.path), ...extraPages]
const paths = JSON.stringify(allPaths)
const currentIndex = () => Math.max(0, allPaths.indexOf(location.pathname))

type NavEntry = {
  index: number
  key: string
  path: string
  label: string
  compact: string
  IconComponent: IconComponentType
  toolAttr?: number
}

const primaryNav: NavEntry[] = [
  { index: 0, key: 'home', path: '/', label: 'Workbench', compact: 'Bench', IconComponent: MonitorHeart },
  { index: 5, key: 'build', path: '/lab', label: 'Virtual Build', compact: 'Build', IconComponent: FlaskConical, toolAttr: 5 },
  { index: 1, key: 'pins', path: '/pins', label: 'Pin Guide', compact: 'Pins', IconComponent: Cpu },
  { index: 6, key: 'studio', path: '/studio', label: 'Firmware Studio', compact: 'Studio', IconComponent: Code2, toolAttr: 6 },
  { index: 2, key: 'analysis', path: '/analysis', label: 'Analysis & AI', compact: 'Analysis', IconComponent: ChartNoAxesCombined },
  { index: 3, key: 'history', path: '/history', label: 'History', compact: 'History', IconComponent: Schedule }
]

const pageTitles: Record<number, string> = {
  0: 'Workbench',
  1: 'Pin Guide',
  2: 'Analysis & AI',
  3: 'History',
  4: 'About',
  5: 'Virtual Build',
  6: 'Firmware Studio',
  7: 'Setup Guide'
}

export function useLabPages() {
  const [tab, setTab] = useState(currentIndex)
  const go = (i: number) => {
    const path = allPaths[i]
    if (!path || location.pathname === path) return
    history.pushState(null, '', path)
    setTab(i)
  }
  useEffect(() => {
    const pop = () => setTab(currentIndex())
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [])
  return { tab, go }
}

type IconProps = { name: keyof typeof glyphs; size?: number | string; weight?: 'regular' | 'light' | 'fill'; className?: string }
function Icon({ name, size = 18, weight = 'regular', className = '' }: IconProps) {
  const shapes = glyphs[name]
  const interactive = !className.includes('nav-svg-') && weight !== 'fill'
  return (
    <svg className={className} width={size} height={size} viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" focusable="false">
      <g transform="scale(1 -1)">
        <path className={interactive ? 'symbol-rest' : undefined} d={shapes[weight]} />
        {interactive && <path className="symbol-pressed" opacity={0} d={shapes.fill} />}
      </g>
    </svg>
  )
}

const themes = [
  ['light', 'Sun', 'light'],
  ['auto', 'CircleHalf', 'system'],
  ['dark', 'Moon', 'dark']
] as const

function Appearance() {
  const t = SHELL_TEXT.en
  return (
    <div className="appearance-preferences" role="group" aria-label={t.appearance}>
      <span aria-hidden="true">{t.appearance}</span>
      <div className="preference-pill" data-preference-segment="" style={{ '--preference-count': 3 } as CSSProperties}>
        {themes.map(([value, icon, labelKey]) => (
          <button
            key={value}
            type="button"
            data-theme-choice={value}
            aria-pressed={value === 'auto'}
            aria-label={t[labelKey]}
            title={t[labelKey]}
          >
            <Icon name={icon} />
          </button>
        ))}
      </div>
    </div>
  )
}

function SidebarPreferences({ tab, soundOn, onToggleSound }: { tab: number; soundOn?: boolean; onToggleSound?: () => void }) {
  return <div className="workspace-tools">
    <a href="/guide" data-tool={7} aria-current={tab === 7 ? 'page' : undefined} onPointerDown={ripple}>
      <BookOpen filled={tab === 7}/><span>Setup guide</span>
    </a>
    <a href="/about" aria-current={tab === 4 ? 'page' : undefined} onPointerDown={ripple}>
      <Info filled={tab === 4}/><span>About</span>
    </a>
    {onToggleSound && (
      <button type="button" className="sidebar-tool-btn" aria-pressed={soundOn} onPointerDown={ripple} onClick={onToggleSound} title={soundOn ? 'Sound on' : 'Sound muted'}>
        {soundOn ? <Volume2 filled /> : <VolumeX />}
        <span className="full-name">{soundOn ? 'Audio on' : 'Audio muted'}</span>
        <span className="short-name">{soundOn ? 'Audio' : 'Muted'}</span>
      </button>
    )}
    <Appearance />
  </div>
}

export type IdeStatusSummary = {
  target: 'virtual' | 'usb'
  targetLabel: string
  statusText: string
  tone: 'idle' | 'live' | 'warn' | 'fault'
  frames?: number
  port?: string
}

interface ShellProps {
  tab: number
  go: (index: number) => void
  splitIde?: boolean
  statusSummary?: IdeStatusSummary
  targetSelector?: ReactNode
  soundOn?: boolean
  onToggleSound?: () => void
  children: ReactNode
}

type UpdateBanner = { installed: string; status: string; version?: string; percent?: number }

export function StudioShell({ tab, go, splitIde = false, statusSummary, targetSelector, soundOn, onToggleSound, children }: ShellProps) {
  const previous = useRef(tab)
  const isElectron = typeof window !== 'undefined' && Boolean((window as any).bmsDesktop?.isElectron)
  const [updateInfo, setUpdateInfo] = useState<UpdateBanner | null>(null)
  const t = SHELL_TEXT.en
  const pageTitle = pageTitles[tab] || 'Workbench'

  useEffect(() => {
    const service = (window as any).bmsUpdates
    if (!isElectron || !service) return
    let live = true
    service.status?.().then((s: UpdateBanner | null) => {
      if (live && s) setUpdateInfo(s)
    }).catch(() => {})
    const unsub = service.onStatus?.((s: UpdateBanner) => {
      if (live && s) setUpdateInfo(s)
    })
    return () => {
      live = false
      if (typeof unsub === 'function') unsub()
    }
  }, [isElectron])

  useLayoutEffect(() => {
    const previousTheme = localStorage.getItem('bms-theme')
    if (!localStorage.getItem('theme') && (previousTheme === 'light' || previousTheme === 'dark')) {
      localStorage.setItem('theme', previousTheme)
    }
    initializeStudioShell()
  }, [])

  useLayoutEffect(() => {
    document.documentElement.lang = 'en'
    document.documentElement.setAttribute('data-language-order', 'en')
    document.title = t.pageDocTitle(pageTitle)
    if (previous.current !== tab) {
      previous.current = tab
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      document.getElementById('app-main-content')?.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
    window.dispatchEvent(new Event('jekel:refresh'))
  }, [tab, pageTitle, t])

  useEffect(() => {
    const FADE_SELECTOR = [
      '#app-main-content',
      '.bms .workspace-panes > [data-panel]',
      '.bms .ide-inspector-stack',
      '.bms .details-card .fold-content',
      '.bms .terminal-card pre.bms-terminal',
      '.bms .history-split .runbuttons',
      '.bms .history-detail'
    ].join(', ')

    const syncElement = (el: Element) => {
      if (!(el instanceof HTMLElement)) return
      const hiddenInClosedDetails = Boolean(el.closest('details:not([open])'))
      const overflow = !hiddenInClosedDetails && el.clientHeight > 24 && el.scrollHeight - el.clientHeight > 3
      const fadeTop = overflow && el.scrollTop > 2
      const fadeBottom = overflow && el.scrollTop + el.clientHeight < el.scrollHeight - 2
      if (fadeTop) {
        if (el.dataset.fadeTop !== '1') el.dataset.fadeTop = '1'
      } else if (el.dataset.fadeTop) {
        delete el.dataset.fadeTop
      }
      if (fadeBottom) {
        if (el.dataset.fadeBottom !== '1') el.dataset.fadeBottom = '1'
      } else if (el.dataset.fadeBottom) {
        delete el.dataset.fadeBottom
      }
    }

    let raf = 0
    const observed = new WeakSet<Element>()
    const syncAll = () => {
      raf = 0
      document.querySelectorAll(FADE_SELECTOR).forEach(el => {
        if (!observed.has(el)) {
          observed.add(el)
          resizeObserver.observe(el)
        }
        syncElement(el)
      })
    }
    let timer: number | undefined
    const scheduleSync = () => {
      if (raf) return
      raf = window.requestAnimationFrame(syncAll)
    }
    const scheduleMutationSync = (records: MutationRecord[]) => {
      const relevant = records.some(r => {
        const el = r.target instanceof Element ? r.target : r.target.parentElement
        return el && !el.closest('.monaco-editor, .xterm')
      })
      if (!relevant) return
      if (timer) window.clearTimeout(timer)
      timer = window.setTimeout(scheduleSync, 90)
    }
    const resizeObserver = new ResizeObserver(scheduleSync)

    const onScroll = (e: Event) => {
      const target = e.target
      if (target instanceof Element && target.matches(FADE_SELECTOR)) {
        syncElement(target)
      }
    }

    const root = document.getElementById('app-shell') ?? document.body
    resizeObserver.observe(root)
    scheduleSync()
    const mutationObserver = new MutationObserver(scheduleMutationSync)
    mutationObserver.observe(root, { childList: true, subtree: true })
    document.addEventListener('scroll', onScroll, true)
    document.addEventListener('toggle', scheduleSync, true)
    document.addEventListener('transitionend', scheduleSync, true)
    window.addEventListener('resize', scheduleSync)

    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      if (timer) window.clearTimeout(timer)
      resizeObserver.disconnect()
      mutationObserver.disconnect()
      document.removeEventListener('scroll', onScroll, true)
      document.removeEventListener('toggle', scheduleSync, true)
      document.removeEventListener('transitionend', scheduleSync, true)
      window.removeEventListener('resize', scheduleSync)
    }
  }, [tab])

  function follow(event: React.MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = (event.target as Element).closest('a')
    if (!link || link.hasAttribute('download') || link.origin !== location.origin) return
    const index = allPaths.indexOf(link.pathname)
    if (index < 0) return
    event.preventDefault()
    if (index === 4 && (window as any).bmsDesktop?.openAbout) {
      void (window as any).bmsDesktop.openAbout()
      return
    }
    if (index === tab) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      document.getElementById('app-main-content')?.scrollTo({ top: 0, behavior: 'smooth' })
    } else go(index)
  }

  function navigationItem(item: NavEntry) {
    const active = item.index === tab
    return (
      <a
        key={item.key}
        href={item.path}
        data-nav-key={item.key}
        data-tool={item.toolAttr}
        aria-label={item.label}
        aria-current={active ? 'page' : undefined}
        draggable={false}
        onDragStart={e => e.preventDefault()}
        onContextMenu={e => e.preventDefault()}
        title={item.label}
        onPointerDown={ripple}
      >
        <item.IconComponent filled={active} aria-hidden="true" />
        <span className="full-name">{item.label}</span>
        <span className="short-name">{item.compact}</span>
      </a>
    )
  }

  return (
    <div
      id="app-shell"
      className={'app-shell desktop-only-app' + (isElectron ? ' is-electron' : '') + (splitIde ? ' is-ide-split' : '')}
      onClick={follow}
      data-desktop={isElectron ? 'electron' : undefined}
      data-root-paths={paths}
    >
      <header className="electron-topbar ide-topbar" role="banner">
        <div className="ide-topbar-left">
          <button type="button" className="ide-brand-btn" onClick={() => go(0)} title="Go to Workbench">
            <svg className="ide-brand-mark" viewBox="0 0 82 82" fill="none" aria-hidden="true">
              <rect x="4" y="4" width="74" height="74" rx="18" fill="#16181D" stroke="rgba(128,128,128,0.28)" strokeWidth="2" />
              <rect x="19" y="26" width="38" height="30" rx="6" stroke="#34D399" strokeWidth="3.2" />
              <path d="M57 35H61C62.1 35 63 35.9 63 37V45C63 46.1 62.1 47 61 47H57" stroke="#34D399" strokeWidth="3.2" strokeLinecap="round" />
              <path d="M26 41H32L35.5 34L40.5 48L44 41H50" stroke="#F4F4F5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            <span>{t.brand}</span>
          </button>
          <h1>{pageTitle}</h1>
        </div>

        {targetSelector && <div className="bms topbar-device">
          {targetSelector}
          {statusSummary && <span className="topbar-device-status" data-tone={statusSummary.tone} role="status">
            {statusSummary.tone === 'live'
              ? <Activity aria-hidden="true"/>
              : statusSummary.tone === 'fault'
              ? <ShieldAlert aria-hidden="true"/>
              : statusSummary.tone === 'warn'
              ? <RefreshCw aria-hidden="true"/>
              : <Unplug aria-hidden="true"/>}
            <span>{statusSummary.statusText}</span>
          </span>}
        </div>}
        <div className="ide-topbar-right electron-topbar-right">
          {isElectron && updateInfo?.status === 'downloading' && (
            <button type="button" className="electron-update-pill downloading" onClick={() => go(4)}>
              <progress aria-label="Downloading update" max={100} value={updateInfo.percent}/>
              <span>{updateInfo.percent == null ? 'Downloading' : updateInfo.percent + '%'}</span>
            </button>
          )}
          {isElectron && updateInfo?.status === 'ready' && (
            <button type="button" className="electron-update-pill ready" onClick={() => (window as any).bmsUpdates?.restartAndInstall?.()}>
              <Download size={13} />
              <span>Restart to update</span>
            </button>
          )}
          {isElectron && updateInfo?.status === 'available' && (
            <button type="button" className="electron-update-pill" onClick={() => (window as any).bmsUpdates?.check?.()}>
              <Download size={13} />
              <span>{'Update v' + (updateInfo.version || '')}</span>
            </button>
          )}
        </div>
      </header>

      <nav id="app-sidebar" className="workspace-nav" aria-label={t.navLabel}>
        <div className="workspace-links">
          {primaryNav.map(navigationItem)}
        </div>
        <SidebarPreferences tab={tab} soundOn={soundOn} onToggleSound={onToggleSound} />
      </nav>

      <main id="app-main-content" className="main-content">
        <div className="main-content-body">
          <div className="writings-page page-view bms" onPointerDownCapture={ripple} onClickCapture={ripple}>
            {children}
          </div>
        </div>
      </main>
    </div>
  )
}
