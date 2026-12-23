import test from 'node:test'
import assert from 'node:assert/strict'
import { recipe, ids, interpret, personal, choices } from '../src/recipes.ts'

test('Пожелания накапливаются без повторения ответа', () => {
  const milk = interpret('Можно без сливок?', [], 'salmon')
  const warm = interpret('Сегодня мёрзну', milk.flags, 'salmon')
  assert.deepEqual(warm.flags, ['dairy', 'warm'])
  assert.doesNotMatch(warm.text, /сливок/)
  const dish = recipe('salmon', warm.flags)
  assert.ok(dish.items.some((i) => i.name.includes('имбирь')))
  assert.ok(!dish.items.some((i) => i.name.includes('Сливки')))
  assert.match(dish.steps[3].text, /отвара/)
  assert.match(dish.steps[3].text, /имбиря/)
  assert.equal(dish.items[0].amount * 4, 640)
})
test('Разговор из примера и профиль с высокой активностью', () => {
  const s = interpret('Мне 34, 70 кг, бегаю 3 раза в неделю. Сегодня мёрзну', [], 'salmon')
  assert.deepEqual(s.flags, ['protein', 'warm'])
  assert.deepEqual(personal({ activity: 'Высокая', prefs: ['dairy'] }), ['dairy', 'protein'])
  assert.deepEqual(interpret('Без пряностей', s.flags, 'salmon').flags, ['protein', 'mild'])
})
test('При аллергии и неизвестных исключениях нет автоматических замен', () => {
  for (const text of [
    'Аллергия на рыбу, хочу полегче',
    'Без грибов и молока',
    'Не ем рыбу, хочу больше белка',
  ])
    assert.equal(interpret(text, [], 'salmon').flags, undefined)
})
test('Вариант пасты без глютена и молочных продуктов', () => {
  const d = recipe('pasta', interpret('Без лактозы и без глютена', [], 'pasta').flags)
  assert.match(d.items[0].name, /Рисовая/)
  assert.doesNotMatch(JSON.stringify(d), /пармезан/i)
})
for (const id of ids)
  test('Все сочетания настроек для ' + id, () => {
    const all = Object.keys(choices)
    for (let n = 0; n < 2 ** all.length; n++) {
      const flags = all.filter((_, i) => n & (1 << i))
      const d = recipe(id, flags)
      assert.ok(d.nutrition.every((v) => Number.isFinite(v) && v > 0))
      assert.ok(d.steps.filter((s) => s.minutes).every((s) => s.timer && s.minutes >= 1))
      assert.ok(d.items.every((i) => i.amount > 0))
      if (flags.includes('dairy')) assert.ok(!d.items.some((i) => /^(Сливки|Пармезан)/.test(i.name)))
      if (flags.includes('protein')) assert.ok(d.items.some((i) => i.name.includes('фасоль')))
      if (flags.includes('light'))
        assert.ok(
          d.nutrition[0] <
            recipe(
              id,
              flags.filter((f) => f !== 'light'),
            ).nutrition[0],
        )
    }
  })
