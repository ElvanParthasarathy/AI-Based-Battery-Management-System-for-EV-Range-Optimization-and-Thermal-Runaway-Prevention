import React from 'react'

type M3ProgressProps = {
  value?: number | null
  'aria-label'?: string
  className?: string
}

/** Material Design 3 Expressive linear progress indicator with crisp solid pill bars. */
export function M3Progress({ value = null, 'aria-label': ariaLabel, className = '' }: M3ProgressProps) {
  const determinate = typeof value === 'number' && Number.isFinite(value)
  const pct = determinate ? Math.max(0, Math.min(100, value)) : null

  return (
    <div
      role="progressbar"
      aria-label={ariaLabel}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct !== null ? Math.round(pct) : undefined}
      className={
        'm3-progress' +
        (pct === null ? ' is-indeterminate' : ' is-determinate') +
        (className ? ' ' + className : '')
      }
    >
      {pct !== null ? (
        <div className="m3-progress-track is-split">
          {pct > 0 && (
            <div
              className="m3-progress-active"
              style={{ width: `calc(${pct}% - ${pct < 100 ? 2 : 0}px)` }}
            />
          )}
          {pct < 100 && (
            <div
              className="m3-progress-inactive"
              style={{
                left: pct > 0 ? `calc(${pct}% + 4px)` : '0%',
                right: 0
              }}
            >
              {pct < 95 && <span className="m3-progress-stop" aria-hidden="true" />}
            </div>
          )}
        </div>
      ) : (
        <div className="m3-progress-track">
          <div className="m3-progress-bar primary" />
          <div className="m3-progress-bar secondary" />
        </div>
      )}
    </div>
  )
}
