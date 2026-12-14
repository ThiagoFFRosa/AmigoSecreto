import { useEffect, useState, type CSSProperties } from 'react'
import { Sparkles, Volume2, VolumeX, WandSparkles } from 'lucide-react'

export function useSettings() {
  const [sound, setSound] = useState(() => localStorage.getItem('natal-sound') === 'on')
  const [gentle, setGentle] = useState(() => localStorage.getItem('natal-motion') === 'gentle')
  const [system, setSystem] = useState(() => matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const media = matchMedia('(prefers-reduced-motion: reduce)')
    const update = () => setSystem(media.matches)
    media.addEventListener('change', update)
    const visibility = () => document.documentElement.toggleAttribute('data-hidden', document.hidden)
    document.addEventListener('visibilitychange', visibility)
    return () => { media.removeEventListener('change', update); document.removeEventListener('visibilitychange', visibility) }
  }, [])
  useEffect(() => { localStorage.setItem('natal-sound', sound ? 'on' : 'off') }, [sound])
  useEffect(() => {
    localStorage.setItem('natal-motion', gentle ? 'gentle' : 'full')
    document.documentElement.toggleAttribute('data-gentle', gentle || system)
  }, [gentle, system])
  return {
    sound, gentle: gentle || system, system,
    toggleGentle: () => setGentle(value => !value),
    toggleSound: () => { if (!sound) playSound('chime'); setSound(value => !value) },
  }
}
export type Settings = ReturnType<typeof useSettings>
let audioContext: AudioContext | undefined

export function playSound(kind: 'chime' | 'reveal' | 'drum') {
  const Context = window.AudioContext || (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Context || document.hidden) return
  try {
    audioContext ||= new Context()
    const ctx = audioContext
    void ctx.resume().catch(() => {})
    const notes = kind === 'reveal' ? [392, 523, 659, 784, 1047] : kind === 'drum' ? [120, 110, 96, 80] : [659, 880]
    notes.forEach((frequency, index) => {
      const start = ctx.currentTime + index * 0.08
      const oscillator = ctx.createOscillator()
      const gain = ctx.createGain()
      oscillator.type = kind === 'drum' ? 'triangle' : 'sine'
      oscillator.frequency.value = frequency
      gain.gain.setValueAtTime(0.001, start)
      gain.gain.exponentialRampToValueAtTime(0.085, start + 0.017)
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24)
      oscillator.connect(gain).connect(ctx.destination)
      oscillator.start(start)
      oscillator.stop(start + 0.25)
    })
  } catch { /* Sons são opcionais. */ }
}

export function Atmosphere({ gentle = false }: { gentle?: boolean }) {
  return <div className="atmosphere" aria-hidden="true">{Array.from({ length: gentle ? 8 : 24 }, (_, index) =>
    <i key={index} style={{
      '--x': ((index * 37 + 11) % 100) + '%', '--y': ((index * 59 + 3) % 100) + '%',
      '--delay': '-' + index * 0.64 + 's', '--size': (index % 6 === 0 ? 5 : 2) + 'px',
    } as CSSProperties} />
  )}</div>
}

export function Controls({ settings, audio = true }: { settings: Settings; audio?: boolean }) {
  return <div className="controls">
    {!settings.system && <button type="button" className="icon-button" title="Reduzir animações" aria-label="Reduzir animações" aria-pressed={settings.gentle} onClick={settings.toggleGentle}><WandSparkles size={18} /></button>}
    {audio && <button type="button" className="icon-button" title={settings.sound ? 'Desativar som' : 'Ativar som'} aria-label={settings.sound ? 'Desativar som' : 'Ativar som'} aria-pressed={settings.sound} onClick={settings.toggleSound}>
      {settings.sound ? <Volume2 size={18} /> : <VolumeX size={18} />}
    </button>}
  </div>
}

export function Brand() {
  return <a href="/" className="brand"><Sparkles size={25} /><span>Amigo <strong>Secreto</strong></span></a>
}
