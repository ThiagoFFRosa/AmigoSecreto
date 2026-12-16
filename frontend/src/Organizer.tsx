import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ArrowRight, Check, Copy, Gift, KeyRound, LockKeyhole, LogOut, Pencil, Plus, Shuffle, Trash2, Users, X } from 'lucide-react'
import { api, ApiError, message } from './api'
import './organizer.css'

type Person = { id: string; name: string; invited: boolean }
type Dashboard = { name: string; year: number; drawn: boolean; enabled: boolean; version: number; roster: string; participants: Person[] }
type Invitation = { name: string; code: string; url: string }
type Action = { kind: 'draw' } | { kind: 'reset' } | { kind: 'remove'; person: Person } | { kind: 'replace'; person: Person }
const actionCopy = {
  draw: { title: 'Confirmar sorteio', button: 'Realizar sorteio' },
  reset: { title: 'Resetar sorteio', button: 'Apagar resultados' },
  remove: { title: 'Remover participante', button: 'Remover participante' },
  replace: { title: 'Gerar outro código', button: 'Substituir código' },
}

export default function Organizer() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [status, setStatus] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [name, setName] = useState('')
  const [editing, setEditing] = useState<Person | null>(null)
  const [invitation, setInvitation] = useState<Invitation | null>(null)
  const [action, setAction] = useState<Action | null>(null)
  const [consent, setConsent] = useState(false)
  const confirmDialog = useRef<HTMLDialogElement>(null)
  const inviteDialog = useRef<HTMLDialogElement>(null)
  const nameField = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let mounted = true
    void api<Dashboard>('/organizer/state').then(data => { if (mounted) setDashboard(data) }).catch(failure => {
      if (mounted && !(failure instanceof ApiError && failure.status === 401)) setError(message(failure))
    }).finally(() => { if (mounted) setLoading(false) })
    return () => { mounted = false }
  }, [])

  useEffect(() => {
    if (action && !confirmDialog.current?.open) confirmDialog.current?.showModal()
  }, [action])

  useEffect(() => {
    if (invitation && !inviteDialog.current?.open) inviteDialog.current?.showModal()
  }, [invitation])

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(''); setStatus('')
    try { await task() }
    catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        setDashboard(null); setInvitation(null); closeDialog()
      }
      setError(message(failure))
    } finally { setBusy(false) }
  }

  async function refresh() {
    setDashboard(await api<Dashboard>('/organizer/state'))
  }

  function enter(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      await api('/organizer/auth', 'POST', { code: accessCode })
      setAccessCode('')
      await refresh()
    })
  }

  function savePerson(event: FormEvent) {
    event.preventDefault()
    void run(async () => {
      if (editing) await api('/organizer/participants/' + editing.id, 'PUT', { name })
      else await api('/organizer/participants', 'POST', { name })
      setStatus(editing ? 'Nome atualizado.' : 'Participante cadastrado.')
      setName(''); setEditing(null)
      await refresh()
    })
  }

  async function issue(person: Person, replace: boolean) {
    setInvitation(await api<Invitation>('/organizer/participants/' + person.id + '/invite', 'POST', { replace }))
    await refresh()
  }

  function openDialog(next: Action) {
    setError(''); setConsent(false); setAction(next)
  }

  function closeDialog() {
    confirmDialog.current?.close()
    setAction(null)
  }

  function confirm(event: FormEvent) {
    event.preventDefault()
    if (!action || !dashboard || !consent || busy) return
    closeDialog()
    void run(async () => {
      if (action.kind === 'draw') {
        try {
          const result = await api<{ count: number }>('/organizer/draw', 'POST', { roster: dashboard.roster, confirm: true })
          setStatus('Sorteio registrado para ' + result.count + ' participantes.')
        } catch (failure) {
          if (failure instanceof ApiError && failure.status === 409) await refresh()
          throw failure
        }
      } else if (action.kind === 'reset') {
        await api('/organizer/draw/reset', 'POST', { confirm: true, version: dashboard.version })
        setStatus('Sorteio resetado. A lista está liberada para edição.')
      } else if (action.kind === 'remove') {
        await api('/organizer/participants/' + action.person.id, 'DELETE')
        if (editing?.id === action.person.id) { setEditing(null); setName('') }
        setStatus('Participante removido.')
      } else {
        await issue(action.person, true)
        return
      }
      await refresh()
    })
  }

  if (loading) return <div className="loading">Abrindo painel…</div>
  if (!dashboard) return <main className="organizer organizer-login">
    <form className="organizer-panel" onSubmit={enter}>
      <LockKeyhole className="organizer-accent" size={28} />
      <h1>Painel do organizador</h1>
      <label htmlFor="organizer-code">Código do organizador</label>
      <input id="organizer-code" type="password" autoComplete="current-password" required value={accessCode}
        maxLength={64} onChange={event => setAccessCode(event.target.value)} />
      {error && <p className="error" role="alert">{error}</p>}
      <button className="primary" disabled={busy || !accessCode.trim()}>{busy ? 'Entrando…' : 'Entrar no painel'} <ArrowRight size={18} /></button>
    </form>
  </main>

  const count = dashboard.participants.length
  const invitations = dashboard.participants.filter(person => person.invited).length
  return <main className="organizer">
    <header className="organizer-header">
      <div className="organizer-heading"><Gift size={30} className="organizer-accent" /><div>
        <p>{dashboard.name} · {dashboard.year}</p><h1>Painel do organizador</h1>
      </div></div>
      <button className="secondary" disabled={busy} onClick={() => void run(async () => {
        await api('/organizer/logout', 'POST'); setDashboard(null); setInvitation(null); setEditing(null); setName('')
      })}><LogOut size={17} /> Sair</button>
    </header>
    <div className="organizer-grid">
      <section className="organizer-panel" aria-labelledby="organizer-people">
        <div className="organizer-section-title"><Users size={22} /><h2 id="organizer-people">Participantes</h2><span>{count}</span></div>
        {!dashboard.drawn && <form className="organizer-add" onSubmit={savePerson}>
          <label htmlFor="organizer-name">{editing ? 'Editar nome' : 'Adicionar participante'}</label>
          <div>
            <input ref={nameField} id="organizer-name" value={name} required maxLength={90}
              placeholder="Nome do participante" onChange={event => setName(event.target.value)} />
            <button className="primary" disabled={busy || !name.trim()}>
              {editing ? <Check size={17} /> : <Plus size={17} />}{editing ? 'Salvar' : 'Adicionar'}
            </button>
            {editing && <button type="button" className="organizer-icon" aria-label="Cancelar edição" onClick={() => { setEditing(null); setName('') }}><X size={18} /></button>}
          </div>
        </form>}
        <ol className="organizer-list">
          {dashboard.participants.map(person => <li key={person.id}>
            <div><strong>{person.name}</strong><small>{person.invited ? 'Código gerado' : 'Código pendente'}</small></div>
            <div className="organizer-row-actions">
              <button className="organizer-icon" title={person.invited ? 'Substituir código' : 'Gerar código'}
                aria-label={(person.invited ? 'Substituir código de ' : 'Gerar código de ') + person.name} disabled={busy}
                onClick={() => person.invited ? openDialog({ kind: 'replace', person }) : void run(() => issue(person, false))}><KeyRound size={18} /></button>
              {!dashboard.drawn && <>
                <button className="organizer-icon" title="Editar nome" aria-label={'Editar ' + person.name} disabled={busy}
                  onClick={() => { setEditing(person); setName(person.name); nameField.current?.focus() }}><Pencil size={17} /></button>
                <button className="organizer-icon" title="Remover participante" aria-label={'Remover ' + person.name} disabled={busy}
                  onClick={() => openDialog({ kind: 'remove', person })}><Trash2 size={17} /></button>
              </>}
            </div>
          </li>)}
        </ol>
        {count === 0 && <p>Adicione pelo menos duas pessoas para montar o sorteio.</p>}
      </section>
      <aside className="organizer-sidebar">
        <section className="organizer-panel">
          <div className="organizer-section-title"><Shuffle size={22} /><h2>Sorteio</h2></div>
          <dl className="organizer-stats">
            <div><dt>Participantes ativos</dt><dd>{count}</dd></div>
            <div><dt>Códigos gerados</dt><dd>{invitations} de {count}</dd></div>
          </dl>
          {dashboard.drawn ? <>
            <p className="organizer-done"><Check size={18} /> Sorteio realizado</p>
            <button className="secondary" disabled={busy} onClick={() => openDialog({ kind: 'reset' })}>Resetar sorteio</button>
          </> : <>
            <p>Cada pessoa tira outra da lista e é sorteada uma única vez. Os resultados aparecem no convite de cada participante.</p>
            {!dashboard.enabled && <p>O sorteio está desativado nas configurações do evento.</p>}
            <button className="primary" disabled={busy || count < 2 || !dashboard.enabled} onClick={() => openDialog({ kind: 'draw' })}>
              <Shuffle size={18} /> Realizar sorteio
            </button>
          </>}
        </section>
        {error && <p role="alert" className="error">{error}</p>}
        {status && <p className="organizer-done" role="status">{status}</p>}
      </aside>
    </div>
    <dialog ref={inviteDialog} className="organizer-dialog" onClose={() => { setInvitation(null); setStatus('') }}>
      {invitation && <section className="organizer-invitation">
        <div className="organizer-section-title"><KeyRound size={20} /><h2>Convite de {invitation.name}</h2></div>
        <p>{invitation.name} deve usar este código no <a href={invitation.url} target="_blank" rel="noopener noreferrer">link do evento</a>.</p>
        {['localhost', '127.0.0.1', '[::1]'].includes(new URL(invitation.url).hostname) &&
          <p>O link deste evento local abre no mesmo computador que roda o painel.</p>}
        <div className="organizer-invite"><code>{invitation.code}</code><button className="secondary" onClick={() => {
          if (!navigator.clipboard) { setStatus('Copie o link do evento e o código.'); return }
          const text = 'Olá, ' + invitation.name + '! Entre no nosso Amigo Secreto em ' +
            invitation.url + '\nSeu código: ' + invitation.code
          void navigator.clipboard.writeText(text).then(() => setStatus('Link e código copiados.'))
            .catch(() => setStatus('Copie o link do evento e o código.'))
        }}><Copy size={17} /> Copiar convite</button></div>
        {status && <p role="status">{status}</p>}
        <button className="text-button" onClick={() => inviteDialog.current?.close()}>Ocultar código</button>
      </section>}
    </dialog>
    <dialog ref={confirmDialog} className="organizer-dialog" onClose={() => setAction(null)}>
      {action && <form onSubmit={confirm}>
        <h2>{actionCopy[action.kind].title}</h2>
        <p>{action.kind === 'draw' ? 'O sorteio será realizado com os ' + count + ' participantes cadastrados. A lista ficará bloqueada após a confirmação.' :
          action.kind === 'reset' ? 'Isso apaga todos os resultados, inclusive os já revelados, e reinicia a cerimônia. Os participantes, códigos e pedidos ficam disponíveis para o novo sorteio.' :
          action.kind === 'remove' ? action.person.name + ' sairá da lista de participantes do sorteio.' :
            'O código anterior de ' + action.person.name + ' deixará de funcionar.'}</p>
        <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} /> Confirmo esta ação</label>
        <div><button className="secondary" type="button" onClick={closeDialog}>Cancelar</button>
          <button className="primary" disabled={!consent || busy}>{actionCopy[action.kind].button}</button></div>
      </form>}
    </dialog>
  </main>
}
