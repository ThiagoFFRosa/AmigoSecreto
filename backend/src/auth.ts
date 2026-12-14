import { randomBytes } from 'node:crypto'
import type { Request, Response } from 'express'
import { AppError, digest, event, normalizeCode, type Store } from './database.js'
import type { Config } from './config.js'

type Role = 'participant' | 'presenter'
const lifetime = 14 * 24 * 60 * 60 * 1000

export function authentication(db: Store, config: Config) {
  const cookieName = config.secure ? '__Host-natal' : 'natal'
  const options = { httpOnly: true, secure: config.secure, sameSite: 'lax' as const, path: '/' }
  const tokenHash = (req: Request) => {
    const cookie = req.headers.cookie?.match(new RegExp('(?:^|;\\s*)' + cookieName + '=([a-f0-9]{64})(?:;|$)'))
    return cookie ? digest(config.secret, 'session', cookie[1]) : ''
  }
  const logout = (req: Request, res: Response) => {
    db.prepare('DELETE FROM sessions WHERE token_hash=?').run(tokenHash(req))
    res.clearCookie(cookieName, options)
  }
  function login(req: Request, res: Response, code: string, role: Role) {
    const encoded = digest(config.secret, 'code', normalizeCode(code))
    const participant = role === 'participant'
      ? db.prepare('SELECT id FROM participants WHERE active=1 AND code_hash=?').get(encoded) as { id: string } | undefined
      : undefined
    if (role === 'participant' ? !participant : event(db).presenter_hash !== encoded) {
      throw new AppError(401, 'Código inválido ou substituído. Confira o seu convite.')
    }
    const now = Date.now()
    const token = randomBytes(32).toString('hex')
    db.transaction(() => {
      db.prepare('DELETE FROM sessions WHERE expires_at<=? OR token_hash=?').run(now, tokenHash(req))
      db.prepare('INSERT INTO sessions(token_hash,participant,role,expires_at) VALUES (?,?,?,?)')
        .run(digest(config.secret, 'session', token), participant?.id || null, role, now + lifetime)
      if (participant) db.prepare('UPDATE participants SET first_access_at=coalesce(first_access_at,CURRENT_TIMESTAMP) WHERE id=?').run(participant.id)
    }).immediate()
    res.cookie(cookieName, token, { ...options, maxAge: lifetime })
  }
  function requireRole(req: Request, role: Role) {
    const identity = db.prepare(`SELECT s.participant FROM sessions s LEFT JOIN participants p ON p.id=s.participant
      WHERE s.token_hash=? AND s.expires_at>? AND s.role=? AND (s.role='presenter' OR p.active=1)`)
      .get(tokenHash(req), Date.now(), role) as { participant: string } | undefined
    if (!identity) throw new AppError(401, 'Sua sessão expirou. Entre novamente com seu código.')
    return identity.participant
  }
  return { login, logout, requireRole }
}
