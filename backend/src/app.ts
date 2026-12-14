import { existsSync } from 'node:fs'
import { resolve } from 'node:path'
import express, { type ErrorRequestHandler, type Request, type Response } from 'express'
import { rateLimit } from 'express-rate-limit'
import helmet from 'helmet'
import multer from 'multer'
import { z } from 'zod'
import { authentication } from './auth.js'
import { advanceCeremony, ceremonyState } from './ceremony.js'
import type { Config } from './config.js'
import { AppError, event, getAssignment, type Participant, type Store } from './database.js'
import { organizerRoutes } from './organizer.js'
import { audio, getWish, image, saveWish } from './wishes.js'

const credentials = z.object({ code: z.string().min(1).max(64) })
const revision = z.object({ revision: z.number().int().nonnegative() })
const wishInput = revision.extend({
  status: z.enum(['PENDING','CUSTOM','SURPRISE']),
  text: z.string().max(1200),
  retain: z.array(z.uuid()).max(7),
})

function responseMedia(req: Request, res: Response, content: Buffer, mime: string) {
  res.type(mime).set('Accept-Ranges', 'bytes')
  const range = req.range(content.length)
  if (range === -1) {
    res.status(416).set('Content-Range', 'bytes */' + content.length).end()
    return
  }
  if (typeof range !== 'number' && range?.type === 'bytes' && range.length === 1) {
    const { start, end } = range[0]
    res.status(206).set('Content-Range', 'bytes ' + start + '-' + end + '/' + content.length).send(content.subarray(start, end + 1))
    return
  }
  res.send(content)
}

export function createApp(db: Store, config: Config) {
  const app = express()
  app.disable('x-powered-by')
  if (config.trustProxy) app.set('trust proxy', 1)
  app.use(helmet({
    hsts: config.secure ? undefined : false,
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: { directives: {
      'img-src': ["'self'", 'blob:', 'data:'], 'media-src': ["'self'", 'blob:'],
      'upgrade-insecure-requests': config.secure ? [] : null,
    } },
  }))
  app.use((_req, res, next) => { res.set('X-Robots-Tag', 'noindex, nofollow'); next() })
  app.use('/api', (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        (req.get('X-Natal-Request') !== '1' || req.get('Origin') !== config.origin)) {
      next(new AppError(403, 'Abra o site pelo endereço do convite e tente novamente.'))
      return
    }
    next()
  })
  app.use('/api', express.json({ limit: '24kb' }))
  const loginLimit = rateLimit({
    windowMs: 15 * 60_000, limit: 25, standardHeaders: 'draft-8', legacyHeaders: false, skipSuccessfulRequests: true,
    message: { error: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.' },
  })
  const uploadLimit = rateLimit({
    windowMs: 60_000, limit: 12, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Aguarde um instante antes de enviar mais arquivos.' },
  })
  const auth = authentication(db, config)
  app.use('/api/organizer', organizerRoutes(db, config, loginLimit))
  const me = (req: Request) => auth.requireRole(req, 'participant')
  const presenter = (req: Request) => {
    auth.requireRole(req, 'presenter')
    if (!event(db).ceremony_enabled) throw new AppError(409, 'A cerimônia ainda não está disponível.')
  }

  app.get('/api/health', (_req, res) => { db.prepare('SELECT 1').get(); res.json({ status: 'ok' }) })
  app.get('/api/event/public', (_req, res) => {
    const data = event(db)
    res.json({ name: data.name, year: data.year, date: data.event_date, timezone: data.timezone, minimum: data.minimum,
      maximum: data.maximum, welcome: data.welcome, audio: !!data.audio, maxImages: config.maxImages, maxUpload: config.maxUpload })
  })
  app.post('/api/auth/code', loginLimit, (req, res) => {
    auth.login(req, res, credentials.parse(req.body).code, 'participant')
    res.sendStatus(204)
  })
  app.post('/api/auth/logout', (req, res) => { auth.logout(req, res); res.sendStatus(204) })
  app.get('/api/me', (req, res) => {
    const participant = db.prepare('SELECT name,result_revealed_at,experience_step FROM participants WHERE id=?').get(me(req)) as
      Participant & { experience_step: number }
    const settings = event(db)
    res.json({ name: participant.name, revealed: !!participant.result_revealed_at,
      available: !!settings.drawn_at && !!settings.draw_enabled, step: participant.experience_step })
  })
  app.put('/api/me/experience', (req, res) => {
    const step = z.object({ step: z.number().int().min(0).max(5) }).parse(req.body).step
    db.prepare('UPDATE participants SET experience_step=max(experience_step,?) WHERE id=?').run(step, me(req))
    res.sendStatus(204)
  })
  app.get('/api/me/wish', (req, res) => { res.json(getWish(db, me(req))) })
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { files: config.maxImages + 1, fileSize: config.maxUpload, fields: 1, fieldSize: 8192, parts: config.maxImages + 3 },
  }).fields([{ name: 'image', maxCount: config.maxImages }, { name: 'audio', maxCount: 1 }])
  app.put('/api/me/wish', (req, _res, next) => { me(req); next() }, uploadLimit, upload, async (req, res) => {
    const owner = me(req)
    let input = req.body
    if (req.is('multipart/form-data')) {
      try { input = JSON.parse(input.wish) }
      catch { throw new AppError(400, 'O pedido chegou em um formato inválido.') }
    }
    const validated = wishInput.parse(input)
    const files = req.files as Record<string, Express.Multer.File[]> | undefined
    const photos = await Promise.all((files?.image || []).map(file => image(file.buffer)))
    const recording = files?.audio?.[0]
    const converted = recording ? [await audio(recording.buffer, config)] : []
    me(req)
    res.json(saveWish(db, owner, validated, [...photos, ...converted], config))
  })
  const getResult = (req: Request, res: Response, reveal = false) => {
    const receiver = getAssignment(db, me(req), reveal)
    res.json({ name: receiver.name, wish: getWish(db, receiver.id) })
  }
  app.post('/api/me/reveal', (req, res) => getResult(req, res, true))
  app.get('/api/me/assignment', (req, res) => getResult(req, res))
  app.get('/api/media/:id', (req, res) => {
    const participant = me(req)
    if (!z.uuid().safeParse(req.params.id).success) throw new AppError(404, 'Mídia indisponível.')
    const media = db.prepare(`SELECT content,mime FROM media m WHERE m.id=? AND (m.owner=? OR EXISTS(
      SELECT 1 FROM assignments a JOIN participants p ON p.id=a.giver WHERE a.giver=? AND a.receiver=m.owner AND p.result_revealed_at IS NOT NULL
    ))`).get(req.params.id, participant, participant) as { content: Buffer; mime: string } | undefined
    if (!media) throw new AppError(404, 'Mídia indisponível.')
    responseMedia(req, res, media.content, media.mime)
  })
  app.post('/api/ceremony/auth', loginLimit, (req, res) => {
    if (!event(db).ceremony_enabled) throw new AppError(409, 'A cerimônia ainda não está disponível.')
    auth.login(req, res, credentials.parse(req.body).code, 'presenter')
    res.sendStatus(204)
  })
  app.get('/api/ceremony/state', (req, res) => {
    presenter(req)
    res.json(ceremonyState(db))
  })
  for (const action of ['next', 'reveal', 'complete'] as const) {
    app.post('/api/ceremony/' + action, (req, res) => {
      presenter(req)
      res.json(advanceCeremony(db, action, revision.parse(req.body).revision))
    })
  }
  app.use('/api', (_req, _res, next) => next(new AppError(404, 'Este caminho não está disponível.')))
  const build = resolve('frontend/dist')
  if (existsSync(resolve(build, 'index.html'))) {
    app.use(express.static(build))
    app.get(['/', '/live', '/live/ensaio', '/organizador'], (_req, res) => { res.sendFile(resolve(build, 'index.html')) })
  }
  const errors: ErrorRequestHandler = (error, _req, res, next) => {
    if (res.headersSent) { next(error); return }
    if (error instanceof AppError) { res.status(error.status).json({ error: error.message }); return }
    if (error instanceof multer.MulterError) {
      res.status(413).json({ error: 'O arquivo passou do limite ou há arquivos demais.' })
      return
    }
    if (error instanceof z.ZodError || error.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'Confira os dados e tente novamente.' })
      return
    }
    if (error.type === 'entity.too.large') { res.status(413).json({ error: 'O conteúdo passou do limite.' }); return }
    res.status(500).json({ error: 'Algo deu errado no servidor. Tente novamente em instantes.' })
  }
  app.use(errors)
  return app
}
