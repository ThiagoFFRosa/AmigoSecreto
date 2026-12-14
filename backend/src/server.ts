import { join } from 'node:path'
import { createApp } from './app.js'
import { config } from './config.js'
import { openStore } from './database.js'

const settings = config()
const db = openStore(join(settings.directory, 'event.sqlite'))
const server = createApp(db, settings).listen(settings.port, '127.0.0.1', () => {
  console.log('Amigo Secreto disponível na porta ' + settings.port)
})
function stop() { server.close(() => { db.close(); process.exit(0) }) }
process.on('SIGTERM', stop)
process.on('SIGINT', stop)
