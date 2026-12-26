import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Camera, Check, ChevronRight, Mic, Sparkles, Square, Trash2 } from 'lucide-react'
import {
  catalog,
  choices,
  interpret,
  personal,
  recipe,
  type Flag,
  type Id,
  type Profile,
} from './recipes'
import { api, imagePath, staticSite, Mark, type Message, type Version } from './common'

function useVoice(input: (s: string) => void, notify: (s: string) => void) {
  const [recording, set] = useState(false)
  const ref = useRef<any>(null)
  useEffect(
    () => () => {
      if (ref.current) {
        ref.current.onend = ref.current.onerror = ref.current.onresult = null
        ref.current.abort()
      }
    },
    [],
  )
  function toggle() {
    if (recording) {
      ref.current?.stop()
      return
    }
    const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition
    if (!Speech) {
      notify('Используйте микрофон клавиатуры или откройте страницу в браузере с голосовым вводом.')
      return
    }
    const r = (ref.current = new Speech())
    r.lang = 'ru-RU'
    r.onresult = (e: any) => input(e.results[0][0].transcript)
    r.onend = () => set(false)
    r.onerror = () =>
      notify('Не удалось распознать речь. Проверьте доступ к микрофону или напишите сообщение.')
    try {
      r.start()
      set(true)
    } catch {
      notify('Микрофон недоступен.')
    }
  }
  return (
    <button
      className={'icon ' + (recording ? 'rec' : '')}
      type="button"
      aria-label={recording ? 'Остановить запись' : 'Голосовой ввод'}
      onClick={toggle}
    >
      {recording ? <Square size={18} /> : <Mic />}
    </button>
  )
}
export function Chat({
  id,
  profile,
  version,
  update,
  ai,
  signIn,
  provider,
  close,
  photo = false,
}: {
  id: Id
  profile: Profile
  version: Version
  update: (v: Version) => void
  ai: boolean
  signIn?: () => void
  provider?: string
  close: () => void
  photo?: boolean
}) {
  const [draft, setDraft] = useState('')
  const [busy, wait] = useState(false),
    [error, notify] = useState('')
  const [image, attach] = useState('')
  const pending = profile.allergy?.trim() || version.caution ? undefined : version.proposal
  const list = useRef<HTMLDivElement>(null)
  const { messages, flags } = version
  const voice = useVoice((s) => setDraft((d) => (d + ' ' + s).trim()), notify)
  const prefs = personal(profile)
  useEffect(() => {
    const el = list.current!
    el.scrollTop = el.scrollHeight
  }, [messages, busy, pending, image])
  function propose(next: Flag[], text: string, history: Message[], caution = version.caution) {
    update({
      flags,
      messages: [...history, { role: 'assistant' as const, text }].slice(-30),
      proposal: next.length ? next : undefined,
      caution,
    })
  }
  async function send(text: string) {
    if (busy || (!text.trim() && !image)) return
    const history: Message[] = [
      ...messages,
      { role: 'user', text: (image ? 'Фото тарелки. ' : '') + text.trim() },
    ]
    const base = Array.from(new Set([...(pending || flags), ...prefs]))
    if (base.includes('mild') && base.includes('warm')) base.splice(base.indexOf('warm'), 1)
    const result = interpret(text, base, id)
    notify('')
    setDraft('')
    const allergy = !!version.caution || /аллерг|анафилак/i.test(text)
    const caution =
      profile.allergy?.trim() || allergy || /беремен|диабет|заболев|лекарств|диагноз|лечени/i.test(text)
    if (caution && !image) {
      propose([], interpret('аллергия', [], id).text, history, allergy)
      return
    }
    if (ai) {
      wait(true)
      try {
        const r = await api('chef', {
          provider,
          messages: image ? history.slice(-1) : history.slice(-8),
          id,
          flags: base,
          image,
          target: profile.target,
        })
        propose(image ? [] : r.flags, r.reply, history)
        attach('')
        return
      } catch (e) {
        const { message, status } = e as Error & { status?: number }
        if (!image && result.flags && (status === 429 || (status && status >= 500))) {
          notify(message + ' Подобрал замену по правилам рецепта без ИИ.')
          propose(result.flags, result.text, history)
          return
        }
        notify(message)
        setDraft(text)
        return
      } finally {
        wait(false)
      }
    }
    const reply =
      result.flags && prefs.length && !pending ? recipe(id, result.flags).changes.join(' ') : result.text
    propose(result.flags || [], reply, history)
  }
  async function pick(file?: File) {
    if (!file) return
    if (file.size > 15_000_000) {
      notify('Выберите фото до 15 МБ.')
      return
    }
    try {
      const bitmap = await createImageBitmap(file)
      const scale = Math.min(1, 1024 / Math.max(bitmap.width, bitmap.height))
      const c = document.createElement('canvas')
      c.width = bitmap.width * scale
      c.height = bitmap.height * scale
      c.getContext('2d')!.drawImage(bitmap, 0, 0, c.width, c.height)
      bitmap.close()
      attach(c.toDataURL('image/jpeg', 0.82))
      notify('')
    } catch {
      notify('Не удалось прочитать фото. Попробуйте JPEG или PNG.')
    }
  }
  return (
    <>
      <div className="conversation" ref={list} aria-live="polite">
        <div className="context">
          <img src={imagePath(id + '.webp')} alt="" />
          <b>{catalog[id].title}</b>
        </div>
        <div className="bubble assistant">
          <Mark />
          <span>
            {photo
              ? ai
                ? 'Прикрепите снимок тарелки. Если знаете вес порции, напишите его. Так я смогу точнее оценить состав.'
                : 'Анализ фото доступен после подключения ИИ. По рецепту могу показать примерную пищевую ценность порции.'
              : (profile.name ? profile.name + ', здравствуйте! ' : 'Привет! Я KAI Chef. ') +
                'Как вы себя сегодня чувствуете? Расскажите, что хочется поменять в блюде. Можно голосом.'}
          </span>
        </div>
        {photo && !ai && (
          <div className="bubble assistant">
            Одна порция по рецепту — около {recipe(id, flags).nutrition[0]} ккал. Белки, жиры и углеводы
            — {recipe(id, flags).nutrition.slice(1).join(', ')} г соответственно.
          </div>
        )}
        {messages.map((m, i) => (
          <div key={i} className={'bubble ' + m.role}>
            {m.text}
          </div>
        ))}
        {signIn && (
          <button className="primary" onClick={signIn}>
            <Sparkles />
            Войти для чата с ИИ и анализа фото
          </button>
        )}
        {busy && <div className="bubble assistant">Обдумываю…</div>}
        {pending && !busy && (
          <div className="proposal">
            <strong>Ваш вариант</strong>
            <p>{pending.map((f) => choices[f]).join(' · ')}</p>
            <button
              className="primary"
              onClick={() => {
                update({ flags: pending, messages })
                close()
              }}
            >
              <Check />
              Применить к рецепту
            </button>
          </div>
        )}
      </div>
      <div className="compose">
        {image && (
          <button className="context" disabled={busy} onClick={() => attach('')}>
            <img src={image} alt="Фото блюда" />
            Убрать фото <Trash2 size={16} />
          </button>
        )}
        {error && <p role="alert">{error}</p>}
        {!image && !photo && (
          <div className="pills">
            {prefs.length > 0 && !profile.allergy && !version.caution && (
              <button
                disabled={busy}
                onClick={() => propose(prefs, recipe(id, prefs).changes.join(' '), messages)}
              >
                По моему профилю
              </button>
            )}
            {[
              'Без лактозы',
              'Хочу полегче',
              'Больше белка',
              'Сегодня мёрзну',
              'Меньше соли',
              id === 'pasta' ? 'Без глютена' : 'Без пряностей',
            ].map((q) => (
              <button key={q} disabled={busy} onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        {photo && !image && ai && (
          <label className="outline upload">
            <Camera />
            Выбрать фото блюда
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              onChange={(e) => {
                pick(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </label>
        )}
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault()
            send(draft)
          }}
        >
          {ai && !photo && (
            <label className="icon">
              <Camera />
              <input
                aria-label="Фото блюда"
                type="file"
                disabled={busy}
                accept="image/*"
                onChange={(e) => {
                  pick(e.target.files?.[0])
                  e.target.value = ''
                }}
              />
            </label>
          )}
          <input
            aria-label="Сообщение"
            maxLength={700}
            disabled={busy}
            placeholder={photo || image ? 'Вес порции или комментарий…' : 'Напишите сообщение…'}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
          {voice}
          <button
            className="icon send"
            aria-label="Отправить"
            disabled={busy || (photo && !image) || (!draft.trim() && !image)}
          >
            <ArrowUp />
          </button>
        </form>
        <div className="fine">
          {ai
            ? 'Обработка в ' + (provider || 'OpenAI') + '. Снимок не сохраняется в истории.'
            : 'Локальный режим · Поддерживаются типовые запросы.'}
          {messages.length > 0 && (
            <button disabled={busy} onClick={() => update({ flags, messages: [] })}>
              Очистить чат
            </button>
          )}
        </div>
      </div>
    </>
  )
}

export function ProfileForm({
  initial,
  save,
  account,
  email,
  logout,
  remove,
}: {
  initial: Profile
  save: (p: Profile) => void
  account: () => void
  email: string
  logout: () => void
  remove?: () => Promise<void>
}) {
  const [confirming, confirmRemoval] = useState(false)
  const [p, set] = useState(initial)
  const [notice, notify] = useState('')
  const prefs = p.prefs || []
  function select(f: Flag) {
    const keep = (k: Flag) => !((k === 'warm' && f === 'mild') || (k === 'mild' && f === 'warm'))
    set({ ...p, prefs: prefs.includes(f) ? prefs.filter((k) => k !== f) : [...prefs.filter(keep), f] })
  }
  const voice = useVoice((s) => {
    const v = s.toLowerCase(),
      age = v.match(/мне\s+(\d+)|(\d+)\s*(?:лет|год)/),
      height = v.match(/рост\s*(\d+)|(\d+)\s*см/),
      weight = v.match(/(?:вес|вешу)\s*(\d+)|(\d+)\s*кг/)
    const next = {
      ...p,
      age: age?.[1] || age?.[2] || p.age,
      height: height?.[1] || height?.[2] || p.height,
      weight: weight?.[1] || weight?.[2] || p.weight,
      activity: /высок|спорт|бегаю|тренир/.test(v)
        ? 'Высокая'
        : /низк|сидяч/.test(v)
          ? 'Низкая'
          : /средн/.test(v)
            ? 'Средняя'
            : p.activity,
      prefs: interpret(v, prefs, 'salmon').flags || prefs,
    }
    if (/аллерг/.test(v)) next.allergy = s
    set(next)
    notify('Проверьте распознанные данные. «' + s + '»')
  }, notify)
  return (
    <div className="stack">
      {staticSite ? (
        <small>
          Профиль, избранное и история чата сохраняются только в этом браузере. На общем устройстве не
          указывайте личные данные.
        </small>
      ) : (
        <button className="account" onClick={email ? logout : account}>
          {email || 'Войти или зарегистрироваться'}
          {email ? <b>Выйти</b> : <ChevronRight />}
        </button>
      )}
      <div className="voiceHint">
        {voice} <span>«Мне 49 лет, рост 170, вес 65, активность высокая». Или заполните поля ниже.</span>
      </div>
      {notice && <p>{notice}</p>}
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          save(p)
        }}
      >
        <label>
          Как к вам обращаться?
          <input
            value={p.name || ''}
            maxLength={40}
            onChange={(e) => set({ ...p, name: e.target.value })}
          />
        </label>
        <div className="fields">
          {(
            [
              ['age', 'Возраст', 18, 110],
              ['height', 'Рост, см', 90, 250],
              ['weight', 'Вес, кг', 25, 350],
            ] as const
          ).map(([k, label, min, max]) => (
            <label key={k}>
              {label}
              <input
                type="number"
                step={k === 'weight' ? 0.1 : 1}
                value={p[k] || ''}
                min={min}
                max={max}
                onChange={(e) => set({ ...p, [k]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <div className="fields">
          <label>
            Активность
            <select value={p.activity || ''} onChange={(e) => set({ ...p, activity: e.target.value })}>
              <option value="">Не указана</option>
              <option>Низкая</option>
              <option>Средняя</option>
              <option>Высокая</option>
            </select>
          </label>
          <label>
            Пол
            <select value={p.sex || ''} onChange={(e) => set({ ...p, sex: e.target.value })}>
              <option value="">Не указан</option>
              <option>Женский</option>
              <option>Мужской</option>
            </select>
          </label>
        </div>
        <label>
          Ваша цель на приём пищи, ккал
          <input
            type="number"
            min="1"
            max="5000"
            value={p.target || ''}
            onChange={(e) => set({ ...p, target: e.target.value })}
          />
        </label>
        <label>
          Аллергии
          <input
            value={p.allergy || ''}
            maxLength={150}
            onChange={(e) => set({ ...p, allergy: e.target.value })}
          />
        </label>
        <div className="pills">
          {(Object.keys(choices) as Flag[]).map((f) => (
            <button key={f} type="button" aria-pressed={prefs.includes(f)} onClick={() => select(f)}>
              {choices[f]}
            </button>
          ))}
        </div>
        <small>
          Все поля по желанию.{' '}
          {email ? 'Профиль и история сохраняются в аккаунте.' : 'Данные останутся в этом браузере.'} При
          указанной аллергии автоматические замены недоступны.
        </small>
        <button className="primary">
          <Sparkles />
          Сохранить профиль
        </button>
      </form>
      {remove &&
        (confirming ? (
          <div className="stack">
            <p>Удалить аккаунт, профиль, избранное и историю чатов без возможности восстановления?</p>
            <button type="button" onClick={() => confirmRemoval(false)}>
              Отмена
            </button>
            <button type="button" onClick={() => remove().catch((e) => notify(e.message))}>
              Да, удалить навсегда
            </button>
          </div>
        ) : (
          <button type="button" onClick={() => confirmRemoval(true)}>
            Удалить аккаунт
          </button>
        ))}
    </div>
  )
}
