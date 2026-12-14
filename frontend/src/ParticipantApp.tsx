import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'motion/react'
import { ArrowRight, Check, Gift, LogOut, PenLine, RotateCcw, Sparkles } from 'lucide-react'
import { Access } from './Access'
import { api, ApiError, mediaUrl, message, type EventInfo, type Me, type Result, type Wish } from './api'
import { playSound, useSettings } from './atmosphere'
import { AudioPlayer, WishImage } from './media'
import { StoryCard, type StoryTheme } from './StoryCard'

const WishEditor = lazy(() => import('./WishEditor'))
const Reveal = lazy(() => import('./Reveal'))
const BlurText = lazy(() => import('./react-bits/BlurText'))
const GradientText = lazy(() => import('./react-bits/GradientText'))
const currency = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 })
const titles = ['Boas-vindas', 'Sobre você', 'O presente', 'Seu pedido', 'Tudo pronto', 'A revelação', 'Seu amigo secreto']
const themes: StoryTheme[] = ['welcome', 'intro', 'budget', 'wish', 'thanks', 'reveal', 'result']

function useParticipantViewport() {
  useEffect(() => {
    const viewport = window.visualViewport
    if (!viewport) return
    const root = document.documentElement
    let frame = 0
    function resize() {
      if (!viewport) return
      const keyboardOpen = viewport.scale === 1 && window.innerHeight - viewport.height > 80
      if (keyboardOpen) root.style.setProperty('--participant-viewport', viewport.height + 'px')
      else root.style.removeProperty('--participant-viewport')
      cancelAnimationFrame(frame)
      if (keyboardOpen) {
        frame = requestAnimationFrame(() => {
          const field = document.activeElement
          if (!(field instanceof HTMLElement) || !field.matches('input, textarea')) return
          const scrollArea = field.closest('.story-card-content')
          if (!scrollArea) return
          const bounds = scrollArea.getBoundingClientRect()
          const fieldBounds = field.getBoundingClientRect()
          if (fieldBounds.bottom > bounds.bottom - 12) scrollArea.scrollTop += fieldBounds.bottom - bounds.bottom + 12
          else if (fieldBounds.top < bounds.top + 12) scrollArea.scrollTop -= bounds.top - fieldBounds.top + 12
        })
      }
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => {
      cancelAnimationFrame(frame)
      viewport.removeEventListener('resize', resize)
      root.style.removeProperty('--participant-viewport')
    }
  }, [])
}

function Countdown({ date }: { date: string | null }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    if (!date) return
    const timer = window.setInterval(() => { if (!document.hidden) setNow(Date.now()) }, 1000)
    return () => window.clearInterval(timer)
  }, [date])
  if (!date) return <p className="scene-copy">O Natal está chegando e tem surpresa a caminho.</p>
  const seconds = Math.max(0, Math.floor((new Date(date).getTime() - now) / 1000))
  if (!seconds) return <p className="scene-copy">Chegou a hora de celebrar em família!</p>
  const units = [
    [Math.floor(seconds / 86400), 'dias'], [Math.floor(seconds / 3600) % 24, 'horas'],
    [Math.floor(seconds / 60) % 60, 'min'], [seconds % 60, 'seg'],
  ]
  return <><p className="scene-copy">Nosso amigo secreto está chegando em</p><div className="countdown">
    {units.map(([value, label]) => <div key={label}><strong>{String(value).padStart(2, '0')}</strong><span>{label}</span></div>)}
  </div></>
}

function WishDisplay({ result }: { result: Result }) {
  const wish = result.wish
  return <section className="wish-note" aria-label="Pedido do amigo secreto">
    <Gift className="note-icon" size={26} aria-hidden="true" /><h2>O presente de {result.name}</h2>
    {wish.status === 'PENDING' && <p>{result.name} ainda está pensando no que gostaria de ganhar. Passe por aqui mais tarde para conferir!</p>}
    {wish.status === 'SURPRISE' && <p>{result.name} decidiu confiar no seu bom gosto. Surpreenda com um presente especial!</p>}
    {wish.text && <p className="wish-text">{wish.text.split(/(https?:\/\/[^\s]+)/g).map((part, index) =>
      /^https?:\/\//.test(part) ? <a href={part} key={index} target="_blank" rel="noopener noreferrer">{part}</a> : part
    )}</p>}
    <div className="gallery">{wish.media.filter(item => item.kind === 'image').map(item => <WishImage key={item.id} source={mediaUrl(item.id)} expand />)}</div>
    {wish.media.filter(item => item.kind === 'audio').map(item => <AudioPlayer key={item.id} source={mediaUrl(item.id)} duration={item.duration || 0} />)}
  </section>
}

export function ParticipantApp() {
  const settings = useSettings()
  useParticipantViewport()
  const [event, setEvent] = useState<EventInfo | null>(null)
  const [person, setPerson] = useState<Me | null>(null)
  const [started, setStarted] = useState(false)
  const [error, setError] = useState('')
  const [slide, setSlide] = useState(0)
  const [wish, setWish] = useState<Wish | null>(null)
  const [result, setResult] = useState<Result | null>(null)
  const [replay, setReplay] = useState(false)
  const [editing, setEditing] = useState(false)
  const [locked, setLocked] = useState(false)
  const [notice, setNotice] = useState<{ text: string } | null>(null)
  const [leaving, setLeaving] = useState(false)
  const [moving, setMoving] = useState(false)
  const moveLock = useRef(false)
  const gesture = useRef<{ x: number; y: number } | null>(null)
  const focusScene = useCallback((node: HTMLElement | null) => {
    if (!node) return
    node.focus({ preventScroll: true })
    window.scrollTo({ top: 0 })
  }, [])

  const load = useCallback(async () => {
    const info = await api<EventInfo>('/event/public')
    setEvent(info)
    try {
      const me = await api<Me>('/me')
      const saved = await api<Wish>('/me/wish')
      const previous = me.revealed ? await api<Result>('/me/assignment') : null
      setWish(saved); setPerson(me); setResult(previous)
      setSlide(previous ? 6 : me.step)
    } catch (failure) {
      if (!(failure instanceof ApiError && failure.status === 401)) throw failure
      setPerson(null); setWish(null); setResult(null); setSlide(0)
    }
    setError('')
    setStarted(true)
  }, [])

  useEffect(() => { void load().catch(failure => { setError(message(failure)); setStarted(true) }) }, [load])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 3300)
    return () => window.clearTimeout(timer)
  }, [notice])
  useEffect(() => {
    if (!person || slide !== 6 || editing) return
    let current = true
    const refresh = () => {
      if (document.hidden) return
      void api<Result>('/me/assignment').then(next => { if (current) setResult(next) }).catch(failure => {
        if (current && failure instanceof ApiError && failure.status === 401) setError(message(failure))
      })
    }
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 15000)
    return () => {
      current = false
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('focus', refresh)
      window.clearInterval(timer)
    }
  }, [person, slide, editing])

  async function logout() {
    setLeaving(true)
    try {
      await api('/auth/logout', 'POST')
      setPerson(null); setWish(null); setResult(null); setSlide(0); setReplay(false); setEditing(false); setError(''); setNotice(null)
    } catch (failure) { setError(message(failure)) }
    finally { setLeaving(false) }
  }
  async function move(next: number, remember = true) {
    if (moveLock.current) return
    setError('')
    moveLock.current = true
    setMoving(true)
    try {
      if (remember && !replay && person && !person.revealed && next > slide && next <= 5) {
        await api('/me/experience', 'PUT', { step: next })
      }
      setSlide(next)
      if (settings.sound && event?.audio) playSound('chime')
    } catch (failure) { setError(message(failure)) }
    finally { moveLock.current = false; setMoving(false) }
  }
  async function reveal() {
    const value = await api<Result>('/me/reveal', 'POST')
    setResult(value)
    return value
  }
  async function leaveReplay() {
    try {
      setResult(await api<Result>('/me/assignment'))
      setReplay(false)
      move(6)
    } catch (failure) { setError(message(failure)) }
  }
  const next = (label = 'Continuar') => <button type="button" className="primary scene-next" disabled={moving} onClick={() => void move(slide + 1)}>{label} <ArrowRight size={23} /></button>

  if (!started) return <div className="loading">Preparando a surpresa…</div>
  if (!event || (!person && error)) return <main className="loading"><p role="alert">{error}</p>
    <button className="primary" onClick={() => void load().catch(failure => setError(message(failure)))}>Tentar novamente</button></main>
  if (!person || !wish) return <Access settings={settings} event={event} onSuccess={load} />

  let content: ReactNode
  if (editing || slide === 3) {
    content = <>
      <p className="eyebrow">CARTA DE NATAL</p>
      <h1>{editing ? 'Editar meu pedido' : 'Do seu jeito.'}</h1>
      <p className="scene-copy">{editing ? 'Atualize o que você gostaria de ganhar.' : 'Escreva, envie fotos, grave um áudio ou deixe a surpresa por conta de quem tirou você.'}</p>
      <Suspense fallback={<p>Carregando seu pedido…</p>}><WishEditor initial={wish} event={event} editing={editing}
        onLock={setLocked} onSkip={replay ? leaveReplay : undefined}
        onExit={() => editing ? setEditing(false) : void move(2, false)} onDone={value => {
          if (value) {
            setWish(value)
            setNotice({ text: editing ? 'Pedido atualizado!' : 'Pedido registrado!' })
          }
          if (editing) setEditing(false)
          else void move(4, !value)
        }} /></Suspense>
    </>
  } else if (slide === 0) {
    const greeting = 'Olá, ' + person.name + '!'
    content = <><p className="eyebrow">NATAL EM FAMÍLIA · {event.year}</p><Sparkles className="hero-icon" aria-hidden="true" />
      <h1 aria-label={greeting}>{settings.gentle ? greeting : <Suspense fallback={greeting}><div aria-hidden="true">
        <BlurText text={greeting} trigger="load" className="blur-title" />
      </div></Suspense>}</h1>
      <Countdown date={event.date} />{next('Começar')}</>
  } else if (slide === 1) {
    content = <><p className="scene-copy">Antes de dizer quem é seu amigo secreto, queremos saber algumas coisas sobre…</p>
      <h1 className="focus-word">{settings.gentle ? 'VOCÊ!' : <Suspense fallback="VOCÊ!">
        <GradientText colors={['#fff2ff','#ffd8fb','#bcd0ff','#fff2ff']} animationSpeed={8}>VOCÊ!</GradientText>
      </Suspense>}</h1>{next()}</>
  } else if (slide === 2) {
    content = <><Gift className="hero-icon" aria-hidden="true" /><h1>O que você quer ganhar de Natal?</h1>
      <p className="scene-copy">O valor do presente deve ficar entre</p>
      <div className="budget"><strong>{currency(event.minimum)}</strong><span>e</span><strong>{currency(event.maximum)}</strong></div>{next('Escolher meu pedido')}</>
  } else if (slide === 4) {
    content = <><Sparkles className="hero-icon" aria-hidden="true" /><h1>Muito obrigado!</h1>
      <p className="scene-copy">Agora chegou a hora de descobrir quem é seu amigo secreto.</p>{next('Ir para a revelação')}</>
  } else if (slide === 5) {
    content = <Suspense fallback={<p>Preparando o presente…</p>}><Reveal settings={settings} sound={event.audio && settings.sound}
      onReveal={reveal} onContinue={() => { setReplay(false); void move(6) }}
      onLock={setLocked} onSkip={replay ? leaveReplay : undefined} /></Suspense>
  } else if (result) {
    content = <><p className="eyebrow">SEU AMIGO SECRETO É...</p>
      <h1 className="result-name">{settings.gentle ? result.name : <Suspense fallback={result.name}>
        <GradientText colors={['#edfff6','#b5ffe1','#e5e5ff','#edfff6']} animationSpeed={9}>{result.name}</GradientText>
      </Suspense>}</h1>
      <WishDisplay result={result} /></>
  }
  const complete = slide === 6 && !editing
  const canSkip = replay && slide < 5 && slide !== 3
  const canLeave = slide !== 3 && !editing

  return <div className="story">
    {!editing && <div className="story-progress" role="progressbar" aria-label={titles[slide]} aria-valuemin={1} aria-valuemax={7} aria-valuenow={slide + 1}>
      {titles.map((title, index) => <span key={title} className={index <= slide ? 'filled' : ''} />)}
    </div>}
    <div className="scene-slot"><AnimatePresence mode="wait" initial={false}>
      <motion.main key={editing ? 'edit' : slide} ref={focusScene} tabIndex={-1} className="scene"
        initial={settings.gentle ? false : { opacity: 0, y: 22, scale: .98, rotate: 1, filter: 'blur(4px)' }}
        animate={{ opacity: 1, y: 0, scale: 1, rotate: 0, filter: 'none' }}
        exit={settings.gentle ? { opacity: 1 } : { opacity: 0, y: -16, scale: .98, rotate: -1, filter: 'blur(4px)' }}
        transition={{ duration: settings.gentle ? 0 : .31, ease: [.22, .65, .3, 1] }}
        onTouchStart={event => {
          const touch = event.touches[0]
          gesture.current = { x: touch.clientX, y: touch.clientY }
        }}
        onTouchCancel={() => { gesture.current = null }}
        onTouchEnd={event => {
          const start = gesture.current
          gesture.current = null
          if (start === null || locked || editing || slide === 3 || slide >= 5 || (event.target as Element).closest('button,a,input,textarea')) return
          const touch = event.changedTouches[0]
          const distance = touch.clientX - start.x
          if (Math.abs(distance) <= Math.abs(touch.clientY - start.y)) return
          if (distance < -90) void move(slide + 1)
          if (distance > 90 && slide > 0) void move(slide - 1)
        }}>
        <StoryCard theme={editing ? 'edit' : themes[slide]} gentle={settings.gentle}>
          {content}
          {error && <p role="alert" className="error">{error}</p>}
        </StoryCard>
    </motion.main></AnimatePresence></div>
    {(complete || canSkip || canLeave) && <footer className="story-footer">
      {complete && <div className="story-final-actions">
        <button type="button" className="secondary" onClick={() => { setReplay(true); setNotice(null); void move(0) }}><RotateCcw size={18} /> Rever apresentação</button>
        <button type="button" className="secondary" onClick={() => { setNotice(null); setEditing(true) }}><PenLine size={18} /> Editar meu pedido</button>
      </div>}
      <div className="story-footer-links">
        {canSkip && <button type="button" className="text-button" disabled={locked} onClick={() => void leaveReplay()}>Pular para o resultado</button>}
        {canLeave && <button type="button" className="text-button" disabled={locked || leaving} onClick={() => void logout()}><LogOut size={15} /> Sair ou trocar de participante</button>}
      </div>
    </footer>}
    <div className="story-notifications" role="status">
      <AnimatePresence initial={false}>
        {notice && <motion.div className="story-toast" key={notice.text}
          initial={settings.gentle ? false : { opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }} transition={{ duration: settings.gentle ? 0 : .2 }}>
          <Check size={17} aria-hidden="true" /> {notice.text}
        </motion.div>}
      </AnimatePresence>
    </div>
  </div>
}
