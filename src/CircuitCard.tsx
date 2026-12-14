import React, { useRef, useState } from 'react'
import { Maximize2, Minus, Plus, X } from './Icons'

type CircuitCardProps = {
  className?: string
  title: React.ReactNode
  headerExtra?: React.ReactNode
  footer?: React.ReactNode
  dialogLabel?: string
  zoomInLabel?: string
  zoomOutLabel?: string
  fitLabel?: string
  expandLabel?: string
  closeLabel?: string
  svgRef?: React.RefObject<SVGSVGElement>
  ariaLabel?: string
  children: React.ReactNode
  onSvgClick?: (e: React.MouseEvent<SVGSVGElement>, closeExpand: () => void) => void
  onSvgKeyDown?: (e: React.KeyboardEvent<SVGSVGElement>, panBy: (dx: number, dy: number) => void) => void
  onSvgDragOver?: (e: React.DragEvent<SVGSVGElement>) => void
  onSvgDrop?: (e: React.DragEvent<SVGSVGElement>) => void
  onZoomChange?: (zoom: number) => void
}

export function CircuitCard({
  className = '',
  title,
  headerExtra,
  footer,
  dialogLabel = 'Circuit view',
  zoomInLabel = 'Zoom in',
  zoomOutLabel = 'Zoom out',
  fitLabel = 'Reset zoom',
  expandLabel = 'Expand circuit',
  closeLabel = 'Close',
  svgRef,
  ariaLabel,
  children,
  onSvgClick,
  onSvgKeyDown,
  onSvgDragOver,
  onSvgDrop,
  onZoomChange
}: CircuitCardProps) {
  const [zoom, setZoom] = useState(1)
  const [offset, pan] = useState({ x: 0, y: 0 })
  const [expanded, setExpanded] = useState(false)
  const frame = useRef<HTMLDialogElement>(null)
  const drag = useRef<{ pointer: number; x: number; y: number; ox: number; oy: number; scale: number; moved: boolean } | null>(null)
  const suppress = useRef(false)

  const limit = (value: number, max: number) => Math.min(max, Math.max(-max, value))
  const x = limit(offset.x, 540 * (1 - 1 / zoom))
  const y = limit(offset.y, 297 * (1 - 1 / zoom))

  const updateZoom = (z: number) => {
    const next = Math.max(1, Math.min(3, z))
    pan({ x: limit(x, 540 * (1 - 1 / next)), y: limit(y, 297 * (1 - 1 / next)) })
    setZoom(next)
    onZoomChange?.(next)
  }

  const fit = () => {
    setZoom(1)
    pan({ x: 0, y: 0 })
    onZoomChange?.(1)
  }

  React.useLayoutEffect(() => {
    if (expanded) frame.current?.showModal()
    else frame.current?.close()
  }, [expanded])

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 5) return
    if (!d.moved) {
      d.moved = true
      suppress.current = true
      e.currentTarget.setPointerCapture(e.pointerId)
    }
    pan({ x: d.ox - dx / d.scale, y: d.oy - dy / d.scale })
  }

  const toolbar = (
    <div className="panelhead">
      {!expanded ? (
        <>
          {title}
          {headerExtra}
        </>
      ) : (
        <h2 className="cat-title">{dialogLabel}</h2>
      )}
      <div className="row tight">
        <button type="button" className="icon" title={zoomOutLabel} disabled={zoom <= 1} aria-label={zoomOutLabel} onClick={() => updateZoom(zoom - 0.25)}>
          <Minus />
        </button>
        <button type="button" className="resetZoom fit-circuit" title={fitLabel} aria-label={fitLabel} onClick={fit}>
          {Math.round(zoom * 100)}%
        </button>
        <button type="button" className="icon" title={zoomInLabel} disabled={zoom >= 3} aria-label={zoomInLabel} onClick={() => updateZoom(zoom + 0.25)}>
          <Plus />
        </button>
        <button type="button" className="icon expand" title={expanded ? closeLabel : expandLabel} aria-label={expanded ? closeLabel : expandLabel} onClick={() => setExpanded(!expanded)}>
          {expanded ? <X /> : <Maximize2 />}
        </button>
      </div>
    </div>
  )

  const board = (
    <div className={'board' + (zoom > 1 ? ' zoomed' : '')}>
      <svg
        ref={svgRef}
        viewBox={[540 + x - 540 / zoom, 297 + y - 297 / zoom, 1080 / zoom, 594 / zoom].join(' ')}
        className="circuitSvg"
        tabIndex={zoom > 1 ? 0 : undefined}
        aria-label={ariaLabel}
        onDragOver={onSvgDragOver}
        onDrop={onSvgDrop}
        onPointerDown={e => {
          suppress.current = false
          if (!e.isPrimary || e.button || zoom === 1) return
          const target = e.target as Element
          if (target.closest('.module')) return
          const scale = e.currentTarget.getScreenCTM()?.a ?? 1
          drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, ox: x, oy: y, scale, moved: false }
        }}
        onPointerMove={move}
        onPointerUp={() => { drag.current = null }}
        onPointerCancel={() => { drag.current = null }}
        onClick={e => {
          const wasDragged = suppress.current && e.detail !== 0
          suppress.current = false
          if (wasDragged) return
          onSvgClick?.(e, () => setExpanded(false))
        }}
        onKeyDown={e => {
          const panBy = (dx: number, dy: number) => pan({ x: x + dx, y: y + dy })
          if (zoom > 1 && e.key.startsWith('Arrow') && !(e.target as Element).closest('.module')) {
            e.preventDefault()
            panBy(
              e.key === 'ArrowLeft' ? -40 : e.key === 'ArrowRight' ? 40 : 0,
              e.key === 'ArrowUp' ? -40 : e.key === 'ArrowDown' ? 40 : 0
            )
            return
          }
          onSvgKeyDown?.(e, panBy)
        }}
      >
        {children}
      </svg>
    </div>
  )

  return (
    <section className={'category-card static-card panel circuit ' + className}>
      {!expanded && (
        <>
          {toolbar}
          {board}
        </>
      )}
      {footer}
      {expanded && (
        <dialog className="circuit-dialog" aria-label={dialogLabel} ref={frame} onCancel={() => setExpanded(false)}>
          {toolbar}
          {board}
        </dialog>
      )}
    </section>
  )
}
