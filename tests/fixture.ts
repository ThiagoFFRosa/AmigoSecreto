import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Config } from '../backend/src/config'
import { active, digest, openStore, seed } from '../backend/src/database'

export const codes = ['ESTRELA2', 'CANELA33', 'PINHERO4', 'FLOCOS55']
export const names = ['Estrela', 'Canela', 'Pinheirinho', 'Floco']
export const presenter = 'CEREMN27'
export function fixture(origin = 'http://localhost:5173') {
  const directory = mkdtempSync(join(tmpdir(), 'natal-test-'))
  const path = join(directory, 'event.sqlite')
  const settings: Config = {
    directory, origin, secret: 'synthetic-secret-for-isolated-tests-only', production: false,
    secure: false, trustProxy: false, port: 4173, maxImages: 3, maxUpload: 12 * 1024 * 1024,
    maxAudioSeconds: 120, ffmpeg: 'ffmpeg', ffprobe: 'ffprobe',
  }
  const db = openStore(path)
  seed(db, names)
  const people = active(db)
  for (const [index, person] of people.entries()) {
    db.prepare('UPDATE participants SET code_hash=? WHERE id=?').run(digest(settings.secret, 'code', codes[index]), person.id)
  }
  db.prepare('UPDATE event SET presenter_hash=?,ceremony_enabled=1 WHERE id=1').run(digest(settings.secret, 'code', presenter))
  return { db, settings, people, path }
}

export function sampleWav() {
  const size = 22050
  const wav = Buffer.alloc(44 + size)
  wav.write('RIFF')
  wav.writeUInt32LE(wav.length - 8, 4)
  wav.write('WAVEfmt ', 8)
  wav.writeUInt32LE(16, 16)
  wav.writeUInt16LE(1, 20)
  wav.writeUInt16LE(1, 22)
  wav.writeUInt32LE(22050, 24)
  wav.writeUInt32LE(44100, 28)
  wav.writeUInt16LE(2, 32)
  wav.writeUInt16LE(16, 34)
  wav.write('data', 36)
  wav.writeUInt32LE(size, 40)
  return wav
}
