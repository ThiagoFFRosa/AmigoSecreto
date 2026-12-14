import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import Database from 'better-sqlite3'
import { z } from 'zod'
import { config, type Config } from './config.js'
import { ceremonyState } from './ceremony.js'
import { active, addParticipant, assertEditable, checkDraw, draw, event, invalidateDraw, issueCode, openStore, seed, type Store } from './database.js'
import { migrations } from './migrations.js'
import { createOrganizerCode } from './organizer.js'

const [command = 'help', ...provided] = process.argv.slice(2)
const args = provided.filter(value => !value.startsWith('--'))
const nameInput = z.string().trim().min(1).max(90)
const show = console.log

function confirm() {
  if (!provided.includes('--confirmar')) throw new Error('Repita o comando com --confirmar para autorizar a operação.')
}
function directory(settings: Config, name: string) {
  const path = join(settings.directory, name)
  mkdirSync(path, { recursive: true, mode: 0o700 })
  return path
}
function stamp() { return new Date().toISOString().replace(/[:.]/g, '-') }
function person(db: Store, id: string) {
  const row = active(db).find(item => item.id === id)
  if (!row) throw new Error('Participante ativo não encontrado.')
  return row
}

function exportCodes(db: Store, settings: Config, target?: string, presenter = false) {
  const label = presenter ? 'apresentador' : 'convites'
  const path = join(directory(settings, 'distribution'), label + '-' + stamp() + '.txt')
  const written = db.transaction(() => {
    const people = presenter ? [{ id: '', name: 'Apresentador' }] : target ? [person(db, target)] :
      db.prepare('SELECT id,name FROM participants WHERE active=1 AND code_hash IS NULL').all() as { id: string; name: string }[]
    if (!people.length) return 0
    const messages = people.map(person => {
      const { code, hash } = issueCode(db, settings.secret)
      if (presenter) {
        db.prepare('UPDATE event SET presenter_hash=? WHERE id=1').run(hash)
        db.prepare("DELETE FROM sessions WHERE role='presenter'").run()
      } else {
        db.prepare('UPDATE participants SET code_hash=? WHERE id=?').run(hash, person.id)
        db.prepare('DELETE FROM sessions WHERE participant=?').run(person.id)
      }
      const url = settings.origin + (presenter ? '/live' : '')
      return ['Olá, ' + person.name + '!', '', 'O Natal está chegando e nosso amigo secreto também!', '', 'Acesse ' + url,
        'Seu código secreto é ' + code, '', 'Guarde o código para você. Feliz Natal!'].join('\n')
    })
    writeFileSync(path, messages.join('\n\n────────────────────────\n\n') + '\n', { flag: 'wx', mode: 0o600 })
    return people.length
  }).immediate()
  show(written ? written + ' mensagem(ns) em ' + path : 'Todos os participantes ativos já têm código.')
}

const eventInput = z.object({
  name: nameInput.optional(), date: z.union([z.iso.datetime({ offset: true }), z.null()]).optional(),
  minimum: z.number().int().nonnegative().optional(), maximum: z.number().int().nonnegative().optional(),
  welcome: z.string().trim().min(1).max(350).optional(), audio: z.boolean().optional(),
  drawEnabled: z.boolean().optional(), ceremonyEnabled: z.boolean().optional(),
}).strict()

async function run() {
  if (command === 'help') {
    show('migrate | seed [arquivo.json] | participants:list | participants:add NOME | participants:edit ID NOME | participants:remove ID | codes:generate | codes:rotate ID | messages:export | event:configure JSON | draw:validate | draw:execute | draw:invalidate | status | ceremony:code | ceremony:status | organizer:code | backup:create | backup:restore ARQUIVO')
    return
  }
  const settings = config()
  const database = join(settings.directory, 'event.sqlite')
  if (command === 'backup:restore') {
    confirm()
    if (!provided.includes('--servidor-parado')) throw new Error('Pare o servidor e confirme com --servidor-parado.')
    const source = resolve(args[0] || '.')
    if (source === database) throw new Error('Selecione um arquivo de backup diferente do banco ativo.')
    const backup = new Database(source, { readonly: true, fileMustExist: true })
    try {
      const valid = backup.pragma('integrity_check', { simple: true }) === 'ok'
      const version = Number(backup.pragma('user_version', { simple: true }))
      const foreignKeys = backup.pragma('foreign_key_check') as unknown[]
      if (!valid || version < 1 || version > migrations.length || foreignKeys.length) throw new Error('Backup inválido ou incompatível.')
      if (existsSync(database)) {
        const current = new Database(database)
        try { await current.backup(join(directory(settings, 'backups'), 'antes-restauracao-' + stamp() + '.sqlite')) }
        finally { current.close() }
      }
      await backup.backup(database)
      chmodSync(database, 0o600)
      show('Backup restaurado.')
    } finally { backup.close() }
    return
  }
  const db = openStore(database)
  try {
    switch (command) {
      case 'migrate': show('Migrations aplicadas.'); break
      case 'seed': {
        const path = args[0] || join(settings.directory, 'participants.json')
        const names = z.array(nameInput).min(2).max(300).parse(JSON.parse(readFileSync(path, 'utf8').replace(/^\uFEFF/, '')))
        seed(db, names)
        show('Participantes iniciais processados.')
        break
      }
      case 'participants:list': console.table(active(db).map(({ id, name }) => ({ id, name }))); break
      case 'participants:add':
      case 'participants:edit':
      case 'participants:remove':
        if (command === 'participants:remove') confirm()
        db.transaction(() => {
          assertEditable(db)
          if (command === 'participants:add') {
            show('Participante adicionado: ' + addParticipant(db, nameInput.parse(args[0])))
          } else {
            const { id } = person(db, args[0])
            if (command === 'participants:edit') db.prepare('UPDATE participants SET name=? WHERE id=?').run(nameInput.parse(args[1]), id)
            else {
              db.prepare('UPDATE participants SET active=0,code_hash=NULL WHERE id=?').run(id)
              db.prepare('DELETE FROM sessions WHERE participant=?').run(id)
            }
            show('Lista atualizada.')
          }
        }).immediate()
        break
      case 'codes:generate':
      case 'messages:export': exportCodes(db, settings); break
      case 'codes:rotate': confirm(); exportCodes(db, settings, person(db, args[0]).id); break
      case 'event:configure': {
        const input = eventInput.parse(JSON.parse(args[0] || '{}'))
        db.transaction(() => {
          const existing = event(db)
          const min = input.minimum ?? existing.minimum
          const max = input.maximum ?? existing.maximum
          if (max < min) throw new Error('O valor máximo deve ser igual ou maior que o mínimo.')
          const date = input.date === undefined ? existing.event_date : input.date === null ? null : new Date(input.date).toISOString()
          db.prepare(`UPDATE event SET name=?,event_date=?,minimum=?,maximum=?,welcome=?,audio=?,
            draw_enabled=?,ceremony_enabled=? WHERE id=1`).run(input.name ?? existing.name, date, min, max,
            input.welcome ?? existing.welcome, Number(input.audio ?? existing.audio),
            Number(input.drawEnabled ?? existing.draw_enabled), Number(input.ceremonyEnabled ?? existing.ceremony_enabled))
        }).immediate()
        show('Configuração gravada.')
        break
      }
      case 'draw:validate': show(checkDraw(db).length + ' participantes elegíveis.'); break
      case 'draw:execute': confirm(); show('Sorteio gravado para ' + draw(db) + ' participantes.'); break
      case 'draw:invalidate': confirm(); invalidateDraw(db); show('Sorteio invalidado.'); break
      case 'status': {
        show(db.prepare(`SELECT count(*) AS ativos, count(code_hash) AS codigos,
          count(result_revealed_at) AS resultados_vistos,
          count(CASE WHEN w.status IN ('CUSTOM','SURPRISE') THEN 1 END) AS pedidos
          FROM participants p LEFT JOIN wishes w ON w.participant=p.id WHERE p.active=1`).get())
        const { drawn_at, draw_version } = event(db)
        show({ realizado: !!drawn_at, versao: draw_version })
        break
      }
      case 'ceremony:status': {
        const { remaining, delivered, stage } = ceremonyState(db)
        show({ remaining, delivered, stage, enabled: !!event(db).ceremony_enabled })
        break
      }
      case 'ceremony:code': confirm(); exportCodes(db, settings, undefined, true); break
      case 'organizer:code': {
        confirm()
        const file = join(directory(settings, 'distribution'), 'organizador-' + stamp() + '.txt')
        db.transaction(() => {
          const code = createOrganizerCode(db, settings.secret)
          writeFileSync(file, code + '\n', { flag: 'wx', mode: 0o600 })
        }).immediate()
        show('Código do organizador salvo em ' + file)
        break
      }
      case 'backup:create': {
        const path = join(directory(settings, 'backups'), 'evento-' + stamp() + '.sqlite')
        await db.backup(path)
        chmodSync(path, 0o600)
        show('Backup gravado em ' + path)
        break
      }
      default: throw new Error('Comando desconhecido. Use npm run admin -- help.')
    }
  } finally { db.close() }
}

run().catch(error => { console.error(error instanceof z.ZodError ? 'Dados inválidos. Consulte o README.' : error.message); process.exitCode = 1 })
