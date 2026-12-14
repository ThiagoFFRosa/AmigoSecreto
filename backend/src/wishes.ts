import { randomUUID } from 'node:crypto'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import sharp from 'sharp'
import { AppError, type Store } from './database.js'
import type { Config } from './config.js'

export type Media = { kind: 'image' | 'audio'; mime: string; duration: number | null; content: Buffer }
export type WishInput = { status: 'PENDING' | 'CUSTOM' | 'SURPRISE'; text: string; retain: string[]; revision: number }

export function getWish(db: Store, owner: string) {
  const wish = db.prepare('SELECT status,text_content AS text,revision FROM wishes WHERE participant=?').get(owner) as
    Pick<WishInput, 'status' | 'text' | 'revision'> | undefined
  const media = db.prepare('SELECT id,kind,duration FROM media WHERE owner=? ORDER BY rowid').all(owner) as
    { id: string; kind: Media['kind']; duration: number | null }[]
  return { ...(wish || { status: 'PENDING' as const, text: '', revision: 0 }), media }
}

export function saveWish(db: Store, owner: string, input: WishInput, files: Media[], limits: Config) {
  return db.transaction(() => {
    const previous = getWish(db, owner)
    if (previous.revision !== input.revision) throw new AppError(409, 'Seu pedido mudou em outro acesso. Reabra o pedido antes de editar.')
    const keep = new Set(input.retain)
    const retained = previous.media.filter(media => keep.has(media.id))
    if (retained.length !== keep.size) throw new AppError(400, 'Há uma mídia inválida no pedido.')
    const combined = [...retained, ...files]
    const text = input.text.trim().replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    if (input.status === 'CUSTOM' && !text && !combined.length) throw new AppError(400, 'Inclua um texto, uma imagem ou um áudio.')
    if (input.status !== 'CUSTOM' && (combined.length || text)) throw new AppError(400, 'Esse tipo de pedido não inclui conteúdo.')
    if (combined.filter(media => media.kind === 'image').length > limits.maxImages || combined.filter(media => media.kind === 'audio').length > 1) {
      throw new AppError(400, 'Você pode incluir até ' + limits.maxImages + ' imagens e um áudio.')
    }
    db.prepare(`INSERT INTO wishes(participant,status,text_content,revision) VALUES (?,?,?,1)
      ON CONFLICT(participant) DO UPDATE SET status=excluded.status,text_content=excluded.text_content,
      revision=wishes.revision+1,updated_at=CURRENT_TIMESTAMP`).run(owner, input.status, text)
    const remove = db.prepare('DELETE FROM media WHERE id=? AND owner=?')
    for (const media of previous.media) if (!keep.has(media.id)) remove.run(media.id, owner)
    const insert = db.prepare('INSERT INTO media(id,owner,kind,mime,size,duration,content) VALUES (?,?,?,?,?,?,?)')
    for (const file of files) insert.run(randomUUID(), owner, file.kind, file.mime, file.content.length, file.duration, file.content)
    db.prepare('UPDATE participants SET experience_step=max(experience_step,4) WHERE id=?').run(owner)
    return getWish(db, owner)
  }).immediate()
}

export async function image(buffer: Buffer): Promise<Media> {
  try {
    const pipeline = sharp(buffer, { limitInputPixels: 40_000_000 })
    const metadata = await pipeline.metadata()
    if (!['jpeg', 'png', 'webp', 'heif'].includes(metadata.format)) throw new Error()
    const content = await pipeline.autoOrient().resize({ width: 1440, height: 1440, fit: 'inside', withoutEnlargement: true }).webp({ quality: 78 }).toBuffer()
    return { kind: 'image', mime: 'image/webp', duration: null, content }
  } catch {
    throw new AppError(415, 'Não consegui abrir essa imagem. Tente uma foto JPEG, PNG ou WebP.')
  }
}

function run(command: string, args: string[], limit = 4 * 1024 * 1024) {
  return new Promise<Buffer>((resolve, reject) => {
    const worker = spawn(command, args, { stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000, windowsHide: true })
    const chunks: Buffer[] = []
    let size = 0
    worker.once('error', reject)
    worker.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) worker.kill()
      else chunks.push(chunk)
    })
    worker.once('close', code => code === 0 && size <= limit ? resolve(Buffer.concat(chunks)) : reject(new Error('Mídia inválida.')))
  })
}

export async function audio(buffer: Buffer, config: Config): Promise<Media> {
  const directory = await mkdtemp(join(config.directory, 'audio-'))
  const input = join(directory, 'recording')
  const formats = 'mov,matroska,ogg,wav,mp3,aac,flac'
  try {
    await writeFile(input, buffer, { mode: 0o600 })
    const raw = await run(config.ffprobe, ['-v', 'error', '-protocol_whitelist', 'file', '-format_whitelist', formats,
      '-select_streams', 'a:0', '-show_entries', 'stream=duration,codec_type:format=duration', '-of', 'json', input], 8192)
    const probe = JSON.parse(raw.toString()) as { streams?: { duration?: string; codec_type?: string }[]; format?: { duration?: string } }
    if (probe.streams?.[0]?.codec_type !== 'audio') throw new Error()
    const reported = Number(probe.streams[0].duration || probe.format?.duration)
    if (reported > config.maxAudioSeconds + 0.25) throw new AppError(400, 'O áudio pode ter até dois minutos.')
    const content = await run(config.ffmpeg, ['-v','error','-nostdin','-protocol_whitelist','file','-format_whitelist',formats,
      '-i', input, '-map','0:a:0','-map_metadata','-1','-map_chapters','-1','-t',String(config.maxAudioSeconds + 0.25),
      '-ac','1','-ar','44100','-c:a','aac','-b:a','96k','-movflags','frag_keyframe+empty_moov','-f','mp4','pipe:1'])
    await writeFile(input, content)
    const output = await run(config.ffprobe, ['-v','error','-protocol_whitelist','file','-f','mov',
      '-show_entries','format=duration','-of','default=nw=1:nk=1',input], 8192)
    const duration = Number(output.toString().trim())
    if (!(duration > 0)) throw new Error()
    if (duration > config.maxAudioSeconds + 0.25) throw new AppError(400, 'O áudio pode ter até dois minutos.')
    return { kind: 'audio', mime: 'audio/mp4', duration, content }
  } catch (error) {
    if (error instanceof AppError) throw error
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw new AppError(503, 'O processamento de áudio está indisponível. Tente novamente mais tarde.')
    throw new AppError(415, 'Não consegui abrir esse áudio. Tente gravar novamente ou envie um arquivo de áudio válido.')
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
