import { useEffect, useState } from 'react'
import { AlarmClock, Pause, Play, RotateCcw, Timer, X } from 'lucide-react'
import { local, persist } from './common'
import type { Step } from './recipes'
type Alarm = { name: string; remaining: number; end: number }
type Alarms = Record<string, Alarm>
let audio: AudioContext | undefined
function ring(name: string) {
  const ctx = audio
  if (ctx)
    for (const [i, tone] of [660, 880, 1100].entries()) {
      const t = ctx.currentTime + i * 0.2
      const osc = ctx.createOscillator(),
        gain = ctx.createGain()
      osc.frequency.value = tone
      gain.gain.setValueAtTime(0.13, t)
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.55)
      osc.connect(gain).connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.6)
    }
  if ('speechSynthesis' in window) {
    const text = new SpeechSynthesisUtterance(name + '. Время вышло.')
    text.lang = 'ru-RU'
    setTimeout(() => window.speechSynthesis.speak(text), 850)
  }
}
function clock(ms: number) {
  const s = Math.ceil(Math.max(0, ms) / 1000)
  return [Math.floor(s / 60), s % 60].map((n) => String(n).padStart(2, '0')).join(':')
}
export function useTimers() {
  const [alarms, set] = useState<Alarms>(() => local('timers', {}))
  const [time, tick] = useState(Date.now)
  const [done, finish] = useState<string[]>([])
  useEffect(() => {
    persist('timers', alarms)
    if (!Object.values(alarms).some((a) => a.end)) return
    const interval = setInterval(() => {
      const now = Date.now()
      tick(now)
      const next = { ...alarms }
      const ready = Object.entries(alarms).filter(([, v]) => v.end && v.end <= now)
      if (!ready.length) return
      for (const [k, v] of ready) {
        delete next[k]
        ring(v.name)
      }
      finish((prev) => [...prev, ...ready.map(([, v]) => v.name)])
      set(next)
    }, 300)
    return () => clearInterval(interval)
  }, [alarms])
  function toggle(key: string, step: Step, reset = false) {
    try {
      audio ??= new AudioContext()
      void audio.resume()
    } catch {
      /* the visual alert remains available */
    }
    const a = alarms[key],
      next = { ...alarms },
      now = Date.now()
    const remaining = a?.end ? Math.max(1, a.end - now) : a?.remaining || step.minutes! * 60000
    next[key] = { remaining, end: a?.end ? 0 : now + remaining, name: step.timer || step.title }
    if (reset) delete next[key]
    tick(now)
    set(next)
  }
  function timer(key: string, step: Step) {
    const a = alarms[key]
    if (!step.minutes) return null
    return (
      <div className="timerLine">
        <button className={'timer ' + (a ? 'running' : '')} onClick={() => toggle(key, step)}>
          {a?.end ? <Pause /> : a ? <Play /> : <Timer />}
          {a ? clock(a.end ? a.end - time : a.remaining) : step.minutes + ' мин'}
          {!a && <Play className="tiny" fill="currentColor" />}
        </button>
        {a && (
          <button className="icon" aria-label="Сбросить таймер" onClick={() => toggle(key, step, true)}>
            <RotateCcw size={17} />
          </button>
        )}
      </div>
    )
  }
  const alert = done.length > 0 && (
    <button className="alarm" role="alert" onClick={() => finish([])}>
      <AlarmClock />
      {done.join(', ')}. Время вышло!
      <X />
    </button>
  )
  return { timer, alert, alarms }
}
