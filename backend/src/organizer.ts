import { randomBytes, timingSafeEqual } from 'node:crypto'
import { Router, type Request, type RequestHandler } from 'express'
import { z } from 'zod'
import type { Config } from './config.js'
import { AppError, addParticipant, assertEditable, digest, draw, event, issueCode, type Store } from './database.js'

export function createOrganizerCode(db: Store, secret: string) {
  const code = randomBytes(18).toString('base64url')
  db.transaction(() => {
    db.prepare('UPDATE event SET organizer_hash=? WHERE id=1').run(digest(secret, 'organizer-code', code))
    db.prepare('DELETE FROM organizer_sessions').run()
  }).immediate()
  return code
}

const nameInput = z.object({ name: z.string().trim().min(1).max(90) })
const inviteInput = z.object({ replace: z.boolean() })
const drawInput = z.object({ confirm: z.literal(true), roster: z.string().length(64) })
const loginInput = z.object({ code: z.string().trim().min(1).max(64) })

export function organizerRoutes(db: Store, settings: Config, loginLimit: RequestHandler) {
  const router = Router()
  const cookie = settings.secure ? '__Host-natal-organizador' : 'natal-organizador'
  const cookieOptions = { httpOnly: true, secure: settings.secure, sameSite: 'strict' as const, path: '/' }
  const duration = 8 * 60 * 60 * 1000
  const session = (req: Request) => {
    const value = req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + cookie + '=([a-f0-9]{64})(?:;|$)'))
    return value ? digest(settings.secret, 'organizer-session', value[1]) : ''
  }
  const participants = () => db.prepare(`SELECT id, name, code_hash IS NOT NULL AS invited
    FROM participants WHERE active=1 ORDER BY created_at,rowid`).all() as { id: string; name: string; invited: number }[]
  const roster = (people = participants()) =>
    digest(settings.secret, 'organizer-roster', JSON.stringify(people.map(({ id, name }) => [id, name])))
  const findPerson = (id: string) => {
    const person = participants().find(person => person.id === id)
    if (!person) throw new AppError(404, 'Participante não encontrado.')
    return person
  }

  router.post('/auth', loginLimit, (req, res) => {
    const { code } = loginInput.parse(req.body)
    const token = randomBytes(32).toString('hex')
    db.transaction(() => {
      const row = db.prepare('SELECT organizer_hash FROM event WHERE id=1').get() as { organizer_hash: string | null }
      const hash = digest(settings.secret, 'organizer-code', code)
      if (!row.organizer_hash || !timingSafeEqual(Buffer.from(row.organizer_hash), Buffer.from(hash))) {
        throw new AppError(401, 'Confira o código do organizador.')
      }
      db.prepare('DELETE FROM organizer_sessions WHERE expires_at<=? OR token_hash=?').run(Date.now(), session(req))
      db.prepare('INSERT INTO organizer_sessions VALUES (?,?)')
        .run(digest(settings.secret, 'organizer-session', token), Date.now() + duration)
    }).immediate()
    res.cookie(cookie, token, { ...cookieOptions, maxAge: duration }).sendStatus(204)
  })

  router.use((req, _res, next) => {
    const found = db.prepare('SELECT 1 FROM organizer_sessions WHERE token_hash=? AND expires_at>?').get(session(req), Date.now())
    if (!found) throw new AppError(401, 'Entre com o código do organizador.')
    next()
  })
  router.post('/logout', (req, res) => {
    db.prepare('DELETE FROM organizer_sessions WHERE token_hash=?').run(session(req))
    res.clearCookie(cookie, cookieOptions).sendStatus(204)
  })
  router.get('/state', (_req, res) => {
    const people = participants()
    const { name, year, drawn_at, draw_enabled, draw_version } = event(db)
    res.json({ name, year, drawn: !!drawn_at, enabled: !!draw_enabled, version: draw_version, roster: roster(people),
      participants: people.map(person => ({ ...person, invited: !!person.invited })) })
  })
  router.post('/participants', (req, res) => {
    const { name } = nameInput.parse(req.body)
    db.transaction(() => { assertEditable(db); addParticipant(db, name) }).immediate()
    res.sendStatus(204)
  })
  router.put('/participants/:id', (req, res) => {
    const { name } = nameInput.parse(req.body)
    db.transaction(() => {
      assertEditable(db)
      db.prepare('UPDATE participants SET name=? WHERE id=?').run(name, findPerson(req.params.id).id)
    }).immediate()
    res.sendStatus(204)
  })
  router.delete('/participants/:id', (req, res) => {
    db.transaction(() => {
      assertEditable(db)
      const { id } = findPerson(req.params.id)
      db.prepare('UPDATE participants SET active=0,code_hash=NULL WHERE id=?').run(id)
      db.prepare('DELETE FROM sessions WHERE participant=?').run(id)
    }).immediate()
    res.sendStatus(204)
  })
  router.post('/participants/:id/invite', (req, res) => {
    const { replace } = inviteInput.parse(req.body)
    const invitation = db.transaction(() => {
      const { id, name, invited } = findPerson(req.params.id)
      if (!!invited !== replace) throw new AppError(409, 'O convite mudou. Atualize a lista antes de tentar novamente.')
      const { code, hash } = issueCode(db, settings.secret)
      db.prepare('UPDATE participants SET code_hash=? WHERE id=?').run(hash, id)
      db.prepare('DELETE FROM sessions WHERE participant=?').run(id)
      return { name, code, url: new URL('/', settings.origin).href }
    }).immediate()
    res.json(invitation)
  })
  router.post('/draw', (req, res) => {
    const confirmation = drawInput.parse(req.body)
    const count = db.transaction(() => {
      if (confirmation.roster !== roster()) throw new AppError(409, 'A lista mudou. Confira os participantes antes de confirmar.')
      return draw(db)
    }).immediate()
    res.json({ count })
  })
  router.post('/draw/reset', (req, res) => {
    const { version } = z.object({ confirm: z.literal(true), version: z.number().int().positive() }).parse(req.body)
    db.transaction(() => {
      const current = event(db)
      if (!current.drawn_at || current.draw_version !== version) {
        throw new AppError(409, 'O sorteio mudou. Atualize o painel antes de tentar novamente.')
      }
      db.exec(`
        DELETE FROM rounds;
        UPDATE ceremony SET stage='waiting',current=NULL,revision=revision+1;
        DELETE FROM assignments;
        UPDATE participants SET result_revealed_at=NULL,onboarding_completed_at=NULL,experience_step=0;
        UPDATE event SET drawn_at=NULL WHERE id=1;
      `)
    }).immediate()
    res.sendStatus(204)
  })
  return router
}
