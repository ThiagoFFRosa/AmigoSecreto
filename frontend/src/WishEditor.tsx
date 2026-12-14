import { useEffect, useState, type FormEvent } from 'react'
import { Camera, Check, Gift, ImagePlus, Mic, PenLine, X } from 'lucide-react'
import { api, mediaUrl, message, type EventInfo, type Wish } from './api'
import { AudioPlayer, Recorder, usePreview, WishImage } from './media'

function PhotoPreview({ file, remove }: { file: File; remove: () => void }) {
  const source = usePreview(file)
  return <div className="thumbnail">{source && <WishImage source={source} />}<button type="button" className="icon-button" aria-label="Remover foto" onClick={remove}><X size={16} /></button></div>
}

export default function WishEditor({ initial, event, editing, onDone, onExit, onLock, onSkip }: {
  initial: Wish; event: EventInfo; editing: boolean; onDone: (wish?: Wish) => void
  onExit: () => void; onLock: (locked: boolean) => void; onSkip?: () => Promise<void>
}) {
  const [text, setText] = useState(initial.text)
  const [retained, setRetained] = useState(initial.media)
  const [photos, setPhotos] = useState<File[]>([])
  const [recording, setRecording] = useState<Blob | null>(null)
  const [panel, setPanel] = useState<'text' | 'image' | 'audio' | null>(null)
  const [active, setActive] = useState(false)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  const audioPreview = usePreview(recording)
  const originalAudio = retained.find(item => item.kind === 'audio')
  const photoCount = retained.filter(item => item.kind === 'image').length + photos.length
  const hasContent = !!(text.trim() || retained.length || photos.length || recording)
  const dirty = text !== initial.text || retained.length !== initial.media.length || !!(photos.length || recording)
  useEffect(() => {
    if (!dirty) return
    const before = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', before)
    return () => window.removeEventListener('beforeunload', before)
  }, [dirty])
  useEffect(() => { onLock(active || busy || saved); return () => onLock(false) }, [active, busy, saved, onLock])

  function addPhotos(files: FileList | null) {
    if (!files?.length) return
    if (photoCount + files.length > event.maxImages) { setError('Você pode incluir até ' + event.maxImages + ' fotos.'); return }
    if (Array.from(files).some(file => file.size > event.maxUpload)) { setError('Uma foto passou do limite de tamanho.'); return }
    setError('')
    setPhotos(previous => [...previous, ...files])
  }
  function addAudio(file?: Blob) {
    if (!file) return
    if (file.size > event.maxUpload) { setError('Esse áudio passou do limite de tamanho.'); return }
    setError('')
    setRecording(file)
    setRetained(value => value.filter(item => item.kind !== 'audio'))
  }
  async function save(status: Wish['status']) {
    if (active || busy || saved) return
    if (status !== 'CUSTOM' && (hasContent || (status === 'PENDING' && initial.status !== 'PENDING')) &&
      !window.confirm('Substituir o pedido atual? Os conteúdos anteriores serão removidos.')) return
    setError('')
    setBusy(true)
    try {
      const payload = new FormData()
      payload.set('wish', JSON.stringify({ status, text: status === 'CUSTOM' ? text : '',
        retain: status === 'CUSTOM' ? retained.map(item => item.id) : [], revision: initial.revision }))
      if (status === 'CUSTOM') {
        photos.forEach(photo => payload.append('image', photo))
        if (recording) payload.append('audio', recording, 'gravacao')
      }
      const result = await api<Wish>('/me/wish', 'PUT', payload)
      setSaved(true)
      onDone(result)
    } catch (failure) { setError(message(failure)) }
    finally { setBusy(false) }
  }
  function exit() {
    if (dirty && !window.confirm('Sair sem salvar estas alterações?')) return
    onExit()
  }
  function submit(event: FormEvent) { event.preventDefault(); void save('CUSTOM') }

  return <form className="wish-form" onSubmit={submit}>
    <fieldset disabled={active || busy || saved} className="format-grid" aria-label="Escolha como fazer seu pedido">
      <button type="button" aria-pressed={panel === 'text'} onClick={() => setPanel('text')}><PenLine /> Escrever meu pedido</button>
      <button type="button" aria-pressed={panel === 'image'} onClick={() => setPanel('image')}><ImagePlus /> Enviar uma foto</button>
      <button type="button" aria-pressed={panel === 'audio'} onClick={() => setPanel('audio')}><Mic /> Gravar um áudio</button>
      <button type="button" onClick={() => void save('SURPRISE')}><Gift /> Deixar meu amigo secreto escolher</button>
    </fieldset>
    {(panel === 'text' || text) && <label className="text-editor">O que você gostaria de ganhar?
      <textarea value={text} maxLength={1200} disabled={busy || saved} onChange={event => setText(event.target.value)}
        rows={4} placeholder="Pode incluir ideias, tamanho, cor ou um link." />
      <small>{text.length}/1200</small>
    </label>}
    {panel === 'image' && <div className="upload-actions">
      <label className="secondary"><Camera size={18} /> Tirar foto<input aria-label="Tirar foto" type="file" capture="environment" accept="image/*" disabled={busy} onChange={event => { addPhotos(event.target.files); event.target.value = '' }} /></label>
      <label className="secondary"><ImagePlus size={18} /> Escolher fotos<input aria-label="Escolher fotos" type="file" accept="image/*" multiple disabled={busy} onChange={event => { addPhotos(event.target.files); event.target.value = '' }} /></label>
    </div>}
    {!!photoCount && <div className="gallery">
      {retained.filter(item => item.kind === 'image').map(item => <div key={item.id} className="thumbnail">
        <WishImage source={mediaUrl(item.id)} /><button type="button" className="icon-button" aria-label="Remover foto" onClick={() => setRetained(value => value.filter(media => media.id !== item.id))}><X size={16} /></button>
      </div>)}
      {photos.map((photo, index) => <PhotoPreview key={photo.name + index} file={photo} remove={() => setPhotos(previous => previous.filter((_, item) => index !== item))} />)}
    </div>}
    {panel === 'audio' && <div className="upload-actions">
      <Recorder onFile={addAudio} onActivity={setActive} />
      <label className="secondary"><Mic size={18} /> Escolher áudio<input type="file" accept="audio/*,video/mp4,video/webm" aria-label="Escolher áudio" disabled={active || busy}
        onChange={event => { addAudio(event.target.files?.[0]); event.target.value = '' }} /></label>
    </div>}
    {(audioPreview || originalAudio) && <div className="audio-preview">
      <AudioPlayer key={audioPreview || originalAudio!.id} source={audioPreview || mediaUrl(originalAudio!.id)} duration={originalAudio?.duration || 0} />
      <button type="button" className="secondary" onClick={() => { setRecording(null); setRetained(value => value.filter(item => item.kind !== 'audio')) }}>Apagar áudio</button>
    </div>}
    {initial.status === 'SURPRISE' && !hasContent && <p>Você escolheu confiar no bom gosto do seu amigo secreto.</p>}
    {error && <p role="alert" className="error">{error}</p>}
    <div className="wish-actions">
      <button type="submit" className="primary" disabled={!hasContent || active || busy || saved}><Check size={20} /> {saved ? 'Pedido salvo!' : busy ? 'Salvando…' : 'Salvar meu pedido'}</button>
      <button type="button" className="text-button" disabled={active || busy || saved} onClick={editing ? () => void save('PENDING') : () => {
        if (!dirty || window.confirm('Continuar sem salvar estas alterações?')) onDone()
      }}>{editing ? 'Decidir mais tarde' : initial.status !== 'PENDING' ? 'Continuar com meu pedido' : 'Decidir mais tarde'}</button>
      <button type="button" className="text-button" disabled={active || busy || saved} onClick={exit}>{editing ? 'Voltar ao resultado' : 'Voltar'}</button>
      {onSkip && <button type="button" className="text-button" disabled={active || busy || saved} onClick={() => {
        if (!dirty || window.confirm('Continuar sem salvar estas alterações?')) void onSkip()
      }}>Pular para o resultado</button>}
    </div>
  </form>
}
