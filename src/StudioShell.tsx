import React, { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  Activity,
  BookOpen,
  ChartNoAxesCombined,
  Code2,
  Cpu,
  Download,
  FlaskConical,
  History,
  Info,
  Usb,
  type LucideIcon
} from 'lucide-react'
import { glyphs } from './studio/glyphs'
import { ripple } from './motion'
import { initializeNavilShell } from './studio/shell-runtime.js'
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
  IconComponent: LucideIcon
  toolAttr?: number
}

const primaryNav: NavEntry[] = [
  { index: 0, key: 'home', path: '/', label: 'Workbench', compact: 'Bench', IconComponent: Activity },
  { index: 5, key: 'build', path: '/lab', label: 'Virtual Build', compact: 'Build', IconComponent: FlaskConical, toolAttr: 5 },
  { index: 1, key: 'pins', path: '/pins', label: 'Pin Guide', compact: 'Pins', IconComponent: Cpu },
  { index: 6, key: 'studio', path: '/studio', label: 'Firmware Studio', compact: 'Studio', IconComponent: Code2, toolAttr: 6 },
  { index: 2, key: 'analysis', path: '/analysis', label: 'Analysis & AI', compact: 'Analysis', IconComponent: ChartNoAxesCombined },
  { index: 3, key: 'history', path: '/history', label: 'History', compact: 'History', IconComponent: History }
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

function SidebarPreferences({ tab }: { tab: number }) {
  return <div className="workspace-tools">
    <a href="/guide" data-tool={7} aria-current={tab === 7 ? 'page' : undefined}>
      <BookOpen/><span>Setup guide</span>
    </a>
    <a href="/about" aria-current={tab === 4 ? 'page' : undefined}>
      <Info/><span>About</span>
    </a>
    <Appearance />
  </div>
}

export type IdeStatusSummary = {
  target: 'virtual' | 'usb' | 'simulation'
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
  children: ReactNode
}

type UpdateBanner = { installed: string; status: string; version?: string; percent?: number }

export function StudioShell({ tab, go, splitIde = false, statusSummary, children }: ShellProps) {
  const activeIndex = primaryNav.findIndex(item => item.index === tab)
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
    initializeNavilShell()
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
    window.dispatchEvent(new Event('navil:refresh'))
  }, [tab, pageTitle, t])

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
      >
        <item.IconComponent aria-hidden="true" />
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

        <div className="ide-topbar-right electron-topbar-right">
          {statusSummary && (
            <button
              type="button"
              className={'ide-target-chip ' + (statusSummary.tone !== 'idle' ? statusSummary.tone : '')}
              onClick={() => go(tab === 6 ? 0 : 6)}
              title={tab === 6 ? 'Open Workbench' : 'Open Firmware Studio'}
            >
              <i className="dot" aria-hidden="true" />
              {statusSummary.target === 'usb' ? <Usb size={16}/> : statusSummary.target === 'virtual' ? <Cpu size={16}/> : null}
              <span>{statusSummary.targetLabel}</span>
              <span className="connection-state">{statusSummary.statusText}</span>
            </button>
          )}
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
        <div className="workspace-links" style={{ '--nav-index': Math.max(0, activeIndex) } as CSSProperties}>
          <span className="nav-selection" hidden={activeIndex < 0} aria-hidden="true" />
          {primaryNav.map(navigationItem)}
        </div>
        <SidebarPreferences tab={tab} />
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
