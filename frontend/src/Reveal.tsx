import { useEffect, useRef, useState } from 'react'
import { Gift, Sparkles } from 'lucide-react'
import gsap from 'gsap'
import { message, type Result } from './api'
import { playSound, type Settings } from './atmosphere'

export async function celebrate(gentle: boolean, finale = false) {
  if (gentle || document.hidden) return
  try {
    const { default: confetti } = await import('canvas-confetti')
    void confetti({ particleCount: 95, spread: 106, startVelocity: 34, origin: { y: 0.56 },
      colors: ['#f4ce7a', '#fff4e0', '#e5727f', '#61ad8a'], disableForReducedMotion: true })
    if (finale) {
      void confetti({ particleCount: 65, angle: 54, spread: 70, origin: { x: .12, y: .66 }, disableForReducedMotion: true })
      void confetti({ particleCount: 65, angle: 126, spread: 70, origin: { x: .88, y: .66 }, disableForReducedMotion: true })
    }
  } catch { /* A celebração visual é opcional. */ }
}

export default function Reveal({ settings, sound, onReveal, onContinue, onSkip, onLock }: {
  settings: Settings; sound: boolean; onReveal: () => Promise<Result>; onContinue: () => void
  onSkip?: () => Promise<void>; onLock: (locked: boolean) => void
}) {
  const scope = useRef<HTMLDivElement>(null)
  const timeline = useRef<gsap.core.Timeline | null>(null)
  const awaitingResult = useRef(false)
  const mounted = useRef(true)
  const lock = useRef(false)
  const [working, setWorking] = useState(false)
  const [result, setResult] = useState<Result | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { onLock(working); return () => onLock(false) }, [working, onLock])
  useEffect(() => {
    mounted.current = true
    const visibility = () => timeline.current?.paused(document.hidden || awaitingResult.current)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      mounted.current = false
      timeline.current?.revert()
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [])
  async function openGift() {
    if (lock.current) return
    lock.current = true
    setWorking(true)
    setError('')
    if (sound) playSound('drum')
    const animation = timeline.current = settings.gentle ? null : gsap.timeline({ paused: true })
    const ready = !animation ? Promise.resolve() : new Promise<void>(resolve => {
      const gift = scope.current!.querySelector('.gift')
      const halo = scope.current!.querySelector('.reveal-halo')
      animation.fromTo(gift, { y: 0, rotation: 0 }, { y: -28, duration: .65, ease: 'power2.out' })
        .fromTo(halo, { opacity: .1, scale: .7 }, { opacity: .8, scale: 1.05, duration: .7 }, 0)
        .to(gift, { rotation: 4, duration: .11, yoyo: true, repeat: 5 })
        .addPause('+=0', () => {
          awaitingResult.current = true
          resolve()
        })
    })
    const opened = !animation ? Promise.resolve() : new Promise<void>(resolve => {
      animation.to(scope.current!.querySelector('.gift-bow'), { x: 35, rotation: 27, opacity: 0, duration: .26 })
        .to(scope.current!.querySelector('.gift-lid'), { y: -80, rotation: -25, opacity: 0, duration: .54, ease: 'power3.out' }, '<')
        .to(scope.current!.querySelector('.reveal-halo'), { scale: 1.5, opacity: 1, duration: .55 }, '<')
        .eventCallback('onComplete', resolve)
    })
    try {
      animation?.paused(document.hidden)
      await ready
      if (!mounted.current) return
      const value = await onReveal()
      if (!mounted.current) return
      awaitingResult.current = false
      animation?.paused(document.hidden)
      await opened
      if (!mounted.current) return
      setResult(value)
      if (sound) playSound('reveal')
      void celebrate(settings.gentle)
    } catch (failure) {
      if (mounted.current) { animation?.revert(); setError(message(failure)) }
    } finally {
      awaitingResult.current = false
      lock.current = false
      if (mounted.current) setWorking(false)
    }
  }
  return <div className="reveal" ref={scope}>
    <div className="reveal-halo" aria-hidden="true" />
    {result ? <div className="reveal-name" role="status">
      <Sparkles size={38} /><p className="eyebrow">SEU AMIGO SECRETO É...</p>
      <h1>{result.name}!</h1>
      <button type="button" className="primary" onClick={onContinue}>Ver o pedido de presente <Gift size={21} /></button>
    </div> : <>
      <p className="eyebrow">O GRANDE MOMENTO</p>
      <h1>Quem será?</h1>
      <div className="gift-scene" aria-hidden="true"><div className="gift">
        <div className="gift-body" /><div className="gift-lid" /><div className="gift-bow"><i /><i /></div>
      </div></div>
      <button type="button" className="primary" disabled={working} onClick={() => void openGift()}>
        <Gift size={22} /> {working ? 'Abrindo o presente…' : 'Abrir meu presente'}
      </button>
      {onSkip && <button type="button" className="text-button" disabled={working} onClick={() => void onSkip()}>Pular para o resultado</button>}
      {error && <p className="error" role="alert">{error}</p>}
    </>}
  </div>
}
