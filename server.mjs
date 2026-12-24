import { createServer } from 'node:http'
import { readFile, mkdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { resolve, extname, sep } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto'
import { promisify } from 'node:util'
import { prepare, chef, validData, provider } from './backend/chef.mjs'

if (existsSync('.env')) process.loadEnvFile()
const env = process.env,
  port = Number(env.PORT || 4173)
const modelProvider = provider(env)
const dev = process.argv.includes('--dev')
const root = resolve('dist')
await mkdir('.data', { recursive: true })
const db = new DatabaseSync(env.KAI_DB || '.data/kai.sqlite')
db.exec(`CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, salt TEXT, hash BLOB, data TEXT);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, email TEXT, expires INTEGER);`)
const vite = dev
  ? await (
      await import('vite')
    ).createServer({
      server: {
        middlewareMode: true,
        fs: { deny: ['**/.data/**', '**/.env*', '**/*.docx', '**/.git/**'] },
      },
      appType: 'spa',
    })
  : null
const digest = (t) => createHash('sha256').update(t).digest('hex')
const hash = promisify(scrypt)
const quota = new Map()
setInterval(() => {
  quota.clear()
  db.prepare('DELETE FROM sessions WHERE expires<?').run(Date.now())
}, 60_000).unref()
function allowed(req, group, max) {
  const id = group + req.socket.remoteAddress,
    n = (quota.get(id) || 0) + 1
  quota.set(id, n)
  return n <= max
}
async function body(req, limit) {
  let bytes = 0,
    parts = []
  for await (const part of req) {
    bytes += part.length
    if (bytes > limit) throw Error('size')
    parts.push(part)
  }
  return JSON.parse(Buffer.concat(parts).toString())
}
async function api(req, res, path) {
  const send = (obj, status = 200) => {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    })
    res.end(JSON.stringify(obj))
  }
  const fail = (error, status = 400) => send({ error }, status)
  const token = digest(req.headers.cookie?.match(/(?:^|; )kai=([a-f0-9]+)/)?.[1] || '')
  const user = db
    .prepare(
      'SELECT users.email, users.data FROM sessions JOIN users USING(email) WHERE token=? AND expires>?',
    )
    .get(token, Date.now())
  if (req.method === 'GET' && path === '/api/session')
    return send({
      email: user?.email || '',
      data: user ? JSON.parse(user.data) : null,
      ai: !!modelProvider,
      provider: modelProvider,
      url: /^https?:\/\//.test(env.PUBLIC_URL) ? env.PUBLIC_URL : '',
      telegram: /^https:\/\/t\.me\//.test(env.TELEGRAM_URL) ? env.TELEGRAM_URL : '',
      contact: env.CONTACT_EMAIL || '',
    })
  if (
    req.method !== 'POST' ||
    !req.headers['content-type']?.startsWith('application/json') ||
    (req.headers.origin && new URL(req.headers.origin).host !== req.headers.host)
  )
    return fail('Запрос отклонён', 403)
  const b = await body(req, path === '/api/chef' ? 3_000_000 : 180_000)
  if (path === '/api/chef') {
    if (!modelProvider) return fail('Анализ через ИИ пока не подключён.', 503)
    if (!allowed(req, 'ai', 12)) return fail('Попробуйте через минуту.', 429)
    try {
      const request = prepare(b)
      if (!request) return fail('Проверьте текст сообщения и фото.')
      return send(await chef(env, request))
    } catch {
      return fail('Шеф сейчас недоступен. Попробуйте позже.', 502)
    }
  }
  if ((path === '/api/save' || path === '/api/signup') && !validData(b.data))
    return fail('Не удалось проверить данные профиля.')
  if (path === '/api/save') {
    if (!user || user.email !== b.email) return fail('Войдите снова для сохранения.', 401)
    db.prepare('UPDATE users SET data=? WHERE email=?').run(JSON.stringify(b.data), user.email)
    return send({ ok: true })
  }
  const cookie =
    '; Path=/; HttpOnly; SameSite=Lax' + (env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : '')
  if (path === '/api/logout') {
    db.prepare('DELETE FROM sessions WHERE token=?').run(token)
    res.setHeader('Set-Cookie', 'kai=; Max-Age=0' + cookie)
    return send({ ok: true })
  }
  if (!['/api/login', '/api/signup'].includes(path)) return fail('Нет такого адреса', 404)
  if (!allowed(req, 'auth', 12)) return fail('Попробуйте через минуту.', 429)
  const email = String(b.email).trim().toLowerCase()
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    typeof b.password !== 'string' ||
    b.password.length < 8 ||
    b.password.length > 256
  )
    return fail('Проверьте почту и пароль. Нужно от 8 до 256 символов.')
  const row = db.prepare('SELECT * FROM users WHERE email=?').get(email)
  const salt = row?.salt || randomBytes(16).toString('hex')
  const pass = await hash(b.password, salt, 64, { N: 32768, maxmem: 64 * 1024 * 1024 })
  if (path === '/api/signup') {
    if (
      !db
        .prepare('INSERT OR IGNORE INTO users VALUES(?,?,?,?)')
        .run(email, salt, pass, JSON.stringify(b.data || {})).changes
    )
      return fail('Такая почта уже зарегистрирована.')
  } else if (!row || !timingSafeEqual(row.hash, pass)) return fail('Проверьте почту и пароль.', 401)
  const session = randomBytes(32).toString('hex')
  db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(session), email, Date.now() + 2592000000)
  res.setHeader('Set-Cookie', 'kai=' + session + '; Max-Age=2592000' + cookie)
  send({ ok: true })
}
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
}
createServer(async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('Referrer-Policy', 'same-origin')
  try {
    const path = new URL(req.url, 'http://localhost').pathname
    if (path.startsWith('/api/')) return await api(req, res, path)
    if (vite) return vite.middlewares(req, res)
    const file = resolve(root, '.' + (path === '/' ? '/index.html' : path))
    if (!file.startsWith(root + sep) || !types[extname(file)]) throw Error()
    const bytes = await readFile(file)
    res.writeHead(200, { 'Content-Type': types[extname(file)] })
    res.end(bytes)
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({ error: 'Не удалось обработать запрос.' }))
  }
}).listen(port, '127.0.0.1', () => console.log('KAI Chef http://127.0.0.1:' + port))
