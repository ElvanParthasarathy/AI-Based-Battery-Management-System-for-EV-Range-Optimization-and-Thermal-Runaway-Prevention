import React, {useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode} from 'react'
import {glyphs} from './studio/glyphs'
import {initializeNavilShell} from './studio/shell-runtime.js'
import './studio/pages.css'
import './studio/base.css'
import './studio/mobile.css'
import './studio/desktop-topbar.css'
import './studio/back.css'
import './studio/shell.css'
import './studio/preferences.css'
import SiteFooter from './studio/SiteFooter'

const profile = new URL('./studio/profile.png', import.meta.url).href
const pages = [
  {path:'/',         key:'home',     icon:'House',       en:'Workbench', ta:'ஆய்வகம்',     compact:'Home',     short:'முகப்பு'},
  {path:'/pins',     key:'pins',     icon:'Draw',        en:'Pin guide',  ta:'மின் இணைப்புகள்', compact:'Pins',     short:'இணைப்பு'},
  {path:'/analysis', key:'analysis', icon:'Wrench',      en:'Analysis',   ta:'பகுப்பாய்வு',   compact:'Analysis', short:'ஆய்வு'},
  {path:'/history',  key:'history',  icon:'SquaresFour', en:'History',    ta:'பதிவுகள்',     compact:'History',  short:'பதிவுகள்'},
  {path:'/about',    key:'about',    icon:'User',        en:'About',      ta:'அறிமுகம்',     compact:'About',    short:'பற்றி'}
] as const
const paths = JSON.stringify(pages.map(page => page.path))
const currentIndex = () => Math.max(0, pages.findIndex(page => page.path === location.pathname))

export function useLabPages() {
  const [tab,setTab] = useState(currentIndex)
  const go = (i:number) => {
    const path = pages[i].path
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

type Language = 'ta'|'en'
type LanguageProps = {language:Language, change:(value:Language)=>void}
function LanguageMenu({language,change}:LanguageProps) {
  const label = language==='ta'?'மொழி':'Language'
  return <div className="language-preferences">
    <div className="preference-group" role="group" aria-label={label}>
      <span className="preference-label" aria-hidden="true">{label}</span>
      <div className="preference-pill" data-preference-segment="" style={{'--preference-count':2} as CSSProperties}>
        {(['ta','en'] as const).map(value =>
          <button key={value} type="button" data-language-order={value} lang={value}
            aria-pressed={language===value} onClick={()=>change(value)}>{value==='ta'?'தமிழ்':'English'}</button>)}
      </div>
    </div>
  </div>
}
const themes = [
  ['light','Sun','Light','வெளிச்சம்'],
  ['auto','CircleHalf','System','தானியங்கி'],
  ['dark','Moon','Dark','இருள்']
] as const
function Appearance({language}:{language:Language}) {
  const label = language==='ta'?'தோற்றம்':'Appearance'
  return <div className="appearance-preferences" role="group" aria-label={label}>
    <span aria-hidden="true">{label}</span>
    <div className="preference-pill" data-preference-segment="" style={{'--preference-count':3} as CSSProperties}>
      {themes.map(([value,icon,en,ta]) =>
        <button key={value} type="button" data-theme-choice={value} aria-pressed={value==='auto'}
          aria-label={language==='ta'?ta:en} title={language==='ta'?ta:en}><Icon name={icon}/></button>)}
    </div>
  </div>
}

function ThemeIndicator({size}:{size:number}) {
  return <>{themes.map(([value,icon])=><Icon key={value} name={icon} size={size} className={'theme-ind theme-ind-'+value}/>)}</>
}

function SidebarPreferences(props:LanguageProps) {
  const ta = props.language==='ta'
  return <div className="sidebar-bottom">
    <div className="settings-profile-container" data-sidebar-popup="">
      <button type="button" id="language-trigger-btn" className="settings-trigger language-trigger" aria-controls="language-popup" aria-expanded="false">
        <Icon name="Translate"/><span>{ta?'மொழி':'Language'}</span>
      </button>
      <div id="language-popup" className="settings-popup side-popup" hidden><LanguageMenu {...props}/></div>
    </div>
    <div className="settings-profile-container" data-sidebar-popup="">
      <button type="button" id="settings-trigger-btn" className="settings-trigger" aria-label={ta?'தோற்றம்':'Appearance and settings'} aria-controls="settings-popup" aria-expanded="false">
        <div className="settings-avatar"><img src={profile} alt="" style={{width:'100%',height:'100%',objectFit:'cover',pointerEvents:'auto'}}/></div>
        <div className="settings-text"><span className="settings-name">Elvan Parthasarathy</span><span className="settings-brand-tag">Elvan Navil</span></div>
        <span className="settings-theme-icon" aria-hidden="true"><ThemeIndicator size={16}/></span>
      </button>
      <div id="settings-popup" className="settings-popup side-popup" hidden>
        <div className="popup-theme-section">
          <Appearance language={props.language}/>
          <div className="settings-popup-links">
            <a href="/about" className="settings-popup-link">{ta?'அறிமுகம் • About':'About • அறிமுகம்'}</a>
            <a href="/pins" className="settings-popup-link">{ta?'மின் இணைப்புகள் • Pin guide':'Pin guide • மின் இணைப்புகள்'}</a>
          </div>
        </div>
      </div>
    </div>
  </div>
}

function MobilePreferences(props:LanguageProps) {
  const ta = props.language==='ta'
  return <>
    <div className="mobile-controls-glass" aria-hidden="true"/>
    <div className="mobile-header-controls">
      <button type="button" id="mobile-language-btn" className="top-dot-btn" data-mobile-menu-trigger=""
        aria-label={ta?'மொழி':'Language'} aria-controls="mobile-language-panel" aria-expanded="false"><Icon name="Translate" size={16}/></button>
      <button type="button" id="mobile-appearance-btn" className="top-dot-btn" data-mobile-menu-trigger=""
        aria-label={ta?'தோற்றம்':'Appearance'} aria-controls="mobile-appearance-panel" aria-expanded="false"><ThemeIndicator size={18}/></button>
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
  badge:string
  description:string
  session:string
  children:ReactNode
}

export function StudioShell({tab,go,badge,description,session,children}: ShellProps) {
  const shell = useRef<HTMLDivElement>(null)
  const previous = useRef(tab)
  const [language,change] = useState<Language>(()=>localStorage.getItem('lab-language')==='ta'?'ta':'en')
  const preferences = {language,change}
  const ta = language==='ta'
  const alternate = ta?'en':'ta'
  const page = pages[tab]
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
    document.documentElement.setAttribute('data-language-order',language)
    document.title = page[language]+' · ESP32 BMS Lab'
    if (previous.current!==tab) {
      previous.current=tab
      const root=shell.current!
      root.classList.remove('nav-initial','nav-tab')
      window.scrollTo({top:0,left:0,behavior:'instant'})
      void root.offsetWidth
      root.classList.add('nav-tab')
      root.querySelectorAll<HTMLButtonElement>('[data-sidebar-popup] > button[aria-expanded="true"], [data-mobile-menu-trigger][aria-expanded="true"]').forEach(button=>button.click())
    }
    window.dispatchEvent(new Event('navil:refresh'))
  },[tab,language])
  function follow(event:React.MouseEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.button!==0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = (event.target as Element).closest('a')
    if (!link || link.hasAttribute('download') || link.origin!==location.origin) return
    const index = pages.findIndex(p=>p.path===link.pathname)
    if (index<0) return
    event.preventDefault()
    if(index===tab) window.scrollTo({top:0,behavior:'smooth'})
    else go(index)
  }
  function navigationItem(item:typeof pages[number], index:number, avatar=false) {
    const isAbout=item.key==='about'
    const visibility = isAbout?(avatar?' mobile-only-nav-item':' desktop-only'):''
    return <a key={avatar?'profile':item.key} href={item.path} data-nav-key={avatar?'profile':item.key} data-tip={item[language]}
        aria-label={item[language]} aria-current={index===tab?'page':undefined}
        className={'nav-item'+(index===tab?' active':'')+visibility}>
      <span className="nav-icon" aria-hidden="true">
        {avatar?<img src={profile} alt="" className="nav-profile-avatar" draggable={false}/>:<>
          <Icon name={item.icon} weight={isAbout?'regular':'light'} size="100%" className="nav-svg-reg"/>
          <Icon name={item.icon} weight="fill" size="100%" className="nav-svg-fill"/>
        </>}
      </span>
      <div className="nav-text-container">
        <span className="label" lang={language}>{ta?item.short:item.compact}</span>
        <span className="sub-label desktop-only" lang={alternate}>{item[alternate]}</span>
      </div>
    </a>
  }
  const links = pages.map(p=>({href:p.path,label:p[language],alternateLabel:p[alternate]}))
  return <div id="app-shell" ref={shell} className="app-shell nav-initial" onClick={follow}
      data-root-paths={paths} style={{display:'flex'}}>
    <header className="desktop-topbar" aria-label="Desktop Top Bar">
      <div className="desktop-topbar-content-zone">
        <div className="desktop-topbar-left">
          <a href={page.path} className="desktop-topbar-brand">
            <div className="desktop-topbar-title-row">
              <div className="desktop-topbar-titles">
                <span className="desktop-topbar-title" lang={language}>{page[language]}</span>
                <span className="desktop-topbar-subtitle" lang={alternate}>{page[alternate]}</span>
              </div>
              {badge && <span className="desktop-topbar-badge">{badge}</span>}
            </div>
          </a>
        </div>
        <div className="desktop-topbar-right" id="desktop-topbar-actions"/>
      </div>
    </header>
    <nav id="app-sidebar" className="sidebar" aria-label={ta?'வழிசெலுத்தல்':'Lab navigation'}>
      <div className="sidebar-backdrop"/>
      <div className="sidebar-top">
        <div className="sidebar-nav">
          <span className="mobile-nav-pill" aria-hidden="true"/>
          {pages.map((item,i)=>navigationItem(item,i))}
          {navigationItem(pages[4],4,true)}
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
          <span lang={language}>{page[language]}</span><span lang={alternate}>{page[alternate]}</span>
        </div>
      </div>
    </header>
    <MobilePreferences {...preferences}/>
    <main id="app-main-content" className="main-content" style={{flexGrow:1,minHeight:'100vh'}}>
      <div className="main-content-body">
        <div className="writings-page page-view fadeIn bms">
          {children}
        </div>
        <SiteFooter brand="ESP32 BMS Lab" alternateLang={alternate} description={description}
          groups={[{heading:ta?'ஆய்வகம்':'Lab',links:links.slice(0,2)},{heading:ta?'தரவுகள்':'Data',links:links.slice(2,4)},{heading:ta?'திட்டம்':'Project',links:links.slice(4)}]}
          copyright={'Elvan Navil · '+session}/>
      </div>
    </main>
  </div>
}

