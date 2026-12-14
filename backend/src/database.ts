import Database from 'better-sqlite3'
import { createHmac, randomInt, randomUUID } from 'node:crypto'
import { migrations } from './migrations.js'

export type Store = ReturnType<typeof openStore>
export type Participant = { id: string; name: string; result_revealed_at: string | null }
export type Event = {
  name: string; year: number; event_date: string | null; timezone: string; minimum: number;
  maximum: number; welcome: string; audio: number; draw_enabled: number; draw_version: number;
  drawn_at: string | null; ceremony_enabled: number; presenter_hash: string | null
}
export class AppError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export function openStore(path: string) {
  const db = new Database(path)
  db.pragma('foreign_keys = ON')
  db.pragma('journal_mode = WAL')
  db.transaction(() => {
    const version = db.pragma('user_version', { simple: true }) as number
    if (version > migrations.length) throw new Error('O banco pertence a uma versão mais nova da aplicação.')
    for (const [index, migration] of migrations.entries()) {
      if (index < version) continue
      db.exec(migration)
      db.pragma('user_version = ' + (index + 1))
    }
  }).immediate()
  return db
}

export const event = (db: Store) => db.prepare('SELECT * FROM event WHERE id=1').get() as Event
export const active = (db: Store) => db.prepare('SELECT id,name,result_revealed_at FROM participants WHERE active=1 ORDER BY created_at,rowid').all() as Participant[]
export const digest = (secret: string, scope: string, value: string) =>
  createHmac('sha256', secret).update(scope + ':' + value).digest('hex')
export const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export const normalizeCode = (code: string) => code.replace(/\s/g, '').toUpperCase()

export function issueCode(db: Store, secret: string) {
  for (;;) {
    const code = Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join('')
    const hash = digest(secret, 'code', code)
    if (!db.prepare('SELECT 1 FROM participants WHERE code_hash=? UNION SELECT 1 FROM event WHERE presenter_hash=?').get(hash, hash)) return { code, hash }
  }
}

export function addParticipant(db: Store, name: string, seedKey: string | null = null) {
  const id = randomUUID()
  db.prepare('INSERT INTO participants(id,name,seed_key) VALUES (?,?,?)').run(id, name, seedKey)
  return id
}

export function seed(db: Store, names: string[]) {
  db.transaction(() => {
    for (const [index, name] of names.entries()) {
      const key = 'initial-2026-' + (index + 1)
      if (!db.prepare('SELECT 1 FROM participants WHERE seed_key=?').get(key)) {
        assertEditable(db)
        addParticipant(db, name, key)
      }
    }
  }).immediate()
}

export function assertEditable(db: Store) {
  if (event(db).drawn_at) throw new AppError(409, 'A lista está bloqueada pelo sorteio. Qualquer mudança exige uma decisão administrativa explícita.')
}

export function checkDraw(db: Store) {
  const settings = event(db)
  if (!settings.draw_enabled || settings.drawn_at) throw new AppError(409, 'O sorteio está indisponível ou já foi realizado.')
  const ids = active(db).map(person => person.id)
  if (ids.length < 2) throw new AppError(400, 'Cadastre pelo menos duas pessoas.')
  return ids
}

export function draw(db: Store) {
  return db.transaction(() => {
    const givers = checkDraw(db)
    let receivers: string[]
    do {
      receivers = [...givers]
      for (let index = receivers.length - 1; index > 0; index--) {
        const other = randomInt(index + 1)
        const receiver = receivers[index]
        receivers[index] = receivers[other]
        receivers[other] = receiver
      }
    } while (receivers.some((receiver, index) => receiver === givers[index]))
    const insert = db.prepare('INSERT INTO assignments(giver,receiver) VALUES (?,?)')
    for (const [index, giver] of givers.entries()) insert.run(giver, receivers[index])
    db.prepare('UPDATE event SET draw_version=draw_version+1, drawn_at=CURRENT_TIMESTAMP WHERE id=1').run()
    return givers.length
  }).immediate()
}

export function invalidateDraw(db: Store) {
  db.transaction(() => {
    if (db.prepare('SELECT 1 FROM participants WHERE result_revealed_at IS NOT NULL UNION SELECT 1 FROM rounds WHERE revealed_at IS NOT NULL').get()) {
      throw new AppError(409, 'Já houve uma revelação. O sorteio está bloqueado.')
    }
    db.exec("DELETE FROM rounds; UPDATE ceremony SET stage='waiting',current=NULL,revision=revision+1; DELETE FROM assignments; UPDATE event SET drawn_at=NULL")
  }).immediate()
}

export function getAssignment(db: Store, id: string, reveal = false) {
  return db.transaction(() => {
    const found = db.prepare(`SELECT receiver.id, receiver.name, giver.result_revealed_at AS revealed
      FROM assignments a JOIN participants giver ON giver.id=a.giver
      JOIN participants receiver ON receiver.id=a.receiver WHERE giver.id=?`).get(id) as
      { id: string; name: string; revealed: string | null } | undefined
    if (!found || (!reveal && !found.revealed) || (reveal && !found.revealed && !event(db).draw_enabled)) {
      throw new AppError(409, 'A revelação ainda não está disponível. Volte em breve!')
    }
    if (reveal && !found.revealed) {
      db.prepare('UPDATE participants SET result_revealed_at=CURRENT_TIMESTAMP,onboarding_completed_at=CURRENT_TIMESTAMP WHERE id=?').run(id)
    }
    return { id: found.id, name: found.name }
  })[reveal ? 'immediate' : 'deferred']()
}
