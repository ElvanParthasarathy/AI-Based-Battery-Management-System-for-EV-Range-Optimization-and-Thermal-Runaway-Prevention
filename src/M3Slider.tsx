import React, { useState } from 'react'

type M3SliderProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'min' | 'max' | 'step'> & {
  value: number
  min?: number
  max?: number
  step?: number
}

/** Slim Material Design 3 Expressive split-track slider with circular handle. */
export function M3Slider({
  value,
  min = 0,
  max = 100,
  step = 1,
  className = '',
  onPointerDown,
  onPointerUp,
  onPointerCancel,
  onLostPointerCapture,
  style,
  ...rest
}: M3SliderProps) {
  const [dragging, setDragging] = useState(false)
  const span = Math.max(1e-6, max - min)
  const ratio = Math.max(0, Math.min(1, (value - min) / span))
  const pct = ratio * 100
  const gapOffset = 12
  const thumbShift = 9 - 18 * ratio
  const thumbLeft = `calc(${pct}% + ${thumbShift}px)`

  return (
    <div
      className={'m3-slider' + (dragging ? ' is-active' : '') + (className ? ' ' + className : '')}
      style={{ '--ratio': ratio, '--pct': `${pct}%`, '--gap-offset': `${gapOffset}px`, ...style } as React.CSSProperties}
    >
      <div className="m3-slider-track">
        {pct > 4 && (
          <div
            className="m3-slider-active"
            style={{
              left: 0,
              right: `calc(${100 - pct}% + ${gapOffset - thumbShift}px)`,
              borderRadius: '999px 2px 2px 999px'
            }}
          />
        )}
        {pct < 96 && (
          <div
            className="m3-slider-inactive"
            style={{
              left: `calc(${pct}% + ${thumbShift + gapOffset}px)`,
              right: 0,
              borderRadius: '2px 999px 999px 2px'
            }}
          >
            {pct < 93 && <span className="m3-slider-stop" aria-hidden="true" />}
          </div>
        )}
        <div className="m3-slider-handle-wrap" style={{ left: thumbLeft }} aria-hidden="true">
          <div className="m3-slider-thumb" />
        </div>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        {...rest}
        onPointerDown={e => {
          if (e.isPrimary && e.button === 0) setDragging(true)
          onPointerDown?.(e)
        }}
        onPointerUp={e => {
          if (e.isPrimary) setDragging(false)
          onPointerUp?.(e)
        }}
        onPointerCancel={e => {
          setDragging(false)
          onPointerCancel?.(e)
        }}
        onLostPointerCapture={e => {
          setDragging(false)
          onLostPointerCapture?.(e)
        }}
      />
    </div>
  )
}
