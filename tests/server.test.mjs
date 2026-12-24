import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { randomBytes } from 'node:crypto'

test('Изолированная база, регистрация, история и выход', async (t) => {
  const port = 43000 + Math.floor(Math.random() * 10000)
  const server = spawn(process.execPath, ['server.mjs'], {
    windowsHide: true,
    env: {
      ...process.env,
      KAI_DB: ':memory:',
      PORT: String(port),
      OPENAI_API_KEY: '',
      NEURALDEEP_API_KEY: '',
      PUBLIC_URL: '',
    },
  })
  t.after(() => server.kill())
  await once(server.stdout, 'data', { signal: AbortSignal.timeout(10000) })
  const url = 'http://127.0.0.1:' + port + '/api/'
  let cookie = ''
  const request = (path, b) =>
    fetch(url + path, {
      method: b ? 'POST' : 'GET',
      headers: { cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify(b),
    })
  const auth = { email: 'test@example.invalid', password: randomBytes(16).toString('hex') }
  const data = { favorites: ['salmon'], versions: {}, profile: { name: 'Тест' } }
  const signup = await request('signup', { ...auth, data })
  assert.equal(signup.status, 200)
  cookie = signup.headers.get('set-cookie').split(';')[0]
  assert.deepEqual((await (await request('session')).json()).data, data)
  data.favorites.push('pasta')
  assert.equal((await request('save', { email: auth.email, data })).status, 200)
  assert.equal((await request('logout', {})).status, 200)
  assert.equal((await request('save', { email: auth.email, data })).status, 401)
  assert.equal((await request('login', { ...auth, password: 'wrong-pass' })).status, 401)
  const login = await request('login', auth)
  cookie = login.headers.get('set-cookie').split(';')[0]
  assert.deepEqual((await (await request('session')).json()).data, data)
  assert.equal((await request('chef', {})).status, 503)
})
