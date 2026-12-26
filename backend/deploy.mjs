import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { fileURLToPath } from 'node:url'
const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
function run(args, { input, json } = {}) {
  const cmd = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', ...args], {
    env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true' },
    input,
    encoding: 'utf8',
    windowsHide: true,
    stdio: ['pipe', json ? 'pipe' : 'inherit', 'inherit'],
  })
  if (cmd.status !== 0) throw Error('Wrangler failed: ' + args[0])
  if (json) return JSON.parse(cmd.stdout)
}
const config = JSON.parse(readFileSync('wrangler.json', 'utf8'))
const db = config.d1_databases[0]
const remote = run(['d1', 'list', '--json'], { json: true }).find((row) => row.name === db.database_name)
if (!remote?.uuid) throw Error('Create D1 database kai-chef before deploying')
db.database_id = remote.uuid
const file = 'wrangler.production.json'
if (existsSync(file)) {
  const previous = JSON.parse(readFileSync(file, 'utf8'))
  if (previous.d1_databases[0].database_id !== db.database_id)
    throw Error('База D1 отличается от предыдущей. Проверьте аккаунт Cloudflare.')
}
writeFileSync(file, JSON.stringify(config, null, 2))
const use = ['--config', file]
run(['d1', 'migrations', 'apply', 'DB', '--remote', ...use])
run(['deploy', ...use])
const secrets = run(['secret', 'list', ...use], { json: true })
if (!secrets.some((item) => item.name === 'AUTH_SECRET')) {
  run(['secret', 'put', 'AUTH_SECRET', ...use], { input: randomBytes(48).toString('hex') })
}
