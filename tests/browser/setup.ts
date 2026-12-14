import { fork } from 'node:child_process'
import { once } from 'node:events'
import { resolve } from 'node:path'

export default async function setup() {
  const server = fork(resolve('tests/browser/server.ts'), { execArgv: ['--import', 'tsx'] })
  const origin = await new Promise<string>((resolve, reject) => {
    server.once('message', message => resolve(String(message)))
    server.once('error', reject)
    server.once('exit', code => reject(new Error('Servidor de teste encerrou: ' + code)))
  })
  process.env.NATAL_TEST_BASE_URL = origin
  return async () => {
    if (server.exitCode !== null) return
    const closed = once(server, 'exit')
    server.send('stop')
    await closed
  }
}
