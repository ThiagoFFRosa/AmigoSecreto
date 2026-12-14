module.exports = {
  apps: [{
    name: 'amigo-secreto',
    cwd: '/srv/amigo-secreto/app',
    script: 'backend/dist/server.js',
    node_args: '--env-file=/srv/amigo-secreto/app/.env',
    exec_mode: 'fork',
    instances: 1,
    max_memory_restart: '512M',
    kill_timeout: 10000,
    env: { NODE_ENV: 'production' },
  }],
}
