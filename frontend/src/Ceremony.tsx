import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Gift, Maximize, Mic, Pause, Play, Sparkles } from 'lucide-react'
import { Link } from 'react-router'
import { CodeForm } from './Access'
import { api, ApiError, message, type EventInfo } from './api'
import { Atmosphere, Brand, Controls, playSound, useSettings } from './atmosphere'
import { celebrate } from './Reveal'

type Stage = 'waiting' | 'speech' | 'delivery' | 'finished'
type Action = 'next' | 'reveal' | 'complete'
type State = { stage: Stage; revision: number; giver: string | null; receiver: string | null; delivered: number; remaining: number; names: string[] }
const fictional = ['Estrela', 'Pinheiro', 'Canela', 'Floco']
const demoInitial: State = { stage: 'waiting', revision: 0, giver: null, receiver: null, delivered: 0, remaining: fictional.length, names: fictional }
const storageKey = 'natal-live-rehearsal-v1'

function loadDemo(): State {
  try { return JSON.parse(sessionStorage.getItem(storageKey) || 'null') || demoInitial }
  catch { return demoInitial }
}
function advanceDemo(state: State, action: Action): State {
  let next: State
  if (action === 'next') {
    const index = Math.floor(Math.random() * state.names.length)
    next = { ...state, stage: 'speech', giver: state.names[index],
      names: state.names.filter((_, i) => i !== index), remaining: state.remaining - 1 }
  } else if (action === 'reveal') {
    const index = fictional.indexOf(state.giver!)
    next = { ...state, stage: 'delivery', receiver: fictional[(index + 1) % fictional.length] }
  } else {
    next = { ...state, stage: state.remaining ? 'waiting' : 'finished', delivered: state.delivered + 1, giver: null, receiver: null }
  }
  next.revision++
  sessionStorage.setItem(storageKey, JSON.stringify(next))
  return next
}

export default function Ceremony({ rehearsal = false }: { rehearsal?: boolean }) {
  const settings = useSettings()
  const [state, setState] = useState<State | null>(() => rehearsal ? loadDemo() : null)
  const [eventInfo, setEventInfo] = useState<EventInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [animation, setAnimation] = useState<{ next: State; kind: Action; names: string[] } | null>(null)
  const [progress, setProgress] = useState(0)
  const [paused, setPaused] = useState(false)
  const [menu, setMenu] = useState(false)
  const [error, setError] = useState('')
  const lock = useRef(false)
  const elapsed = useRef(0)
  const keyboard = useRef<(event: KeyboardEvent) => void>(() => {})
  const stage = state?.stage
  const audible = settings.sound && (eventInfo?.audio ?? true)
  const load = async () => { setState(await api<State>('/ceremony/state')); setError('') }

  useEffect(() => {
    setAnimation(null); setError(''); setPaused(false); setMenu(false); lock.current = false
    if (rehearsal) { setState(loadDemo()); return }
    let active = true
    setState(null)
    void api<EventInfo>('/event/public').then(info => { if (active) setEventInfo(info) }).catch(() => {})
    void api<State>('/ceremony/state').then(next => { if (active) setState(next) }).catch(failure => {
      if (active && !(failure instanceof ApiError && failure.status === 401)) setError(message(failure))
    })
    return () => { active = false }
  }, [rehearsal])

  async function advance() {
    if (!state || stage === 'finished' || lock.current || menu) return
    const action: Action = stage === 'waiting' ? 'next' : stage === 'speech' ? 'reveal' : 'complete'
    lock.current = true
    setError('')
    setBusy(true)
    try {
      if (audible && action !== 'complete') playSound('drum')
      const next = rehearsal ? advanceDemo(state, action) : await api<State>('/ceremony/' + action, 'POST', { revision: state.revision })
      if (action === 'complete' || settings.gentle) {
        setState(next)
        if (action === 'reveal' || next.stage === 'finished') {
          if (audible) playSound('reveal')
          void celebrate(settings.gentle, next.stage === 'finished')
        }
        lock.current = false
      } else {
        elapsed.current = 0
        setProgress(0)
        setPaused(false)
        setAnimation({ next, names: state.names, kind: action })
      }
    } catch (failure) {
      setError(message(failure))
      if (failure instanceof ApiError && failure.status === 409 && !rehearsal) {
        try { setState(await api<State>('/ceremony/state')) } catch { /* Mantém o aviso e a tela atual. */ }
      }
      lock.current = false
    } finally { setBusy(false) }
  }

  useEffect(() => {
    if (!animation || paused) return
    let frame = 0
    let previous = performance.now()
    const duration = animation.kind === 'next' ? 2300 : 1800
    const tick = (now: number) => {
      if (!document.hidden) elapsed.current += Math.min(45, now - previous)
      previous = now
      if (elapsed.current < duration) {
        setProgress(elapsed.current / duration)
        frame = requestAnimationFrame(tick)
      } else {
        setAnimation(null)
        setState(animation.next)
        lock.current = false
        if (audible) playSound(animation.kind === 'reveal' ? 'reveal' : 'chime')
        if (animation.kind === 'reveal') void celebrate(settings.gentle)
      }
    }
    frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [animation, paused, audible, settings.gentle])

  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen()
      else if (document.documentElement.requestFullscreen) await document.documentElement.requestFullscreen()
      else setError('A tela cheia não está disponível neste navegador.')
    } catch { setError('A tela cheia não pôde ser ativada.') }
  }

  keyboard.current = event => {
    const key = event.key.toLowerCase()
    if (key === 'enter' && event.repeat) { event.preventDefault(); return }
    const target = event.target as HTMLElement | null
    if (!state || event.repeat || target?.closest('input,textarea')) return
    if (key === 'enter' && !menu && !target?.closest('a,[aria-expanded]')) {
      event.preventDefault()
      void advance()
    } else if (key === ' ' && animation && !target?.closest('a,[aria-expanded]')) {
      event.preventDefault()
      setPaused(value => !value)
    } else if (key === 'f') {
      event.preventDefault()
      void fullscreen()
    } else if (key === 'm' && (rehearsal || eventInfo?.audio !== false)) {
      event.preventDefault()
      settings.toggleSound()
    } else if (key === 'escape') {
      event.preventDefault()
      setMenu(value => !value)
    }
  }
  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyboard.current(event)
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
  const roulette = animation?.kind === 'next' ? animation.names[Math.min(animation.names.length - 1,
    Math.floor((1 - (1 - progress) ** 2) * 24) % animation.names.length)] || animation.next.giver : null

  return <div className="live">
    <Atmosphere gentle={settings.gentle} />
    <header className="live-header"><Brand /><div className="controls"><Controls settings={settings} audio={rehearsal || eventInfo?.audio !== false} />
      <button className="icon-button" aria-label="Tela cheia" onClick={() => void fullscreen()}><Maximize size={19} /></button>
    </div></header>
    {!state ? <main className="live-access"><p className="eyebrow">NATAL EM FAMÍLIA</p><h1>Amigo Secreto <em>Live</em></h1>
      <CodeForm live onSuccess={load} />
      <Link to="/live/ensaio" className="text-button">Abrir modo de ensaio <ArrowRight size={17} /></Link>
      {error && <p role="alert" className="error">{error}</p>}
    </main> : <>
      <main className={'live-stage ' + (animation ? 'live-animated' : 'live-' + stage)}>
        <p className="eyebrow live-event"><Sparkles size={18} /> {rehearsal ? 'ENSAIO · DADOS FICTÍCIOS' :
          (eventInfo?.name || 'Amigo Secreto da Família') + ' ' + (eventInfo?.year || 2026)} <Sparkles size={18} /></p>
        {animation?.kind === 'next' ? <><p className="live-subtitle">Quem vai entregar o presente?</p><h1 className="roulette" aria-live="off">{roulette}</h1></> :
          animation?.kind === 'reveal' ? <><Gift className="live-icon pulse" /><h1>E o amigo<br />secreto é...</h1></> :
          stage === 'waiting' ? <><p className="live-subtitle">A entrega dos presentes</p><h1>Quem será<br />o <em>próximo?</em></h1></> :
          stage === 'speech' ? <><p className="live-subtitle">Quem vai entregar o presente é…</p><h1>{state.giver}!</h1><p className="live-subtitle"><Mic size={24} /> O microfone é seu!</p></> :
          stage === 'delivery' ? <><p className="live-subtitle">E o amigo secreto é…</p><h1>{state.receiver}!</h1>
            <p className="live-subtitle">{state.giver} <ArrowRight size={24} /> {state.receiver}</p><p>Hora de entregar o presente!</p></> :
          <><h1>Feliz <em>Natal!</em></h1><p className="live-subtitle">Todos os presentes foram entregues!</p><p>Obrigado por celebrar em família.</p></>}
        {error && <p role="alert" className="error">{error}</p>}
      </main>
      <footer className="live-footer"><span>{state.delivered} {state.delivered === 1 ? 'presente entregue' : 'presentes entregues'}</span>
        {stage !== 'finished' && <button className="primary" disabled={busy || !!animation || menu} onClick={() => void advance()}>
          {stage === 'waiting' ? 'Sortear próxima pessoa' : stage === 'speech' ? 'Revelar amigo secreto' : 'Registrar entrega'} <kbd>Enter</kbd>
        </button>}
        <div className="controls">
          <button className="icon-button" aria-label={paused ? 'Retomar' : 'Pausar'} disabled={!animation} onClick={() => setPaused(value => !value)}>{paused ? <Play size={19} /> : <Pause size={19} />}</button>
          <button className="secondary" aria-expanded={menu} onClick={() => setMenu(value => !value)}>Menu</button>
        </div>
      </footer>
      {menu && <aside className="live-menu" aria-label="Menu da cerimônia">
        <p>Enter avança · Espaço pausa · F alterna tela cheia · M alterna som</p>
        {rehearsal ? <><button className="secondary" onClick={() => { sessionStorage.removeItem(storageKey); setState(demoInitial); setAnimation(null); lock.current = false; setMenu(false) }}>Reiniciar ensaio</button><Link to="/live">Voltar à cerimônia</Link></> :
          <button className="secondary" onClick={() => void api('/auth/logout', 'POST').then(() => { setState(null); setAnimation(null); lock.current = false; setMenu(false) }).catch(failure => setError(message(failure)))}>Sair da cerimônia</button>}
      </aside>}
    </>}
  </div>
}
