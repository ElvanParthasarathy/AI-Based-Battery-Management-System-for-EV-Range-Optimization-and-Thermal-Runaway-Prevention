import React,{useId,useLayoutEffect,useRef,useState} from 'react'
import {createPortal} from 'react-dom'
import { Check, ChevronDown } from './Icons'
import {usePresence} from './motion'

type Option = {value:string,label:string,disabled?:boolean,icon?:React.ReactNode}
type Props = {
  id?:string,label:string,value:string,options:readonly Option[],onChange:(value:string)=>void,
  disabled?:boolean,className?:string
}

// One select-only combobox throughout the lab. Keep focus on its trigger while
// the popup floats outside scrolling panels and the circuit's stacking context.
export function Picker({id,label,value,options,onChange,disabled,className=''}:Props) {
  const uid=useId(),listId=uid+'-choices'
  const selected=options.findIndex(o=>o.value===value)
  const [open,show]=useState(false)
  const [cursor,setCursor]=useState(0)
  const button=useRef<HTMLButtonElement>(null)
  const [list,visible]=usePresence(open)
  const search=useRef({chars:'',time:0})
  const active=options[cursor]&&!options[cursor].disabled?cursor:options.findIndex(o=>!o.disabled)
  const close=()=>{show(false);search.current.chars=''}
  function reveal() {
    setCursor(Math.max(0,selected))
    show(true)
  }
  function pick(index:number) {
    const item=options[index]
    if (!item || item.disabled) return
    close()
    button.current?.focus({preventScroll:true})
    if (item.value!==value) onChange(item.value)
  }
  useLayoutEffect(()=>{
    if(!open) return
    if(disabled){close();return}
    const anchor=button.current!,menu=list.current!
    function place() {
      const r=anchor.getBoundingClientRect()
      const width=document.documentElement.clientWidth,height=window.innerHeight
      const pad=10,margin=7
      if(r.bottom<0||r.top>height){close();return}
      const under=height-r.bottom-pad-margin,above=r.top-pad-margin
      const up=under<Math.min(menu.scrollHeight,322)&&above>under
      const matchAnchor=anchor.classList.contains('hw-target-picker')
      const w=matchAnchor?Math.min(width-2*pad,Math.round(r.width)):Math.min(width-2*pad,Math.max(186,r.width))
      const left=Math.max(pad,Math.min(width-w-pad,r.left))
      menu.dataset.side=up?'above':'below'
      Object.assign(menu.style,{
        width:matchAnchor?w+'px':'',
        minWidth:w+'px',maxWidth:Math.min(width-2*pad,matchAnchor?w:Math.max(308,w))+'px',
        maxHeight:Math.max(48,Math.min(322,up?above:under))+'px',
        top:up?'auto':r.bottom+margin+'px',bottom:up?height-r.top+margin+'px':'auto',
        left:left+'px'
      })
      menu.style.left=Math.max(pad,Math.min(left,width-menu.offsetWidth-pad))+'px'
    }
    const outside=(e:Event)=>{
      const node=e.target as Node
      if(!menu.contains(node)&&!anchor.contains(node))close()
    }
    function onScroll(e:Event){if(!menu.contains(e.target as Node))place()}
    place()
    const observer=new ResizeObserver(place)
    observer.observe(anchor)
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('focusin',outside,true)
    window.addEventListener('blur',close)
    window.addEventListener('resize',place)
    window.addEventListener('scroll',onScroll,true)
    return ()=>{
      observer.disconnect()
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('focusin',outside,true)
      window.removeEventListener('blur',close)
      window.removeEventListener('resize',place)
      window.removeEventListener('scroll',onScroll,true)
    }
  },[open,disabled,options.length])
  useLayoutEffect(()=>{
    const menu=list.current,row=menu?.children[active] as HTMLElement|undefined
    if(!open||!menu||!row)return
    if(row.offsetTop<menu.scrollTop)menu.scrollTop=row.offsetTop-6
    else if(row.offsetTop+row.offsetHeight>menu.scrollTop+menu.clientHeight)
      menu.scrollTop=row.offsetTop+row.offsetHeight-menu.clientHeight+6
  },[open,active])
  function keyboard(e:React.KeyboardEvent) {
    if(e.metaKey||e.ctrlKey)return
    const key=e.key
    if(key==='Tab'){close();return}
    if(key==='Escape'){if(open){e.preventDefault();e.stopPropagation();close()}return}
    if(key===' '||key==='Enter'){
      e.preventDefault()
      if(!e.repeat)open?pick(active):reveal()
      return
    }
    const enabled=options.map((_,i)=>i).filter(i=>!options[i].disabled)
    if(!enabled.length)return
    if(['Home','End','ArrowUp','ArrowDown'].includes(key)){
      e.preventDefault()
      const i=enabled.indexOf(open?active:selected)
      const next=key==='Home'?0:key==='End'?enabled.length-1:
        !open&&i>=0?i:i+(key==='ArrowDown'?1:-1)
      setCursor(enabled[Math.max(0,Math.min(next,enabled.length-1))])
      show(true)
    }else if(key.length===1){
      e.preventDefault()
      const q=search.current,now=performance.now()
      q.chars=(now-q.time>700?'':q.chars)+key.toLowerCase()
      q.time=now
      const found=enabled.find(i=>options[i].label.toLowerCase().startsWith(q.chars))
      if(found!==undefined){setCursor(found);show(true)}
    }
  }
  const activeOption=options[selected]
  const display=activeOption?.label||label
  return <>
    <button type="button" ref={button} id={id} className={'picker '+className}
      role="combobox" disabled={disabled} aria-label={label}
      aria-controls={open?listId:undefined} aria-haspopup="listbox" aria-expanded={open}
      aria-activedescendant={open&&active>=0?listId+'-'+active:undefined}
      onKeyDown={keyboard} onClick={()=>open?close():reveal()}>
      <span className="picker-main">{activeOption?.icon}<span>{display}</span></span><ChevronDown aria-hidden="true"/>
    </button>
    {visible&&createPortal(<div className="bms picker-menu" id={listId} role="listbox" aria-label={label}
      data-open={open} aria-hidden={!open}
      ref={list} onMouseDown={e=>e.preventDefault()}>
      {options.map((option,i)=><div key={option.value} id={listId+'-'+i} role="option"
        data-value={option.value} aria-selected={i===selected} aria-disabled={!!option.disabled}
        data-active={i===active||undefined} onPointerMove={e=>{if(!option.disabled&&e.pointerType==='mouse')setCursor(i)}}
        onClick={()=>pick(i)}><span className="picker-row-label">{option.icon}<span>{option.label}</span></span>{i===selected&&<Check aria-hidden="true"/>}</div>)}
    </div>,document.body)}
  </>
}
