import { rmSync } from 'node:fs'
import request from 'supertest'
import { expect, it } from 'vitest'
import { createApp } from '../backend/src/app'
import { createOrganizerCode } from '../backend/src/organizer'
import { codes, fixture, presenter } from './fixture'

it('protege a lista e os convites e só registra o sorteio após confirmar a lista atual', async () => {
  const { db, settings, people } = fixture()
  try {
    const service = createApp(db, settings)
    const agent = request.agent(service)
    const auth = (call: request.Test) => call.set('Origin', settings.origin).set('X-Natal-Request', '1')
    await agent.get('/api/organizer/state').expect(401)
    await auth(agent.post('/api/auth/code')).send({ code: codes[0] }).expect(204)
    await agent.get('/api/organizer/state').expect(401)
    await auth(agent.post('/api/ceremony/auth')).send({ code: presenter }).expect(204)
    await agent.get('/api/organizer/state').expect(401)
    const code = createOrganizerCode(db, settings.secret)
    await agent.post('/api/organizer/auth').send({ code }).expect(403)
    await auth(agent.post('/api/organizer/auth')).send({ code }).expect(204)
    const before = await agent.get('/api/organizer/state').expect(200)
    expect(before.body.drawn).toBe(false)
    expect(before.body.participants).toHaveLength(people.length)
    expect(before.text).not.toContain(codes[0])
    await auth(agent.post('/api/organizer/draw')).send({ roster: before.body.roster }).expect(400)
    await auth(agent.post('/api/organizer/participants')).send({ name: 'Noel' }).expect(204)
    await auth(agent.post('/api/organizer/draw')).send({ confirm: true, roster: before.body.roster }).expect(409)
    const state = await agent.get('/api/organizer/state').expect(200)
    const noel = state.body.participants.find((person: { name: string }) => person.name === 'Noel')
    const invitation = await auth(agent.post('/api/organizer/participants/' + noel.id + '/invite')).send({ replace: false }).expect(200)
    expect(invitation.body.code).toHaveLength(8)
    expect(invitation.body.url).toBe(settings.origin + '/')
    await auth(agent.post('/api/organizer/participants/' + noel.id + '/invite')).send({ replace: false }).expect(409)
    await agent.get('/api/organizer/state').expect(200).expect(response => {
      expect(response.text).not.toContain(invitation.body.code)
    })
    await auth(agent.post('/api/organizer/draw')).send({ confirm: true, roster: state.body.roster }).expect(200, { count: people.length + 1 })
    const guest = request.agent(service)
    await auth(guest.post('/api/auth/code')).send({ code: invitation.body.code }).expect(204)
    await guest.get('/api/me').expect(200).expect(response => {
      expect(response.body).toMatchObject({ name: 'Noel', available: true })
    })
    await auth(agent.post('/api/organizer/draw')).send({ confirm: true, roster: state.body.roster }).expect(409)
    await auth(agent.delete('/api/organizer/participants/' + noel.id)).expect(409)
    await agent.get('/api/organizer/state').expect(200).expect(response => {
      expect(response.body.drawn).toBe(true)
      expect(response.body.participants.every((person: object) => Object.keys(person).sort().join(',') === 'id,invited,name')).toBe(true)
    })
    createOrganizerCode(db, settings.secret)
    await agent.get('/api/organizer/state').expect(401)
  } finally {
    db.close()
    rmSync(settings.directory, { recursive: true, force: true })
  }
})
