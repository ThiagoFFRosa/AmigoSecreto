import { useState, type FormEvent } from 'react'
import { ArrowRight, KeyRound, LockKeyhole, Sparkle, TvMinimal } from 'lucide-react'
import { Link } from 'react-router'
import { api, message, type EventInfo } from './api'
import { Brand, Controls, type Settings } from './atmosphere'
import { StoryCard } from './StoryCard'

export function CodeForm({ live = false, onSuccess }: { live?: boolean; onSuccess: () => Promise<void> }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    setBusy(true)
    try {
      await api(live ? '/ceremony/auth' : '/auth/code', 'POST', { code })
      await onSuccess()
    } catch (failure) { setError(message(failure)) }
    finally { setBusy(false) }
  }
  return <form className="access-form" onSubmit={submit}>
    <label htmlFor="access-code">{live ? 'Código de apresentador' : 'Seu código secreto'}</label>
    <div className="code-field"><KeyRound aria-hidden="true" size={20} />
      <input required id="access-code" placeholder="XXXXXXXX" value={code} maxLength={8} spellCheck={false}
        autoComplete="off" autoCapitalize="characters" autoCorrect="off" aria-describedby={error ? 'code-error' : undefined}
        onChange={event => setCode(event.target.value.replace(/\s/g, '').toUpperCase().slice(0, 8))}
        onPaste={event => { event.preventDefault(); setCode(event.clipboardData.getData('text').replace(/\s/g, '').toUpperCase().slice(0, 8)) }} />
    </div>
    {error && <p id="code-error" role="alert" className="error">{error}</p>}
    <button className="primary" disabled={code.length !== 8 || busy}>{busy ? 'Conferindo seu código…' : live ? 'Entrar na cerimônia' : 'Abrir meu convite'} <ArrowRight size={21} /></button>
  </form>
}

export function Access({ event, settings, onSuccess }: { event: EventInfo; settings: Settings; onSuccess: () => Promise<void> }) {
  return <div className="landing">
    <header className="landing-header"><Brand /><Controls settings={settings} audio={event.audio} /></header>
    <main className="invitation">
      <StoryCard theme="invite" gentle={settings.gentle}>
        <div className="invitation-copy">
          <p className="eyebrow"><Sparkle size={14} /> NATAL EM FAMÍLIA · {event.year}</p>
          {event.name === 'Amigo Secreto da Família' ?
            <h1>Amigo <em>Secreto</em><small>da Família</small></h1> :
            <h1 className="invitation-custom-title">{event.name}</h1>}
          <p className="invitation-summary">{event.welcome}</p>
          <CodeForm onSuccess={onSuccess} />
          <p className="private-note"><LockKeyhole size={14} /> Use o código recebido no seu convite.</p>
        </div>
      </StoryCard>
    </main>
    <footer className="landing-footer">
      <Link to="/live"><TvMinimal size={16} /> Modo cerimônia <ArrowRight size={14} /></Link>
    </footer>
  </div>
}
