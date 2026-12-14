import { useEffect, useRef, useState } from 'react'
import { Maximize2, Pause, Play, X } from 'lucide-react'

export function usePreview(file: Blob | null) {
  const [source, setSource] = useState('')
  useEffect(() => {
    if (!file) { setSource(''); return }
    const url = URL.createObjectURL(file)
    setSource(url)
    return () => URL.revokeObjectURL(url)
  }, [file])
  return source
}
export function clock(seconds: number) {
  const safe = Number.isFinite(seconds) ? Math.floor(seconds) : 0
  return Math.floor(safe / 60) + ':' + String(safe % 60).padStart(2, '0')
}

export function AudioPlayer({ source, duration = 0 }: { source: string; duration?: number }) {
  const audio = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [length, setLength] = useState(duration)
  const [loading, setLoading] = useState(false)
  const [failed, setFailed] = useState(false)
  return <div className="audio-player">
    <audio ref={audio} src={source} preload="metadata" onLoadedMetadata={event => {
      if (Number.isFinite(event.currentTarget.duration)) setLength(event.currentTarget.duration)
    }} onTimeUpdate={event => setTime(event.currentTarget.currentTime)}
      onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} onEnded={() => setPlaying(false)}
      onWaiting={() => setLoading(true)} onPlaying={() => setLoading(false)}
      onError={() => { setFailed(true); setLoading(false) }} />
    <button className="icon-button" type="button" aria-label={playing ? 'Pausar áudio' : 'Reproduzir áudio'} disabled={failed} onClick={() => {
      if (playing) audio.current?.pause()
      else void audio.current?.play().catch(() => setFailed(true))
    }}>{playing ? <Pause size={19} /> : <Play size={19} />}</button>
    <div><input aria-label="Progresso do áudio" type="range" min={0} max={length || 1} step={0.1} value={Math.min(time, length)}
      disabled={!length || failed} onChange={event => { if (audio.current) audio.current.currentTime = Number(event.target.value) }} />
      <small>{failed ? 'Áudio indisponível.' : loading ? 'Carregando áudio…' : clock(time) + ' / ' + clock(length)}</small></div>
  </div>
}

export function WishImage({ source, expand = false }: { source: string; expand?: boolean }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [failed, setFailed] = useState(false)
  if (failed) return <p className="error">Não consegui carregar esta foto.</p>
  const photo = <img src={source} alt="Foto com ideia de presente" loading="lazy" onError={() => setFailed(true)} />
  if (!expand) return photo
  return <>
    <button className="photo-button" type="button" aria-label="Ampliar foto" onClick={() => dialog.current?.showModal()}>{photo}<Maximize2 size={18} /></button>
    <dialog ref={dialog} className="photo-dialog"><button autoFocus className="icon-button" type="button" aria-label="Fechar foto" onClick={() => dialog.current?.close()}><X size={22} /></button>{photo}</dialog>
  </>
}

export function Recorder({ onFile, onActivity }: { onFile: (file: Blob) => void; onActivity: (active: boolean) => void }) {
  const [active, setActive] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [elapsed, setElapsed] = useState(0)
  const [error, setError] = useState('')
  const recorder = useRef<MediaRecorder | null>(null)
  const stream = useRef<MediaStream | null>(null)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      if (recorder.current?.state === 'recording') recorder.current.stop()
      stream.current?.getTracks().forEach(track => track.stop())
    }
  }, [])
  useEffect(() => {
    if (!active) return
    const start = performance.now()
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((performance.now() - start) / 1000))
      if (performance.now() - start >= 119950 && recorder.current?.state === 'recording') recorder.current.stop()
    }, 100)
    return () => window.clearInterval(timer)
  }, [active])
  async function start() {
    setError('')
    setRequesting(true)
    onActivity(true)
    try {
      if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) throw new Error('unsupported')
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!alive.current) { microphone.getTracks().forEach(track => track.stop()); return }
      stream.current = microphone
      const selected = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus'].find(format => MediaRecorder.isTypeSupported(format))
      const next = new MediaRecorder(microphone, selected ? { mimeType: selected } : undefined)
      const chunks: Blob[] = []
      recorder.current = next
      next.ondataavailable = event => { if (event.data.size) chunks.push(event.data) }
      next.onstop = () => {
        microphone.getTracks().forEach(track => track.stop())
        if (!alive.current) return
        setActive(false)
        onActivity(false)
        if (chunks.length) onFile(new Blob(chunks, { type: next.mimeType }))
        else setError('O áudio ficou vazio. Tente gravar novamente.')
      }
      next.onerror = () => { if (alive.current) setError('A gravação foi interrompida. Tente novamente.') }
      next.start(250)
      setElapsed(0)
      setActive(true)
    } catch {
      stream.current?.getTracks().forEach(track => track.stop())
      if (!alive.current) return
      onActivity(false)
      setError('Não consegui usar seu microfone. Permita o acesso, abra no Chrome ou Safari, ou envie um áudio que já está no celular.')
    } finally { if (alive.current) setRequesting(false) }
  }
  return <div className="recorder">
    <button type="button" className="secondary" disabled={requesting} onClick={() => active ? recorder.current?.stop() : void start()}>
      {active ? '● Finalizar ' + clock(elapsed) : requesting ? 'Aguardando microfone…' : 'Começar gravação'}
    </button>
    {error && <p role="alert" className="error">{error}</p>}
  </div>
}
