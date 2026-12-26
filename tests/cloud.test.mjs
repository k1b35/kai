import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { randomBytes } from 'node:crypto'
import { Miniflare } from 'miniflare'
import { build } from 'esbuild'
import { chef, prepare, provider } from '../backend/chef.mjs'

const origin = 'https://k1b35.github.io'
const data = { favorites: ['salmon'], versions: {}, profile: { name: 'Тест' } }
const photo = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2Q=='
const request = {
  id: 'salmon',
  flags: ['dairy'],
  target: '450',
  messages: [{ role: 'user', text: 'Порция 350 г' }],
  image: photo,
}

test('Вход и синхронизация через Cloudflare Worker с временной D1', async (t) => {
  const code = await build({
    entryPoints: ['backend/worker.mjs'],
    bundle: true,
    format: 'esm',
    write: false,
    platform: 'browser',
    target: 'es2022',
  })
  const mf = new Miniflare({
    workers: [
      {
        name: 'kai',
        modules: true,
        script: code.outputFiles[0].text,
        compatibilityDate: '2026-04-01',
        d1Databases: ['DB'],
        bindings: {
          AUTH_SECRET: randomBytes(32).toString('hex'),
          SITE_ORIGIN: origin,
          NEURALDEEP_API_KEY: 'sk-' + randomBytes(16).toString('hex'),
        },
        outboundService: () => new Response('private', { status: 401 }),
      },
    ],
  })
  t.after(() => mf.dispose())
  const db = await mf.getD1Database('DB')
  const migration = readFileSync('backend/migrations/0001_kai.sql', 'utf8')
  await db.batch(
    migration
      .split(';')
      .filter((q) => q.trim())
      .map((q) => db.prepare(q)),
  )
  async function send(path, b, token = '', from = origin, method = b ? 'POST' : 'GET') {
    const r = await mf.dispatchFetch('https://worker.local/api/' + path, {
      method,
      headers: {
        Origin: from,
        'Content-Type': 'application/json',
        ...(token ? { Authorization: 'Bearer ' + token } : {}),
      },
      body: b ? JSON.stringify(b) : undefined,
    })
    if (r.status !== 403) assert.equal(r.headers.get('access-control-allow-origin'), origin)
    return { status: r.status, ...(r.status !== 204 ? await r.json() : {}) }
  }
  assert.equal((await send('health')).accounts, true)
  assert.equal((await send('signup', null, '', origin, 'OPTIONS')).status, 204)
  assert.equal((await send('session', null, '', 'https://foreign.invalid')).status, 403)
  const auth = { email: 'test@example.invalid', proof: randomBytes(32).toString('hex'), data }
  const registered = await send('signup', auth)
  assert.equal(registered.status, 200)
  const { token } = registered
  assert.ok(token)
  assert.equal((await send('signup', auth)).status, 409)
  assert.equal((await send('login', { ...auth, proof: 'a'.repeat(64) })).status, 401)
  assert.equal((await send('session', null, token)).email, auth.email)
  assert.equal((await send('chef', request)).status, 401)
  assert.equal((await send('session', null, token)).provider, 'NeuralDeep')
  assert.equal(
    (await send('chef', { ...request, provider: 'Cloudflare Workers AI' }, token)).status,
    409,
  )
  const failure = await send('chef', { ...request, provider: 'NeuralDeep' }, token)
  assert.equal(failure.status, 503)
  assert.doesNotMatch(failure.error, /private|401|sk-/)
  const save = { data: { ...data, favorites: ['pasta'] }, email: auth.email, revision: 0 }
  assert.equal((await send('save', save, token)).revision, 1)
  assert.equal((await send('save', save, token)).status, 409)
  const other = await send('signup', { ...auth, email: 'other@example.invalid' })
  assert.equal((await send('save', save, other.token)).status, 400)
  assert.equal((await send('logout', {}, token)).status, 200)
  assert.equal((await send('session', null, token)).email, '')
  const login = await send('login', auth)
  assert.deepEqual((await send('session', null, login.token)).data, save.data)
  assert.equal((await send('delete-account', { confirm: auth.email }, login.token)).status, 200)
  assert.equal((await send('session', null, login.token)).email, '')
  assert.equal((await send('session', null, other.token)).email, 'other@example.invalid')
})

test('Фото и подпись идут в мультимодальный запрос без старой переписки', async () => {
  const ai = {
    run: async (model, options) => {
      const parts = options.messages[1].content
      assert.match(model, /gemma/)
      assert.equal(parts[1].image_url.url, photo)
      const context = JSON.parse(parts[0].text)
      assert.equal(context.goalKcal, 450)
      assert.equal(context.question, 'Порция 350 г')
      assert.ok(!context.previous)
      return { choices: [{ message: { content: 'Ответ тестовой модели' } }] }
    },
  }
  assert.deepEqual(await chef({ AI: ai }, prepare(request)), {
    reply: 'Ответ тестовой модели',
    flags: [],
  })
  assert.equal(prepare({ ...request, image: 'https://example.invalid' }), null)
  assert.equal(prepare({ ...request, messages: [] }), null)
})
test('Чат принимает структурированные ответы и отклоняет неизвестные изменения', async () => {
  const input = prepare({ ...request, image: undefined })
  const run = (flags) =>
    chef(
      { AI: { run: async () => ({ response: JSON.stringify({ reply: 'Проверка', flags }) }) } },
      input,
    )
  assert.deepEqual((await run(['dairy', 'mild', 'warm'])).flags, ['dairy', 'mild'])
  await assert.rejects(run(['unknown']))
})

test('Неполный ключ не отключает Workers AI и не отправляется провайдеру', async (t) => {
  const outbound = t.mock.method(globalThis, 'fetch', async () => assert.fail('Unexpected request'))
  for (const key of ['', ' ', '\u0016', 'sk-short', 'sk-' + 'x'.repeat(20) + '\nsecond']) {
    const env = { NEURALDEEP_API_KEY: key, AI: { run: async () => ({ response: 'Паста' }) } }
    assert.equal(provider(env), 'Cloudflare Workers AI')
    assert.equal((await chef(env, prepare(request))).reply, 'Паста')
    assert.equal(provider({ NEURALDEEP_API_KEY: key }), '')
  }
  assert.equal(outbound.mock.callCount(), 0)
})

test('NeuralDeep получает текст и фото по отдельности, без перенаправления ключа', async (t) => {
  const key = 'sk-' + randomBytes(16).toString('hex')
  const env = { NEURALDEEP_API_KEY: ' ' + key + '\r\n', AI: { run: assert.fail } }
  assert.equal(provider(env), 'NeuralDeep')
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://api.neuraldeep.ru/v1/chat/completions')
    assert.equal(init.redirect, 'manual')
    assert.equal(init.headers.Authorization, 'Bearer ' + key)
    const { messages, model } = JSON.parse(init.body)
    assert.equal(model, 'qwen4-35b-a3b-noreason')
    const parts = messages[1].content
    const isPhoto = Array.isArray(parts)
    if (isPhoto) assert.equal(parts[1].image_url.url, photo)
    else assert.equal(JSON.parse(parts).question, 'Порция 350 г')
    const content = isPhoto ? 'Паста' : JSON.stringify({ reply: 'Без сливок', flags: ['dairy'] })
    return Response.json({ choices: [{ message: { content } }] })
  })
  assert.deepEqual(await chef(env, prepare(request)), { reply: 'Паста', flags: [] })
  assert.deepEqual(await chef(env, prepare({ ...request, image: undefined })), {
    reply: 'Без сливок',
    flags: ['dairy'],
  })
})

test('Ошибка доступа NeuralDeep не приводит к передаче запроса второй модели', async (t) => {
  const env = { NEURALDEEP_API_KEY: 'sk-' + randomBytes(16).toString('hex'), AI: { run: assert.fail } }
  t.mock.method(globalThis, 'fetch', async () => new Response('private', { status: 401 }))
  await assert.rejects(chef(env, prepare(request)), { message: 'model', status: 401 })
})
