import { chef, prepare, validData, provider } from './chef.mjs'

const enc = new TextEncoder()
const hex = (bytes) => Array.from(new Uint8Array(bytes), (x) => x.toString(16).padStart(2, '0')).join('')
const rand = () => hex(crypto.getRandomValues(new Uint8Array(32)))
const digest = async (s) => hex(await crypto.subtle.digest('SHA-256', enc.encode(s)))
const reject = (error, status = 400) => Response.json({ error }, { status })

async function rate(db, id, max, seconds) {
  const block = Math.floor(Date.now() / (seconds * 1000))
  const bucket = await digest(id + ':' + block)
  const { hits } = await db
    .prepare(
      `INSERT INTO quotas (bucket,hits,expires) VALUES (?,1,?)
    ON CONFLICT(bucket) DO UPDATE SET hits=hits+1 RETURNING hits`,
    )
    .bind(bucket, (block + 1) * seconds * 1000)
    .first()
  return hits <= max
}
async function body(request, max) {
  if (!request.body || !/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type') || ''))
    return null
  const reader = request.body.getReader(),
    decoder = new TextDecoder()
  let size = 0,
    text = ''
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > max) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, { stream: true })
  }
  try {
    return JSON.parse(text + decoder.decode())
  } catch {
    return null
  }
}
async function signIn(env, ip, signup, b) {
  const db = env.DB
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : ''
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    typeof b.proof !== 'string' ||
    !/^[a-f0-9]{64}$/.test(b.proof)
  )
    return reject('Проверьте почту и пароль.')
  if (signup && !validData(b.data)) return reject('Проверьте данные профиля.')
  if (!(await rate(db, 'login:' + ip, 15, 300)) || !(await rate(db, 'email:' + email, 12, 300)))
    return reject('Слишком много попыток. Попробуйте через пять минут.', 429)
  const row = await db.prepare('SELECT id,salt,verifier FROM accounts WHERE email=?').bind(email).first()
  const id = row?.id || crypto.randomUUID(),
    salt = row?.salt || rand()
  // The browser stretches the password before transmission. Only a keyed digest of the proof is stored.
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(env.AUTH_SECRET),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )
  const payload = enc.encode(JSON.stringify([id, email, salt, b.proof]))
  if (signup) {
    const verifier = hex(await crypto.subtle.sign('HMAC', key, payload))
    const result = await db
      .prepare('INSERT OR IGNORE INTO accounts(id,email,salt,verifier,data) VALUES(?,?,?,?,?)')
      .bind(id, email, salt, verifier, JSON.stringify(b.data))
      .run()
    if (!result.meta.changes) return reject('Эта почта уже занята. Попробуйте войти.', 409)
  } else {
    const signature = Uint8Array.from((row?.verifier || rand()).match(/../g), (x) => parseInt(x, 16))
    if (!(await crypto.subtle.verify('HMAC', key, signature, payload)) || !row)
      return reject('Проверьте почту и пароль.', 401)
  }
  const token = rand()
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires<=?').bind(Date.now()),
    db.prepare('DELETE FROM quotas WHERE expires<=?').bind(Date.now()),
    db
      .prepare('INSERT INTO sessions(token,account_id,expires) VALUES(?,?,?)')
      .bind(await digest(token), id, Date.now() + 86400000 * 7),
  ])
  return Response.json({ token })
}
async function route(request, env, path) {
  const db = env.DB,
    ai = !!provider(env)
  if (request.method === 'GET' && path === '/api/health') {
    await db.prepare('SELECT revision FROM accounts LIMIT 1').first()
    return Response.json({ service: 'kai-chef', ai, accounts: !!env.AUTH_SECRET })
  }
  if (!env.AUTH_SECRET) return reject('Сервер ещё настраивается.', 503)
  const session = path === '/api/session' && request.method === 'GET'
  if (!session && request.method !== 'POST') return reject('Нет такого адреса.', 404)
  const ip = request.headers.get('CF-Connecting-IP') || 'local'
  if (path === '/api/login' || path === '/api/signup') {
    const b = await body(request, 250000)
    if (!b) return reject('Проверьте размер данных.', 413)
    return signIn(env, ip, path === '/api/signup', b)
  }
  const bearer = request.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1]
  const token = bearer && (await digest(bearer))
  const row =
    token &&
    (await db
      .prepare(
        'SELECT a.id,a.email,a.revision,a.data FROM sessions s JOIN accounts a ON a.id=s.account_id WHERE s.token=? AND s.expires>?',
      )
      .bind(token, Date.now())
      .first())
  if (session)
    return Response.json({
      email: row?.email || '',
      revision: row?.revision || 0,
      data: row ? JSON.parse(row.data) : null,
      ai,
      provider: provider(env),
      url: '',
      telegram: '',
      contact: '',
    })
  if (path === '/api/logout') {
    if (token) await db.prepare('DELETE FROM sessions WHERE token=?').bind(token).run()
    return Response.json({ ok: true })
  }
  if (!row) return reject('Войдите в аккаунт KAI.', 401)
  if (path === '/api/save') {
    const b = await body(request, 250000)
    if (!b || !validData(b.data) || row.email !== b.email) return reject('Не удалось проверить профиль.')
    if (!(await rate(db, 'save:' + row.id, 90, 60))) return reject('Слишком частые изменения.', 429)
    const result = await db
      .prepare(
        'UPDATE accounts SET data=?,revision=revision+1 WHERE id=? AND revision=? RETURNING revision',
      )
      .bind(JSON.stringify(b.data), row.id, b.revision ?? -1)
      .first()
    return result
      ? Response.json(result)
      : reject('Профиль изменён в другой вкладке. Обновите страницу.', 409)
  }
  if (path === '/api/chef') {
    if (!ai) return reject('Модель не подключена.', 503)
    const b = await body(request, 2700000)
    if (b?.provider && b.provider !== provider(env))
      return reject('Модель изменилась. Обновите страницу перед отправкой.', 409)
    const input = b && prepare(b)
    if (!input) return reject('Проверьте текст или прикрепите фото меньшего размера.')
    if (
      !(await rate(db, 'chef:' + row.id, 6, 60)) ||
      !(await rate(db, 'ip:' + ip, 25, 3600)) ||
      !(await rate(db, 'all', 200, 86400))
    )
      return reject('Лимит запросов исчерпан. Попробуйте позже.', 429)
    try {
      return Response.json(await chef(env, input))
    } catch (e) {
      if (e.status === 429) return reject('Лимит модели исчерпан. Попробуйте позже.', 429)
      if ([401, 402, 403].includes(e.status))
        return reject(
          'Модель временно недоступна. Администратору нужно проверить доступ к провайдеру.',
          503,
        )
      return reject('Не удалось получить ответ от модели. Повторите запрос позже.', 502)
    }
  }
  if (path === '/api/delete-account') {
    const b = await body(request, 1024)
    if (b?.confirm !== row.email) return reject('Проверьте почту.')
    await db.prepare('DELETE FROM accounts WHERE id=?').bind(row.id).run()
    return Response.json({ ok: true })
  }
  return reject('Нет такого адреса.', 404)
}
export default {
  async fetch(request, env) {
    const path = new URL(request.url).pathname
    const origin = request.headers.get('Origin')
    if (origin !== env.SITE_ORIGIN && !(path === '/api/health' && !origin))
      return reject('Запрос отклонён.', 403)
    let response
    try {
      response =
        request.method === 'OPTIONS'
          ? new Response(null, { status: 204 })
          : await route(request, env, path)
    } catch {
      response = reject('Ошибка сервера. Попробуйте ещё раз.', 500)
    }
    for (const [key, value] of Object.entries({
      'Access-Control-Allow-Origin': env.SITE_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Max-Age': '600',
      Vary: 'Origin',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    }))
      response.headers.set(key, value)
    return response
  },
}
