import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
import { randomBytes } from 'node:crypto'

export type Config = ReturnType<typeof config>

export function config() {
  const production = process.env.NODE_ENV === 'production'
  const directory = resolve(process.env.DATA_DIR || 'data/local')
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const origin = new URL(process.env.PUBLIC_ORIGIN || 'http://localhost:5173').origin
  let secret = process.env.APP_SECRET
  if (production && (!secret || secret.length < 32 || !origin.startsWith('https://') || !process.env.DATA_DIR)) {
    throw new Error('Configure APP_SECRET, DATA_DIR e PUBLIC_ORIGIN HTTPS para produção.')
  }
  if (!secret) {
    const path = join(directory, '.secret')
    try { writeFileSync(path, randomBytes(32).toString('hex'), { flag: 'wx', mode: 0o600 }) }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error }
    secret = readFileSync(path, 'utf8')
    chmodSync(path, 0o600)
  }
  if (secret.length < 32) throw new Error('APP_SECRET precisa de pelo menos 32 caracteres.')
  const maxImages = Number(process.env.MAX_IMAGES || 3)
  const maxUpload = Number(process.env.MAX_UPLOAD_MB || 12) * 1024 * 1024
  if (!Number.isInteger(maxImages) || maxImages < 1 || maxImages > 6 ||
      !Number.isInteger(maxUpload) || maxUpload < 1024 * 1024 || maxUpload > 24 * 1024 * 1024) {
    throw new Error('Configure MAX_IMAGES entre 1–6 e MAX_UPLOAD_MB entre 1–24.')
  }
  return {
    directory, origin, secret, production, secure: origin.startsWith('https://'),
    trustProxy: process.env.TRUST_PROXY === '1',
    port: Number(process.env.PORT || 3000),
    maxImages, maxUpload, maxAudioSeconds: 120,
    ffmpeg: process.env.FFMPEG_PATH || 'ffmpeg',
    ffprobe: process.env.FFPROBE_PATH || 'ffprobe',
  }
}
