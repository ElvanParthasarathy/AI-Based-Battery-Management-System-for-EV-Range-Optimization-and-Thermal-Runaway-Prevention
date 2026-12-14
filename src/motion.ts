import {useLayoutEffect, useRef, useState, type MouseEvent, type PointerEvent} from 'react'

// Keep a closing popup or connection mounted until its own transitions finish.
// Stop interaction immediately, even when the user opens a second control.
export function usePresence(open:boolean) {
  const ref = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    element.inert = !open
    if (open) {
      setMounted(true)
      return
    }
    let cancelled = false
    const transitions = element.getAnimations().map(animation => animation.finished)
    Promise.allSettled(transitions).then(() => {
      if (!cancelled) setMounted(false)
    })
    return () => { cancelled = true }
  }, [open])
  return [ref, open || mounted] as const
}

// Keyboard clicks originate at the center. Pointer presses start under the finger.
export function ripple(event:PointerEvent | MouseEvent) {
  if (event.button !== 0 || (event.type === 'click' && event.detail !== 0)) return
  if (!(event.target instanceof Element) || matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const control = event.target.closest<HTMLElement>('button, summary, .button, [role="option"], .workspace-nav a')
  if (!control || control.matches(':disabled, [aria-disabled=true], .preference-pill button, .m3-switch input')) return
  const rect = control.getBoundingClientRect()
  const keyboard = event.type === 'click'
  const x = keyboard ? rect.width / 2 : event.clientX - rect.left
  const y = keyboard ? rect.height / 2 : event.clientY - rect.top
  const radius = Math.hypot(Math.max(x, rect.width - x), Math.max(y, rect.height - y))
  const diameter = Math.max(24, Math.ceil(radius * 2))
  const wave = document.createElement('i')
  wave.className = 'press-wave'
  wave.setAttribute('aria-hidden','true')
  wave.style.left = `${x}px`
  wave.style.top = `${y}px`
  wave.style.width = `${diameter}px`
  wave.style.height = `${diameter}px`
  control.append(wave)
  const animation = wave.animate([
    {transform: 'translate(-50%, -50%) scale(0.06)', opacity: .22},
    {transform: 'translate(-50%, -50%) scale(1)', opacity: 0}
  ], {duration: 480, easing: 'cubic-bezier(.22,1,.36,1)'})
  animation.onfinish = animation.oncancel = () => wave.remove()
}
