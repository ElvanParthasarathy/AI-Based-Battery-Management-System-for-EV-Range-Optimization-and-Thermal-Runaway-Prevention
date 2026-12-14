import React, { useEffect, useId, useRef, useState } from 'react'

export type M3SwitchProps = {
  checked: boolean
  onChange: (checked: boolean, event: React.ChangeEvent<HTMLInputElement>) => void
  label?: React.ReactNode
  disabled?: boolean
  className?: string
  id?: string
  ariaLabel?: string
}

/**
 * Material Design 3 Switch with hover/focus state-layer halo, press ripple,
 * and morphing thumb. Only the switch itself handles hover and click events.
 */
export function M3Switch({
  checked,
  onChange,
  label,
  disabled = false,
  className = '',
  id,
  ariaLabel
}: M3SwitchProps) {
  const autoId = useId()
  const inputId = id || autoId
  const labelId = `${inputId}-label`
  const [pressing, setPressing] = useState(false)
  const [pulse, setPulse] = useState(false)
  const timerRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current)
  }, [])

  const triggerPulse = () => {
    setPulse(false)
    window.requestAnimationFrame(() => setPulse(true))
    if (timerRef.current) window.clearTimeout(timerRef.current)
    timerRef.current = window.setTimeout(() => setPulse(false), 320)
  }

  const control = (
    <span
      className={'m3-switch' + (pressing ? ' is-pressed' : '') + (pulse ? ' is-pulsing' : '')}
      data-checked={checked || undefined}
      data-disabled={disabled || undefined}
      onPointerDown={() => !disabled && setPressing(true)}
      onPointerUp={() => setPressing(false)}
      onPointerCancel={() => setPressing(false)}
      onMouseLeave={() => setPressing(false)}
    >
      <input
        id={inputId}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        aria-label={label ? undefined : ariaLabel}
        aria-labelledby={label ? labelId : undefined}
        onChange={e => {
          triggerPulse()
          onChange(e.target.checked, e)
        }}
        onBlur={() => setPressing(false)}
      />
      <span className="m3-switch-track" aria-hidden="true">
        <span className="m3-switch-thumb-wrap">
          <span className="m3-switch-halo" />
          <span className="m3-switch-thumb" />
        </span>
      </span>
    </span>
  )

  if (!label) return control

  return (
    <div
      className={'m3-switch-row' + (className ? ' ' + className : '')}
      data-disabled={disabled || undefined}
    >
      <span id={labelId} className="m3-switch-label">{label}</span>
      {control}
    </div>
  )
}
