import React, {useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {Activity, Cpu, ChartNoAxesCombined, History, Info, RefreshCw, Download, type LucideIcon} from 'lucide-react'
const avatar = new URL('./studio/profile.png', import.meta.url).href
import {glyphs} from './studio/glyphs'
import {ripple} from './motion'
import {initializeNavilShell} from './studio/shell-runtime.js'
import {PAGE_COPY, SHELL_TEXT, type Language} from './i18n'
import './studio/pages.css'
import './studio/base.css'
import './studio/mobile.css'
import './studio/desktop-topbar.css'
import './studio/back.css'
import './studio/shell.css'
import './studio/preferences.css'
import SiteFooter from './studio/SiteFooter'

const pageIcons: Record<(typeof PAGE_COPY)[number]['key'], LucideIcon> = {
  home: Activity,
  pins: Cpu,
  analysis: ChartNoAxesCombined,
  history: History,
  about: Info
}
const paths = JSON.stringify(PAGE_COPY.map(page => page.path))
const currentIndex = () => Math.max(0, PAGE_COPY.findIndex(page => page.path === location.pathname))

export function useLabPages() {
  const [tab,setTab] = useState(currentIndex)
  const go = (i:number) => {
    const path = PAGE_COPY[i].path
    if (location.pathname === path) return
    history.pushState(null, '', path)
    setTab(i)
  }
  useEffect(() => {
    const pop = () => setTab(currentIndex())
    window.addEventListener('popstate',pop)
    return () => window.removeEventListener('popstate',pop)
  },[])
  return {tab,go}
}

const mobileGlyphs = ['House','Draw','Wrench','SquaresFour'] as const
function NavIcon({IconComponent}:{IconComponent:LucideIcon}) {
  return <>
    <IconComponent className="nav-svg-reg" strokeWidth={1.65} aria-hidden="true"/>
    <IconComponent className="nav-svg-fill" strokeWidth={2.3} aria-hidden="true"/>
  </>
}

type IconProps = {name:keyof typeof glyphs, size?:number|string, weight?:'regular'|'light'|'fill', className?:string}
function Icon({name,size=18,weight='regular',className=''}:IconProps) {
  const shapes = glyphs[name]
  const interactive = !className.includes('nav-svg-') && weight!=='fill'
  return <svg className={className} width={size} height={size} viewBox="0 -960 960 960" fill="currentColor" aria-hidden="true" focusable="false">
    <g transform="scale(1 -1)">
      <path className={interactive?'symbol-rest':undefined} d={shapes[weight]}/>
      {interactive && <path className="symbol-pressed" opacity={0} d={shapes.fill}/>}
    </g>
  </svg>
}

type LanguageProps = {language:Language, change:(value:Language)=>void}
function LanguageMenu({language,change}:LanguageProps) {
  const t = SHELL_TEXT[language]
  return <div className="language-preferences">
    <div className="preference-group" role="group" aria-label={t.language}>
      <span className="preference-label" aria-hidden="true">{t.language}</span>
      <div className="preference-pill" data-preference-segment="" style={{'--preference-count':2} as CSSProperties}>
        {(['ta','en'] as const).map(value =>
          <button key={value} type="button" data-language-order={value} lang={value}
            aria-pressed={language===value} onClick={()=>change(value)}>{value==='ta'?'தமிழ்':'English'}</button>)}
      </div>
    </div>
  </div>
}
const themes = [
  ['light','Sun','light'],
  ['auto','CircleHalf','system'],
  ['dark','Moon','dark']
] as const
function Appearance({language}:{language:Language}) {
  const t = SHELL_TEXT[language]
  return <div className="appearance-preferences" role="group" aria-label={t.appearance}>
    <span aria-hidden="true">{t.appearance}</span>
    <div className="preference-pill" data-preference-segment="" style={{'--preference-count':3} as CSSProperties}>
      {themes.map(([value,icon,labelKey]) =>
        <button key={value} type="button" data-theme-choice={value} aria-pressed={value==='auto'}
          aria-label={t[labelKey]} title={t[labelKey]}><Icon name={icon}/></button>)}
    </div>
  </div>
}

function ThemeIndicator({size}:{size:number}) {
  return <>{themes.map(([value,icon])=><Icon key={value} name={icon} size={size} className={'theme-ind theme-ind-'+value}/>)}</>
}

function SidebarPreferences(props:LanguageProps) {
  const t = SHELL_TEXT[props.language]
  return <div className="sidebar-bottom">
    <div className="settings-profile-container" data-sidebar-popup="">
      <button type="button" id="language-trigger-btn" className="settings-trigger rail-util-trigger language-trigger" aria-controls="language-popup" aria-expanded="false">
        <span className="rail-util-icon" aria-hidden="true"><Icon name="Translate" size={20}/></span>
        <span className="rail-util-label">{t.language}</span>
      </button>
      <div id="language-popup" className="settings-popup side-popup" hidden><LanguageMenu {...props}/></div>
    </div>
    <div className="settings-profile-container" data-sidebar-popup="">
      <button type="button" id="settings-trigger-btn" className="settings-trigger rail-util-trigger" aria-label={t.appearanceAndSettings} aria-controls="settings-popup" aria-expanded="false">
        <span className="rail-util-icon" aria-hidden="true"><ThemeIndicator size={20}/></span>
        <span className="rail-util-label">{t.theme}</span>
        <div className="settings-text"><span className="settings-name">{t.brand}</span><span className="settings-brand-tag">Elvan Navil</span></div>
      </button>
      <div id="settings-popup" className="settings-popup side-popup" hidden>
        <div className="popup-theme-section">
          <Appearance language={props.language}/>
          <div className="settings-popup-links">
            <a href="/about" className="settings-popup-link">{t.about}</a>
            <a href="/pins" className="settings-popup-link">{t.pinGuide}</a>
          </div>
        </div>
      </div>
    </div>
  </div>
}

function MobilePreferences(props:LanguageProps) {
  const t = SHELL_TEXT[props.language]
  return <>
    <div className="mobile-controls-glass" aria-hidden="true"/>
    <div className="mobile-header-controls">
      <button type="button" id="mobile-language-btn" className="top-dot-btn" data-mobile-menu-trigger=""
        aria-label={t.language} aria-controls="mobile-language-panel" aria-expanded="false"><Icon name="Translate" size={16}/></button>
      <button type="button" id="mobile-appearance-btn" className="top-dot-btn" data-mobile-menu-trigger=""
        aria-label={t.appearance} aria-controls="mobile-appearance-panel" aria-expanded="false"><ThemeIndicator size={18}/></button>
    </div>
    <div id="mobile-menu-backdrop" className="menu-backdrop" style={{display:'none'}}/>
    <div id="mobile-menu-dropdown" className="top-menu-dropdown" tabIndex={-1} style={{display:'none'}}>
      <div id="mobile-language-panel" data-mobile-menu-panel="" hidden><LanguageMenu {...props}/></div>
      <div id="mobile-appearance-panel" data-mobile-menu-panel="" hidden><Appearance language={props.language}/></div>
    </div>
  </>
}

interface ShellProps {
  tab:number
  go:(index:number)=>void
  language:Language
  onLanguageChange:(value:Language)=>void
  description:string
  session:string
  children:ReactNode
}

type UpdateBanner={installed:string,status:string,version?:string,percent?:number}

export function StudioShell({tab,go,language,onLanguageChange,description,session,children}: ShellProps) {
  const shell = useRef<HTMLDivElement>(null)
  const previous = useRef(tab)
  const isElectron = typeof window !== 'undefined' && Boolean((window as any).bmsDesktop?.isElectron)
  const [updateInfo,setUpdateInfo] = useState<UpdateBanner|null>(null)
  const t = SHELL_TEXT[language]
  const page = PAGE_COPY[tab]
  const pageTitle = page[language]
  const preferences = {language, change:onLanguageChange}
  useEffect(()=>{
    const service = (window as any).bmsUpdates
    if (!isElectron || !service) return
    let live = true
    service.status?.().then((s:UpdateBanner|null)=>{if(live&&s)setUpdateInfo(s)}).catch(()=>{})
    const unsub = service.onStatus?.((s:UpdateBanner)=>{if(live&&s)setUpdateInfo(s)})
    return ()=>{live=false;if(typeof unsub==='function')unsub()}
  },[isElectron])
  useLayoutEffect(()=>{
    // Initialize only after React has mounted the rail, menus and pill.
    const previousTheme = localStorage.getItem('bms-theme')
    if (!localStorage.getItem('theme') && (previousTheme==='light'||previousTheme==='dark')) {
      localStorage.setItem('theme',previousTheme)
    }
    initializeNavilShell()
  },[])
  useLayoutEffect(()=>{
    localStorage.setItem('lab-language',language)
    ;(window as any).bmsDesktop?.syncLanguage?.(language)
    document.documentElement.lang = language
    document.documentElement.setAttribute('data-language-order',language)
    document.title = t.pageDocTitle(pageTitle)
    if (previous.current!==tab) {
      previous.current=tab
      const root=shell.current!
      window.scrollTo({top:0,left:0,behavior:'instant'})
      root.querySelectorAll<HTMLButtonElement>('[data-sidebar-popup] > button[aria-expanded="true"], [data-mobile-menu-trigger][aria-expanded="true"]').forEach(button=>button.click())
    }
    window.dispatchEvent(new Event('navil:refresh'))
  },[tab,language,pageTitle,t])
  function follow(event:React.MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = (event.target as Element).closest('a')
    if (!link || link.hasAttribute('download') || link.origin!==location.origin) return
    const index = PAGE_COPY.findIndex(p=>p.path===link.pathname)
    if (index<0) return
    event.preventDefault()
    if(index===tab) window.scrollTo({top:0,behavior:'smooth'})
    else go(index)
  }
  function navigationItem(item:typeof PAGE_COPY[number], index:number) {
    const title = item[language]
    const compact = language==='ta' ? item.compactTa : item.compactEn
    const symbol = mobileGlyphs[index]
    return <a key={item.key} href={item.path} data-nav-key={item.key}
        aria-label={title} aria-current={index===tab?'page':undefined}
        className={'nav-item'+(index===tab?' active':'')}>
      <span className="nav-icon studio-mobile" aria-hidden="true">
        {symbol ? <>
          <Icon name={symbol} weight="light" size="100%" className="nav-svg-reg"/>
          <Icon name={symbol} weight="fill" size="100%" className="nav-svg-fill"/>
        </> : <img className="nav-profile-avatar" src={avatar} alt="" draggable="false"/>}
      </span>
      <span className="nav-icon studio-desktop" aria-hidden="true">
        <NavIcon IconComponent={pageIcons[item.key]}/>
      </span>
      <div className="nav-text-container">
        <span className="label">{compact}</span>
      </div>
    </a>
  }
  const links = PAGE_COPY.map(p=>({href:p.path,label:p[language]}))
  const ta = language === 'ta'
  return <div id="app-shell" ref={shell} className={'app-shell'+(isElectron?' is-electron':'')} onClick={follow}
      data-desktop={isElectron?'electron':undefined} data-root-paths={paths} style={{display:'flex'}}>
    {isElectron && <header className="electron-topbar" role="banner">
      <div className="electron-topbar-left">
        <svg className="electron-topbar-logo" viewBox="0 0 82 82" fill="none" aria-hidden="true">
          <rect x="4" y="4" width="74" height="74" rx="20" fill="currentColor" fillOpacity="0.1"/>
          <rect x="19" y="26" width="38" height="30" rx="6" stroke="currentColor" strokeWidth="4"/>
          <path d="M57 35H61C62.1046 35 63 35.8954 63 37V45C63 46.1046 62.1046 47 61 47H57" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/>
          <path d="M26 41H32L35.5 34L40.5 48L44 41H50" stroke="currentColor" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round"/>
        </svg>
        <span className="electron-topbar-title">{t.brand}</span>
        <span className="electron-topbar-page">{pageTitle}</span>
      </div>
      <div className="electron-topbar-right">
        {updateInfo?.status==='downloading' && <button type="button" className="electron-update-pill downloading" onClick={()=>go(4)}>
          <RefreshCw size={13} className="spin"/><span>{(ta?'பதிவிறக்கம் ':'Downloading ')+(updateInfo.percent??0)+'%'}</span>
        </button>}
        {updateInfo?.status==='ready' && <button type="button" className="electron-update-pill ready"
            onClick={()=>(window as any).bmsUpdates?.restartAndInstall?.()}>
          <Download size={13}/><span>{ta?'மீண்டும் திறந்து புதுப்பி':'Restart to update'}</span>
        </button>}
        {updateInfo?.status==='available' && <button type="button" className="electron-update-pill"
            onClick={()=>(window as any).bmsUpdates?.check?.()}>
          <Download size={13}/><span>{(ta?'புதுப்பிப்பு ':'Update ')+'v'+(updateInfo.version||'')}</span>
        </button>}
      </div>
    </header>}
    <nav id="app-sidebar" className="sidebar" aria-label={t.navLabel}>
      <div className="sidebar-backdrop"/>
      <div className="sidebar-top">
        <div className="sidebar-nav">
          <span className="mobile-nav-pill" aria-hidden="true"/>
          {PAGE_COPY.map((item,i)=>navigationItem(item,i))}
        </div>
      </div>
      <SidebarPreferences {...preferences}/>
    </nav>
    <div className="mobile-edge-fade mobile-edge-fade--top" aria-hidden="true"/>
    <div className="mobile-edge-fade mobile-edge-fade--bottom" aria-hidden="true"/>
    <header className="mobile-topbar">
      <div className="mobile-topbar-left"/>
      <div className="brand">
        <div className="mobile-brand-labels">
          <span>{pageTitle}</span>
        </div>
      </div>
    </header>
    <MobilePreferences {...preferences}/>
    <main id="app-main-content" className="main-content" style={{flexGrow:1,minHeight:'100vh'}}>
      <div className="main-content-body">
        <div className="writings-page page-view bms" onPointerDownCapture={ripple} onClickCapture={ripple}>
          {children}
        </div>
        <SiteFooter brand={t.brand} description={description} navigationLabel={t.footerNav}
          groups={[{heading:t.groupLab,links:links.slice(0,2)},{heading:t.groupData,links:links.slice(2,4)},{heading:t.groupProject,links:links.slice(4)}]}
          copyright={'Elvan Navil · '+session}/>
      </div>
    </main>
  </div>
}
