import { randomBytes, randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import assert from 'node:assert/strict'
import sharp from 'sharp'

const endpoint = 'https://kai-chef-api.kostyavvk.workers.dev/api/'
const origin = 'https://k1b35.github.io'
const auth = {
  email: 'kai-test-' + randomUUID() + '@example.invalid',
  proof: randomBytes(32).toString('hex'),
}
const data = { favorites: [], versions: {}, profile: { name: 'Проверка' } }
let token
async function call(path, body) {
  const res = await fetch(endpoint + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      Origin: origin,
      'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }),
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(60000),
  })
  const result = await res.json()
  if (!res.ok) throw Error(path + ' HTTP ' + res.status + ' ' + (result.error || ''))
  if (result.token) token = result.token
  assert.equal(res.headers.get('access-control-allow-origin'), origin)
  return result
}

const image =
  'data:image/jpeg;base64,' +
  (await sharp('public/images/pasta.webp').resize(640).jpeg().toBuffer()).toString('base64')
if (process.argv.includes('--after-deploy')) await delay(8000)
const health = await call('health')
assert.ok(health.accounts && health.ai)
try {
  await call('signup', { ...auth, data })
  await call('save', { data: { ...data, favorites: ['pasta'] }, email: auth.email, revision: 0 })
  await call('logout', {})
  assert.equal((await call('session')).email, '')
  await call('login', auth)
  const { provider, data: saved } = await call('session')
  assert.deepEqual(saved.favorites, ['pasta'])
  console.log('Регистрация, вход и синхронизация работают. Провайдер — ' + provider)
  if (process.argv.includes('--neuraldeep')) {
    assert.equal(provider, 'NeuralDeep', 'NeuralDeep не включён. Проверьте полноту ключа.')
  }
  const ask = async (text, image) => {
    const result = await call('chef', {
      provider,
      id: 'salmon',
      messages: [{ role: 'user', text }],
      flags: [],
      image,
    })
    assert.ok(result.reply?.trim())
    console.log(image ? 'Фото' : 'Чат', result.reply)
  }
  await ask('Как приготовить пюре без молока?')
  await ask('Что на фото? Порция весит 320 г.', image)
} finally {
  if (token) {
    await call('delete-account', { confirm: auth.email })
    assert.equal((await call('session')).email, '')
    console.log('Тестовый аккаунт удалён.')
  }
}
