// Studio's moving selection, shared by the rail and all segmented controls.
// One physical position survives interruptions. Only release commits a selection.
export function bindChoiceMotion(track, navigation = false) {
  if (!track || track.dataset.motionBound) return
  track.dataset.motionBound = 'true'
  const item = navigation ? 'a[data-nav-key]' : 'button'
  const selected = navigation ? '[aria-current="page"]' : '[aria-pressed="true"]'
  const indicator = navigation ? track.querySelector('.mobile-nav-pill') : track
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const controller = new AbortController()
  const on = (target, type, listener, capture = false) =>
    target.addEventListener(type, listener, {signal:controller.signal, capture})
  let items = [], stops = [], vertical = false, gesture = null, ignoreClick = false
  let current, goal, velocity = 0, frame = 0, previous = 0

  function boxOf(el) {
    if (el.offsetParent === track) {
      return { left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight }
    }
    const anchor = track.getBoundingClientRect()
    const r = el.getBoundingClientRect()
    return { left: r.left - anchor.left, top: r.top - anchor.top, width: r.width, height: r.height }
  }

  function layout() {
    items = [...track.querySelectorAll(item)].filter(el=>el.offsetWidth)
    if (!items.length) return
    vertical = navigation && matchMedia('(min-width:769px)').matches
    const boxes = items.map(boxOf)
    const first = boxes[0]
    // Preserve exact layout dimensions even during parent scale transitions.
    if(navigation){
      stops=boxes.map(r=>vertical?r.top:r.left)
      const pillWidth = vertical ? Math.min(first.width, track.clientWidth || first.width) : first.width
      indicator.style.setProperty('--pill-width',pillWidth+'px')
      indicator.style.setProperty('--pill-height',first.height+'px')
      indicator.style.setProperty(vertical?'--pill-x':'--pill-y',vertical?Math.max(0, first.left)+'px':'0px')
      indicator.dataset.ready='true'
    }else{
      stops=boxes.map(r=>r.left-first.left)
    }
  }
  function paint() {
    indicator.style.setProperty(navigation ? (vertical?'--pill-y':'--pill-x') : '--segment-offset', current+'px')
  }
  function halt() {
    cancelAnimationFrame(frame)
    frame = 0
    previous = 0
  }
  // Exact solution of a critically damped spring. No frame-rate-dependent steps.
  function step(time) {
    const dt = Math.min(.048, Math.max(0,(time-previous)/1000))
    previous = time
    const w = 26, delta = current-goal, term = velocity + w*delta, decay = Math.exp(-w*dt)
    current = goal + (delta + term*dt)*decay
    velocity = (velocity - w*term*dt)*decay
    if (Math.abs(current-goal)<.07 && Math.abs(velocity)<2) {
      current=goal
      velocity=frame=0
    } else frame=requestAnimationFrame(step)
    paint()
  }
  function move(value, instant = false) {
    if (value===undefined) return
    // A quick release must stay within its slot, even at the ends.
    if((value-current)*velocity<=0) velocity=0
    else velocity=Math.sign(velocity)*Math.min(Math.abs(velocity),Math.abs(value-current)*24)
    goal = value
    if (instant || current===undefined || reduced.matches) {
      halt()
      current=goal
      velocity=0
      paint()
    } else if (!frame && (Math.abs(current-goal)>.01 || velocity)) {
      previous=performance.now()
      frame=requestAnimationFrame(step)
    }
  }
  function sync(instant = false) {
    if (gesture) return
    if (!items.length || instant) layout()
    if (!items.length) return
    const i = items.findIndex(el=>el.matches(selected))
    if (i>=0) move(stops[i],instant)
  }
  function preview(index) {
    if(navigation) items.forEach((el,i)=>el.classList.toggle('nav-preview',i===index))
  }
  function clear() {
    gesture=null
    delete track.dataset.dragging
    delete track.dataset.pressing
    preview(-1)
  }
  function cancel() {
    if(!gesture) return
    clear()
    sync()
  }
  const point = e=>vertical?e.clientY:e.clientX
  const closest = value=>stops.reduce((best,stop,i)=>Math.abs(value-stop)<Math.abs(value-stops[best])?i:best,0)
  on(track,'pointerdown',e=>{
    if(!e.isPrimary || e.button || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || gesture) return
    layout()
    const target=e.target.closest(item)
    const index=items.indexOf(target)
    if (index<0 || target.disabled) return
    ignoreClick=false
    const coordinate=point(e)
    const base=target.matches(selected) ? (current??stops[index]) : null
    gesture={id:e.pointerId,target,index,base,start:coordinate,cross:vertical?e.clientX:e.clientY,
      time:e.timeStamp,dragged:false}
    track.dataset.pressing='true'
    preview(index)
    if (!target.matches(selected)) move(stops[index])
    else {halt();velocity=0}
  })
  on(window,'pointermove',e=>{
    const g=gesture
    if (!g || e.pointerId!==g.id) return
    const coord=point(e), delta=coord-g.start
    if (!g.dragged) {
      const other=Math.abs((vertical?e.clientX:e.clientY)-g.cross)
      if(other>7 && other>Math.abs(delta)) {cancel();ignoreClick=true;return}
      if(Math.abs(delta)<5) return
      try {track.setPointerCapture(g.id)} catch {}
      g.dragged=true
      track.dataset.dragging='true'
      halt()
      if(g.base===null)g.base=current??stops[g.index]
    }
    const dt=Math.max(8,e.timeStamp-g.time)
    const next=Math.min(stops.at(-1),Math.max(stops[0],g.base+delta))
    velocity=.4*velocity + .6*(next-current)*1000/dt
    current=next
    g.time=e.timeStamp
    paint()
    preview(closest(current))
  })
  on(window,'pointerup',e=>{
    const g=gesture
    if (!g || e.pointerId!==g.id) return
    const index=g.dragged?closest(current):g.index
    if(e.timeStamp-g.time>48||!g.dragged) velocity=0
    const bounds=g.target.getBoundingClientRect()
    const outside=e.clientX<bounds.left-8 || e.clientX>bounds.right+8 || e.clientY<bounds.top-8 || e.clientY>bounds.bottom+8
    clear()
    if (g.dragged || outside) {
      ignoreClick=true
      if(g.dragged && !items[index].disabled && !items[index].matches(selected)) items[index].click()
      // Wait until React has committed the new selection.
      requestAnimationFrame(()=>sync())
    } else {
      // Native click handles focus, links and keyboard activation. Reconcile if cancelled.
      requestAnimationFrame(()=>sync())
    }
  })
  on(track,'click',e=>{
    if(ignoreClick && e.detail) {
      ignoreClick=false
      e.preventDefault()
      e.stopImmediatePropagation()
    }
  },true)
  // Touch input implicitly captures the child on press. Transferring capture
  // to the track sends a bubbling loss event from that child, not a cancelled drag.
  on(track,'lostpointercapture',e=>{
    if(e.target===track && gesture?.id===e.pointerId) cancel()
  })
  on(window,'pointercancel',e=>{
    if(gesture?.id===e.pointerId) cancel()
  })
  on(window,'blur',cancel)
  on(track,'dragstart',e=>e.preventDefault())
  on(track,'keydown',e=>{
    if (e.ctrlKey||e.metaKey||e.altKey) return
    layout()
    const i=items.indexOf(e.target.closest(item))
    if(i<0) return
    const target=({ArrowLeft:i-1,ArrowUp:i-1,ArrowRight:i+1,ArrowDown:i+1,Home:0,End:items.length-1})[e.key]
    if(target===undefined) return
    e.preventDefault()
    const next=items[(target+items.length)%items.length]
    if(!next.disabled) {next.focus({preventScroll:true}); if(!next.matches(selected)) next.click()}
  })
  const updated=new MutationObserver(()=>sync())
  updated.observe(track,{attributes:true,subtree:true,attributeFilter:['aria-current','aria-pressed']})
  let sizeKey=''
  const resized=new ResizeObserver(([{contentRect:r}])=>{
    const key=r.width+'x'+r.height
    if(key===sizeKey)return
    sizeKey=key
    if(gesture)clear()
    sync(true)
  })
  resized.observe(track)
  on(reduced,'change',()=>sync(true))
  sync(true)
  return ()=>{
    halt()
    controller.abort()
    updated.disconnect()
    resized.disconnect()
    delete track.dataset.motionBound
    delete track.dataset.pressing
    delete track.dataset.dragging
    delete track.dataset.traveling
    if (navigation) {
      delete indicator.dataset.ready
      indicator.style.removeProperty('--pill-width')
      indicator.style.removeProperty('--pill-height')
      indicator.style.removeProperty('--pill-x')
      indicator.style.removeProperty('--pill-y')
    } else {
      indicator.style.removeProperty('--segment-offset')
    }
  }
}
