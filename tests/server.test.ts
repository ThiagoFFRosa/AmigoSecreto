import { rmSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import sharp from 'sharp'
import request from 'supertest'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createApp } from '../backend/src/app'
import { active, addParticipant, assertEditable, digest, draw, event, invalidateDraw, openStore, seed } from '../backend/src/database'
import { codes, fixture, names, presenter, sampleWav } from './fixture'

let data: ReturnType<typeof fixture>
let server: ReturnType<typeof createApp>

beforeEach(() => { data = fixture(); server = createApp(data.db, data.settings) })
afterEach(() => { data.db.close(); rmSync(data.settings.directory, { recursive: true, force: true }) })
const mutation = (call: request.Test) => call.set('Origin', 'http://localhost:5173').set('X-Natal-Request', '1')
async function signIn(index: number) {
  const agent = request.agent(server)
  const response = await mutation(agent.post('/api/auth/code')).send({ code: codes[index].toLowerCase() + ' ' }).expect(204)
  expect(response.headers['set-cookie'][0]).toMatch(/HttpOnly.*SameSite=Lax/)
  return agent
}

describe('sorteio e persistência', () => {
  it('inclui todos os ativos uma vez, ignora inativos e preserva o sorteio ao reabrir o banco', () => {
    const id = addParticipant(data.db, 'Pessoa inativa')
    data.db.prepare('UPDATE participants SET active=0 WHERE id=?').run(id)
    seed(data.db, names)
    expect(draw(data.db)).toBe(names.length)
    const signature = (db: typeof data.db) => createHash('sha256').update(JSON.stringify(db.prepare('SELECT * FROM assignments ORDER BY giver').all())).digest('hex')
    const rows = data.db.prepare('SELECT giver,receiver FROM assignments').all() as { giver: string; receiver: string }[]
    expect(new Set(rows.map(row => row.giver))).toEqual(new Set(active(data.db).map(person => person.id)))
    expect(new Set(rows.map(row => row.receiver))).toEqual(new Set(active(data.db).map(person => person.id)))
    expect(rows.every(row => row.giver !== row.receiver)).toBe(true)
    expect(() => draw(data.db)).toThrow()
    expect(() => assertEditable(data.db)).toThrow()
    expect(() => seed(data.db, names)).not.toThrow()
    const before = signature(data.db)
    data.db.close()
    data.db = openStore(data.path)
    expect(signature(data.db)).toBe(before)
  })
  it('exige duas pessoas e só permite invalidar antes da primeira revelação', async () => {
    data.db.exec('UPDATE participants SET active=0')
    expect(() => draw(data.db)).toThrow()
    data.db.exec('UPDATE participants SET active=1')
    draw(data.db); invalidateDraw(data.db); draw(data.db)
    const agent = await signIn(0)
    await mutation(agent.post('/api/me/reveal')).expect(200)
    expect(() => invalidateDraw(data.db)).toThrow()
    expect(event(data.db).draw_version).toBe(2)
  })
})

describe('sessões e privacidade', () => {
  it('bloqueia CSRF, código inválido e sessão expirada; permite trocar de pessoa', async () => {
    await request(server).post('/api/auth/code').send({ code: codes[0] }).expect(403)
    await mutation(request(server).post('/api/auth/code')).send({ code: 'INVALIDO' }).expect(401)
    const agent = await signIn(0)
    await agent.get('/api/me').expect(200).expect(({ body }) => expect(body.name).toBe(names[0]))
    await mutation(agent.post('/api/auth/code')).send({ code: codes[1] }).expect(204)
    await agent.get('/api/me').expect(200).expect(({ body }) => expect(body.name).toBe(names[1]))
    expect(data.db.prepare('SELECT count(*) AS total FROM sessions').get()).toEqual({ total: 1 })
    data.db.exec('UPDATE sessions SET expires_at=0')
    await agent.get('/api/me').expect(401)
    data.db.prepare('UPDATE participants SET code_hash=? WHERE id=?').run(digest(data.settings.secret, 'code', 'NOVCODE9'), data.people[1].id)
    await mutation(agent.post('/api/auth/code')).send({ code: codes[1] }).expect(401)
  })
  it('aplica rate limit após tentativas inválidas', async () => {
    for (let count = 0; count < 25; count++) await mutation(request(server).post('/api/auth/code')).send({ code: 'INVALIDO' }).expect(401)
    await mutation(request(server).post('/api/auth/code')).send({ code: codes[0] }).expect(429)
  })
  it('envia apenas um resultado depois do clique e rejeita sessão de participante na cerimônia', async () => {
    const agent = await signIn(0)
    await mutation(agent.post('/api/me/reveal')).expect(409)
    draw(data.db)
    await agent.get('/api/me/assignment').expect(409)
    await agent.get('/api/assignments').expect(404)
    await agent.get('/api/ceremony/state').expect(401)
    await mutation(agent.post('/api/ceremony/auth')).send({ code: codes[0] }).expect(401)
    const first = await mutation(agent.post('/api/me/reveal')).expect(200).expect('Cache-Control', 'private, no-store')
    expect(Object.keys(first.body)).toEqual(['name', 'wish'])
    await mutation(agent.post('/api/me/reveal')).expect(200, first.body)
    await agent.get('/api/me/assignment').expect(200, first.body)
    await mutation(agent.post('/api/auth/logout')).expect(204)
    await agent.get('/api/me/assignment').expect(401)
    const publicOutput = await request(server).get('/api/event/public').expect(200)
    for (const name of names) expect(publicOutput.text).not.toContain(name)
  })
})

describe('pedidos e mídias', () => {
  const photo = () => sharp({ create: { width: 20, height: 20, channels: 3, background: '#a02244' } }).png().toBuffer()
  const manifest = (revision: number, status = 'CUSTOM', text = '', retain: string[] = []) => ({ revision, status, text, retain })

  it('grava todos os estados e evita sobrescrever uma edição concorrente', async () => {
    const agent = await signIn(0)
    await agent.get('/api/me/wish').expect(200).expect(({ body }) => expect(body.status).toBe('PENDING'))
    await mutation(agent.put('/api/me/wish')).send(manifest(0, 'CUSTOM', 'Cachecol <b>verde</b>')).expect(200)
      .expect(({ body }) => expect(body.text).toBe('Cachecol <b>verde</b>'))
    await mutation(agent.put('/api/me/wish')).send(manifest(0, 'SURPRISE')).expect(409)
    await mutation(agent.put('/api/me/wish')).send(manifest(1, 'SURPRISE')).expect(200)
      .expect(({ body }) => expect(body.status).toBe('SURPRISE'))
    await mutation(agent.put('/api/me/wish')).send(manifest(2, 'PENDING')).expect(200)
    await mutation(agent.put('/api/me/wish')).send(manifest(3)).expect(400)
  })

  it('aceita foto, combina texto e áudio, protege acesso por sessão/revelação e permite remoção', async () => {
    draw(data.db)
    const assigned = data.db.prepare('SELECT receiver FROM assignments WHERE giver=?').get(data.people[0].id) as { receiver: string }
    const receiverIndex = data.people.findIndex(person => person.id === assigned.receiver)
    const owner = await signIn(receiverIndex)
    const giver = await signIn(0)
    const stranger = await signIn([1, 2, 3].find(index => index !== receiverIndex)!)
    const imageResponse = await mutation(owner.put('/api/me/wish')).field('wish', JSON.stringify(manifest(0)))
      .attach('image', await photo(), 'present.png').expect(200)
    const photoId = imageResponse.body.media[0].id
    const imageUrl = '/api/media/' + photoId
    await request(server).get(imageUrl).expect(401)
    await giver.get(imageUrl).expect(404)
    await stranger.get(imageUrl).expect(404)
    await owner.get(imageUrl).expect(200).expect('Content-Type', 'image/webp')
    const mixed = await mutation(owner.put('/api/me/wish')).field('wish', JSON.stringify(manifest(1, 'CUSTOM', 'Presente', [photoId])))
      .attach('audio', sampleWav(), 'recado.wav').expect(200)
    expect(mixed.body.media).toHaveLength(2)
    const audioId = mixed.body.media.find((item: { kind: string }) => item.kind === 'audio').id
    await mutation(giver.post('/api/me/reveal')).expect(200).expect(({ body }) => expect(body.wish.text).toBe('Presente'))
    await giver.get(imageUrl).expect(200)
    await giver.get('/api/media/' + audioId).set('Range', 'bytes=0-15').expect(206).expect('Content-Type', 'audio/mp4')
    await mutation(stranger.put('/api/me/wish')).send(manifest(0, 'CUSTOM', '', [photoId])).expect(400)
    await mutation(owner.put('/api/me/wish')).send(manifest(2, 'CUSTOM', '', [audioId])).expect(200)
    await giver.get(imageUrl).expect(404)
    await giver.get('/api/me/assignment').expect(200).expect(({ body }) => expect(body.wish.media).toHaveLength(1))
  }, 20000)

  it('recusa formatos inválidos sem alterar o pedido', async () => {
    const agent = await signIn(0)
    await mutation(agent.put('/api/me/wish')).field('wish', JSON.stringify(manifest(0)))
      .attach('image', Buffer.from('invalid'), 'fake.png').expect(415)
    await mutation(agent.put('/api/me/wish')).field('wish', JSON.stringify(manifest(0)))
      .attach('audio', Buffer.from('invalid'), 'fake.wav').expect(415)
    await agent.get('/api/me/wish').expect(200).expect(({ body }) => expect(body.revision).toBe(0))
  }, 20000)

  it('inclui mídias e pedidos em um backup consistente com WAL ativo', async () => {
    const agent = await signIn(0)
    const saved = await mutation(agent.put('/api/me/wish')).field('wish', JSON.stringify(manifest(0)))
      .attach('image', await photo(), 'presente.png').expect(200)
    const snapshot = join(data.settings.directory, 'snapshot.sqlite')
    await data.db.backup(snapshot)
    await mutation(agent.put('/api/me/wish')).send(manifest(1, 'PENDING')).expect(200)
    const restored = openStore(snapshot)
    try {
      expect(restored.pragma('integrity_check', { simple: true })).toBe('ok')
      const media = restored.prepare('SELECT id,length(content) AS size FROM media').get() as { id: string; size: number }
      expect(media.id).toBe(saved.body.media[0].id)
      expect(media.size).toBeGreaterThan(0)
      expect(data.db.prepare('SELECT 1 FROM media').get()).toBeUndefined()
    } finally { restored.close() }
  })
})

it('persiste a cerimônia e serializa cliques simultâneos sem antecipar nomes', async () => {
  draw(data.db)
  const agent = request.agent(server)
  await mutation(agent.post('/api/ceremony/auth')).send({ code: presenter }).expect(204)
  const pair = await Promise.all([0, 0].map(revision => mutation(agent.post('/api/ceremony/next')).send({ revision })))
  expect(pair.map(item => item.status).sort()).toEqual([200, 409])
  let current = (await agent.get('/api/ceremony/state').expect(200)).body
  expect(current.receiver).toBeNull()
  const visited = new Set<string>()
  for (let index = 0; index < names.length; index++) {
    expect(visited.has(current.giver)).toBe(false)
    visited.add(current.giver)
    const revealed = await mutation(agent.post('/api/ceremony/reveal')).send({ revision: current.revision }).expect(200)
    expect(revealed.body.receiver).toBeTruthy()
    const giver = data.people.find(person => person.name === current.giver)!
    const receiver = data.db.prepare('SELECT name FROM participants WHERE id=(SELECT receiver FROM assignments WHERE giver=?)').get(giver.id)
    expect(receiver).toEqual({ name: revealed.body.receiver })
    await agent.get('/api/ceremony/state').expect(200, revealed.body)
    const completed = await mutation(agent.post('/api/ceremony/complete')).send({ revision: revealed.body.revision }).expect(200)
    if (index === names.length - 1) {
      expect(completed.body.stage).toBe('finished')
      expect(completed.body.delivered).toBe(names.length)
    } else current = (await mutation(agent.post('/api/ceremony/next')).send({ revision: completed.body.revision }).expect(200)).body
  }
  expect(() => invalidateDraw(data.db)).toThrow()
})
