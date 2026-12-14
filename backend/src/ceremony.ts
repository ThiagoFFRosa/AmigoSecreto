import { randomInt } from 'node:crypto'
import { AppError, event, type Store } from './database.js'

export type Stage = 'waiting' | 'speech' | 'delivery' | 'finished'
export type Action = 'next' | 'reveal' | 'complete'
const expected: Record<Action, Stage> = { next: 'waiting', reveal: 'speech', complete: 'delivery' }

const state = (db: Store) => db.prepare('SELECT stage,revision,current FROM ceremony WHERE id=1').get() as
  { stage: Stage; revision: number; current: string | null }

export function ceremonyState(db: Store) {
  const { stage, revision, current } = state(db)
  const remaining = db.prepare('SELECT p.id,p.name FROM assignments a JOIN participants p ON p.id=a.giver LEFT JOIN rounds r ON r.participant=a.giver WHERE r.participant IS NULL').all() as { id: string; name: string }[]
  const giver = current ? (db.prepare('SELECT name FROM participants WHERE id=?').get(current) as { name: string }).name : null
  const receiver = stage === 'delivery' ? (db.prepare('SELECT p.name FROM assignments a JOIN participants p ON p.id=a.receiver WHERE a.giver=?').get(current) as { name: string }).name : null
  const { delivered } = db.prepare('SELECT count(delivered_at) AS delivered FROM rounds').get() as { delivered: number }
  return { stage, revision, giver, receiver, delivered, remaining: remaining.length, names: remaining.map(person => person.name) }
}

export function advanceCeremony(db: Store, action: Action, revision: number) {
  return db.transaction(() => {
    if (!event(db).ceremony_enabled || !event(db).drawn_at) throw new AppError(409, 'A cerimônia ainda não está disponível.')
    let { stage, current } = state(db)
    if (state(db).revision !== revision || stage !== expected[action]) throw new AppError(409, 'A cerimônia avançou em outro acesso. O estado foi atualizado.')
    if (action === 'next') {
      const eligible = db.prepare('SELECT giver FROM assignments WHERE giver NOT IN (SELECT participant FROM rounds)').all() as { giver: string }[]
      if (!eligible.length) throw new AppError(409, 'Todos os presentes já foram entregues.')
      current = eligible[randomInt(eligible.length)].giver
      db.prepare('INSERT INTO rounds(participant,sequence) SELECT ?,count(*)+1 FROM rounds').run(current)
      stage = 'speech'
    } else if (action === 'reveal') {
      db.prepare('UPDATE rounds SET revealed_at=CURRENT_TIMESTAMP WHERE participant=?').run(current)
      stage = 'delivery'
    } else {
      db.prepare('UPDATE rounds SET delivered_at=CURRENT_TIMESTAMP WHERE participant=?').run(current)
      current = null
      stage = db.prepare('SELECT 1 FROM assignments WHERE giver NOT IN (SELECT participant FROM rounds)').get() ? 'waiting' : 'finished'
    }
    db.prepare('UPDATE ceremony SET stage=?,current=?,revision=revision+1 WHERE id=1').run(stage, current)
    return ceremonyState(db)
  }).immediate()
}
