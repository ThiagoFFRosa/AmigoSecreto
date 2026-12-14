import { once } from 'node:events'
import { rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { createApp } from '../../backend/src/app'
import { draw } from '../../backend/src/database'
import { fixture } from '../fixture'

const { settings, db } = fixture()
draw(db)
const server = createApp(db, settings).listen(0, '127.0.0.1')
await once(server, 'listening')
settings.origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port
process.send?.(settings.origin)

function stop() {
  server.closeAllConnections()
  server.close(() => {
    db.close()
    rmSync(settings.directory, { recursive: true, force: true })
    process.exit(0)
  })
}
process.on('message', value => { if (value === 'stop') stop() })
process.once('disconnect', stop)
