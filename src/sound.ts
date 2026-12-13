// Synthesized bench audio for motors, piezo buzzer, and mechanical switches.
export class BenchSound {
  private ctx: AudioContext | null = null
  private enabled: boolean
  private motorGain: GainNode | null = null
  private motorOscA: OscillatorNode | null = null
  private motorOscB: OscillatorNode | null = null
  private motorFilter: BiquadFilterNode | null = null
  private buzzGain: GainNode | null = null
  private buzzOsc: OscillatorNode | null = null
  private unlocked = false

  constructor() {
    try {
      this.enabled = localStorage.getItem('bms-sound') !== '0'
    } catch {
      this.enabled = true
    }
  }

  isEnabled(): boolean {
    return this.enabled
  }

  setEnabled(next: boolean) {
    this.enabled = next
    try {
      localStorage.setItem('bms-sound', next ? '1' : '0')
    } catch {}
    if (!next) {
      this.silence()
    } else {
      this.unlock()
    }
  }

  unlock() {
    if (!this.enabled || typeof window === 'undefined') return
    const AC = window.AudioContext || (window as any).webkitAudioContext
    if (!AC) return
    if (!this.ctx) {
      try {
        this.ctx = new AC()
        const ctx = this.ctx

        // Dual DC geared-motor hum oscillators routed through a warm lowpass filter.
        this.motorFilter = ctx.createBiquadFilter()
        this.motorFilter.type = 'lowpass'
        this.motorFilter.frequency.value = 340
        this.motorFilter.Q.value = 1.4

        this.motorGain = ctx.createGain()
        this.motorGain.gain.value = 0

        this.motorOscA = ctx.createOscillator()
        this.motorOscA.type = 'sawtooth'
        this.motorOscA.frequency.value = 78

        this.motorOscB = ctx.createOscillator()
        this.motorOscB.type = 'triangle'
        this.motorOscB.frequency.value = 156

        this.motorOscA.connect(this.motorFilter)
        this.motorOscB.connect(this.motorFilter)
        this.motorFilter.connect(this.motorGain)
        this.motorGain.connect(ctx.destination)

        // Piezo buzzer oscillator (active only during unmuted FAULT + connected alarm net).
        this.buzzOsc = ctx.createOscillator()
        this.buzzOsc.type = 'square'
        this.buzzOsc.frequency.value = 2400

        const buzzFilter = ctx.createBiquadFilter()
        buzzFilter.type = 'bandpass'
        buzzFilter.frequency.value = 2400
        buzzFilter.Q.value = 2.2

        this.buzzGain = ctx.createGain()
        this.buzzGain.gain.value = 0

        this.buzzOsc.connect(buzzFilter)
        buzzFilter.connect(this.buzzGain)
        this.buzzGain.connect(ctx.destination)

        this.motorOscA.start()
        this.motorOscB.start()
        this.buzzOsc.start()
        this.unlocked = true
      } catch {
        this.ctx = null
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {})
    }
  }

  playClick(heavy = false) {
    if (!this.enabled) return
    this.unlock()
    const ctx = this.ctx
    if (!ctx || ctx.state !== 'running') return
    try {
      const now = ctx.currentTime
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(heavy ? 540 : 780, now)
      osc.frequency.exponentialRampToValueAtTime(heavy ? 180 : 280, now + 0.025)
      gain.gain.setValueAtTime(heavy ? 0.06 : 0.035, now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.028)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.03)
    } catch {}
  }

  update(params: {
    motorA: boolean
    motorB: boolean
    load: number
    fault: boolean
    alarmConnected: boolean
    paused: boolean
    speed: number
  }) {
    if (!this.enabled || !this.unlocked || !this.ctx || this.ctx.state !== 'running') {
      if (!this.enabled) this.silence()
      return
    }
    const ctx = this.ctx
    const now = ctx.currentTime

    // Motor sound scales smoothly with active channels and drag load.
    const activeCount = (params.motorA ? 1 : 0) + (params.motorB ? 1 : 0)
    if (!params.paused && activeCount > 0) {
      const loadFactor = Math.max(0, Math.min(1, (params.load ?? 50) / 100))
      const baseHz = 66 + loadFactor * 42 + (activeCount === 2 ? 12 : 0) + (params.speed > 1 ? 14 : 0)
      const level = activeCount === 2 ? 0.042 : 0.026
      this.motorOscA?.frequency.setTargetAtTime(baseHz, now, 0.08)
      this.motorOscB?.frequency.setTargetAtTime(baseHz * 2.02, now, 0.08)
      this.motorFilter?.frequency.setTargetAtTime(260 + loadFactor * 260, now, 0.08)
      this.motorGain?.gain.setTargetAtTime(level, now, 0.06)
    } else {
      this.motorGain?.gain.setTargetAtTime(0, now, 0.04)
    }

    // Piezo buzzer pulses (~2 Hz) when FAULT is latched and buzzer wire is connected.
    if (!params.paused && params.fault && params.alarmConnected) {
      const pulseOn = Math.floor(performance.now() / 280) % 2 === 0
      this.buzzGain?.gain.setTargetAtTime(pulseOn ? 0.032 : 0, now, 0.012)
    } else {
      this.buzzGain?.gain.setTargetAtTime(0, now, 0.015)
    }
  }

  silence() {
    if (!this.ctx) return
    const now = this.ctx.currentTime
    try {
      this.motorGain?.gain.setTargetAtTime(0, now, 0.025)
      this.buzzGain?.gain.setTargetAtTime(0, now, 0.015)
    } catch {}
  }

  dispose() {
    this.silence()
    try {
      void this.ctx?.close()
    } catch {}
    this.ctx = null
    this.unlocked = false
  }
}
