import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Camera,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  ChevronRight,
  Clock3,
  Copy,
  Flame,
  Heart,
  Mail,
  Menu,
  MessageCircle,
  Play,
  Send,
  Share2,
  Sparkles,
  UserRound,
  UsersRound,
  Utensils,
  RotateCcw,
} from 'lucide-react'
import '@fontsource-variable/onest'
import '@fontsource/lora/cyrillic-500.css'
import '@fontsource/lora/latin-500.css'
import './styles.css'
import {
  api,
  cloud,
  amount,
  empty,
  imagePath,
  staticSite,
  local,
  Mark,
  Modal,
  persist,
  type Config,
  type Data,
  type Version,
} from './common'
import { catalog, ids, recipe, type Id } from './recipes'
import { Chat, ProfileForm } from './Assistant'
import { useTimers } from './Timers'

const titles = {
  recipes: 'Рецепты',
  favorites: 'Избранное',
  chat: 'Чат с KAI',
  profile: 'Мой профиль',
  share: 'Поделиться рецептом',
  cook: 'Готовим вместе',
  menu: 'Меню',
  account: 'Аккаунт',
  photo: 'Фото блюда',
  about: 'Трюфель на террасе',
}
type Page = keyof typeof titles
const links = [
  ['recipes', BookOpen],
  ['favorites', Heart],
  ['chat', MessageCircle],
] as const
const version0: Version = { flags: [], messages: [] }
function currentId(): Id {
  const value = new URLSearchParams(location.search).get('recipe') as Id
  return ids.includes(value) ? value : 'salmon'
}
function Auth({ data, resume }: { data: Data; resume: 'chat' | 'photo' | null }) {
  const [signup, change] = useState(false),
    [error, report] = useState(''),
    [busy, wait] = useState(false)
  return (
    <form
      className="stack"
      onSubmit={async (e) => {
        e.preventDefault()
        report('')
        wait(true)
        const fields = Object.fromEntries(new FormData(e.currentTarget))
        try {
          await api(signup ? 'signup' : 'login', { ...fields, ...(signup ? { data } : {}) })
          if (signup) localStorage.removeItem('kai-guest')
          if (resume) sessionStorage.setItem('kai-resume', resume)
          location.reload()
        } catch (e) {
          report((e as Error).message)
          wait(false)
        }
      }}
    >
      <h3>{signup ? 'Регистрация' : 'Вход'}</h3>
      {resume && <p>Войдите или создайте аккаунт, чтобы задать вопрос ИИ и отправить фото блюда.</p>}
      <label>
        Электронная почта
        <input type="email" name="email" autoComplete="email" required />
      </label>
      <label>
        Пароль
        <input
          type="password"
          name="password"
          minLength={8}
          maxLength={256}
          placeholder="Не менее 8 символов"
          autoComplete={signup ? 'new-password' : 'current-password'}
          required
        />
      </label>
      {signup && (
        <small>
          Почта служит логином. Подтверждение и сброс пароля по почте пока недоступны. Используйте
          уникальный пароль. Профиль, переписка и избранное сохранятся в аккаунте KAI
          {cloud ? ' в Cloudflare D1' : ''}.
        </small>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {signup ? 'Создать аккаунт' : 'Войти'}
      </button>
      <button
        type="button"
        onClick={() => {
          change(!signup)
          report('')
        }}
      >
        {signup ? 'Уже есть аккаунт? Войти' : 'Зарегистрироваться'}
      </button>
    </form>
  )
}
function Share({ id, config }: { id: Id; config: Config }) {
  const url = new URL(config.url || import.meta.env.BASE_URL, location.origin)
  url.searchParams.set('recipe', id)
  const link = url.toString()
  const [qr, setQR] = useState(''),
    [label, copy] = useState('Скопировать ссылку')
  useEffect(() => {
    import('qrcode').then((q) => q.toDataURL(link, { width: 320, margin: 2 })).then(setQR)
  }, [link])
  return (
    <div className="stack centered">
      <strong>{catalog[id].title}</strong>
      {qr && <img className="qr" src={qr} alt="QR-код рецепта" />}
      <small>
        В ссылке только исходный рецепт.{' '}
        {['localhost', '127.0.0.1'].includes(url.hostname) &&
          'Сейчас она работает только на этом компьютере.'}
      </small>
      <input
        aria-label="Ссылка на рецепт"
        readOnly
        value={link}
        onClick={(e) => e.currentTarget.select()}
      />
      <button
        className="primary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(link)
            copy('Ссылка скопирована')
          } catch {
            copy('Выделите ссылку выше')
          }
        }}
      >
        <Copy />
        {label}
      </button>
      {typeof navigator.share === 'function' && (
        <button onClick={() => navigator.share({ title: catalog[id].title, url: link }).catch(() => {})}>
          Пригласить друзей
        </button>
      )}
      {qr && (
        <a href={qr} download={'kai-' + id + '.png'}>
          Скачать QR-код
        </a>
      )}
    </div>
  )
}
function App({ config, initial }: { config: Config; initial: Data }) {
  const [data, setData] = useState(initial)
  const [id, select] = useState(currentId)
  const [page, show] = useState<Page | null>(() => {
    const next = sessionStorage.getItem('kai-resume')
    sessionStorage.removeItem('kai-resume')
    return config.email && (next === 'chat' || next === 'photo') ? next : null
  })
  const [resume, setResume] = useState<'chat' | 'photo' | null>(null)
  const needsLogin = !!cloud && !config.email && config.ai
  function signIn(next: 'chat' | 'photo' | null) {
    setResume(next)
    show('account')
  }
  const [servings, count] = useState(2)
  const [checked, mark] = useState<string[]>([])
  const [index, advance] = useState(0)
  const [notice, notify] = useState('')
  const saved = useRef(Promise.resolve())
  const revision = useRef(config.revision)
  const [syncError, setSyncError] = useState('')
  const { timer, alert, alarms } = useTimers()
  const version = data.versions[id] || version0
  const fav = data.favorites.includes(id)
  const dish = recipe(id, version.flags),
    info = catalog[id],
    step = dish.steps[index] || dish.steps[0]
  const custom = version.flags.length > 0
  const close = () => show(null)
  const go = (next: Id) => {
    if (next !== id) history.pushState(null, '', '?recipe=' + next)
    select(next)
    close()
    window.scrollTo(0, 0)
  }
  useEffect(() => {
    function back() {
      select(currentId())
      close()
    }
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])
  useEffect(() => {
    document.title = info.title + ' · KAI Chef'
    mark([])
    advance(0)
    count(2)
  }, [id])
  useEffect(() => {
    if (data === initial) return
    if (!config.email) {
      try {
        persist('guest', data)
      } catch {
        notify('Не удалось сохранить в этом браузере.')
      }
      return
    }
    saved.current = saved.current
      .then(async () => {
        const result = await api('save', { data, email: config.email, revision: revision.current })
        revision.current = result.revision
        setSyncError('')
      })
      .catch((e) => setSyncError('Изменения не сохранены. ' + e.message))
  }, [data])
  useEffect(() => {
    const t = setTimeout(() => notify(''), 4000)
    return () => clearTimeout(t)
  }, [notice])
  function update(v: Version) {
    if (v.flags !== version.flags) mark([])
    setData((prev) => ({ ...prev, versions: { ...prev.versions, [id]: v } }))
  }
  function toggleFav() {
    setData({
      ...data,
      favorites: fav ? data.favorites.filter((k) => k !== id) : [...data.favorites, id],
    })
    notify(fav ? 'Убрали из избранного' : 'Рецепт в избранном')
  }
  const nav = links.map(([key, Icon]) => (
    <button key={key} className={key === 'recipes' ? 'active' : ''} onClick={() => show(key)}>
      <Icon />
      {titles[key]}
    </button>
  ))
  const account = (
    <button className="profile" onClick={() => show('profile')} aria-label="Мой профиль">
      <span>
        <UserRound />
      </span>
      <b>{data.profile.name || 'Мой профиль'}</b>
      <ChevronDown size={16} />
    </button>
  )
  const kitchen = (
    <button className="outline" onClick={() => show('cook')}>
      <Play size={16} />
      Режим готовки
    </button>
  )
  const infoLinks = (
    <>
      <button onClick={() => show('share')}>
        <Share2 />
        Пригласить друзей
      </button>
      {config.telegram && (
        <a href={config.telegram}>
          <Send />
          Мы в Telegram
        </a>
      )}
      {config.contact && (
        <a href={'mailto:' + config.contact}>
          <Mail />
          Связаться с командой
        </a>
      )}
      <button onClick={() => show('about')}>О проекте</button>
    </>
  )
  return (
    <>
      <header>
        <div className="wrap">
          <button className="logo" onClick={() => go('salmon')}>
            <Mark />
            KAI Chef
          </button>
          <nav>{nav}</nav>
          <div className="profileBox">
            {account}
            <button className="icon mobile" aria-label="Меню" onClick={() => show('menu')}>
              <Menu />
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {config.offline && (
          <p className="warning">
            Нет связи с сервером. Пока доступны гостевые рецепты.{' '}
            <button onClick={() => location.reload()}>Повторить подключение</button>
          </p>
        )}
        {syncError && (
          <p className="warning" role="alert">
            {syncError}
          </p>
        )}
        <section className="hero">
          <div className="visual">
            <img className="cover" src={imagePath(id + '.webp')} alt={info.title} fetchPriority="high" />
            <div className="tools">
              <button
                className={'icon ' + (fav ? 'favorite' : '')}
                aria-pressed={fav}
                aria-label={fav ? 'Убрать из избранного' : 'Добавить в избранное'}
                onClick={toggleFav}
              >
                <Heart fill={fav ? 'currentColor' : 'none'} />
              </button>
              <button className="icon" aria-label="Поделиться" onClick={() => show('share')}>
                <Share2 />
              </button>
            </div>
            <div className="by">
              <img src={imagePath('mark.png')} alt="" />
              Трюфель на террасе
            </div>
          </div>
          <div className="summary">
            <div className="eyebrow">
              <Utensils size={16} />
              {custom ? 'Ваш вариант' : 'Основное блюдо'}
            </div>
            <h1>{info.title}</h1>
            <div className="meta">
              <span>
                <Clock3 />
                {info.time}
              </span>
              <span>
                <ChartNoAxesColumn />
                {info.level}
              </span>
              <span title="Примерно на одну порцию">
                <Flame />
                {dish.nutrition[0]} ккал
              </span>
            </div>
            <p>{custom ? dish.changes.join(' ') : info.description}</p>
            <button className="primary adapt" onClick={() => show('chat')}>
              <Sparkles />
              {custom ? 'Изменить рецепт' : 'Адаптировать под меня'}
              <ArrowRight />
            </button>
            {custom && (
              <button
                className="restore"
                onClick={() => update({ ...version, flags: [], proposal: undefined })}
              >
                <RotateCcw size={16} />
                Вернуть оригинал
              </button>
            )}
          </div>
        </section>
        {(data.profile.allergy || version.caution) && (
          <p className="warning">
            Этот рецепт не проверен на аллергены. Сверьте каждый ингредиент и состав продуктов.
          </p>
        )}
        <div className="details">
          <aside>
            <section className="ingredients">
              <h2>Ингредиенты</h2>
              <div className="servings">
                <span>
                  <UsersRound size={20} />
                  Количество порций
                </span>
                <div>
                  {[2, 4, 6].map((n) => (
                    <button
                      key={n}
                      aria-label={n + (n === 6 ? ' порций' : ' порции')}
                      aria-pressed={servings === n}
                      onClick={() => count(n)}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              {dish.items.map((item) => (
                <label className="ingredient" key={item.name}>
                  <input
                    type="checkbox"
                    checked={checked.includes(item.name)}
                    onChange={(e) =>
                      mark(
                        e.target.checked
                          ? [...checked, item.name]
                          : checked.filter((k) => k !== item.name),
                      )
                    }
                  />
                  <i>
                    <Check />
                  </i>
                  <span>{item.name}</span>
                  <b>
                    {amount(item.amount * servings)} {item.unit}
                  </b>
                </label>
              ))}
            </section>
            <section className="nutrition">
              <h3>На одну порцию</h3>
              <div>
                {['ккал', 'белки, г', 'жиры, г', 'углеводы, г'].map((l, i) => (
                  <span key={l}>
                    <b>{dish.nutrition[i]}</b>
                    {l}
                  </span>
                ))}
              </div>
              <small>
                Приблизительно, по исходным продуктам.{' '}
                {data.profile.target && 'Ваша цель — ' + data.profile.target + ' ккал.'}
              </small>
            </section>
          </aside>
          <section className="method">
            <div className="methodHead">
              <h2>Приготовление</h2>
              {kitchen}
            </div>
            {dish.steps.map((s, i) => (
              <article key={s.title}>
                <span className="number">{i + 1}</span>
                <div>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                  {timer(id + i, s)}
                </div>
              </article>
            ))}
            {config.ai && (
              <button
                className="outline photo"
                onClick={() => (needsLogin ? signIn('photo') : show('photo'))}
              >
                <Camera />
                Оценить блюдо по фото
                <ChevronRight size={17} />
              </button>
            )}
            <small>
              Время приготовления ориентировочное. Для сигнала таймера оставьте страницу открытой и
              включите звук.
            </small>
          </section>
        </div>
      </main>
      <footer>
        <div className="wrap">
          <span>© Трюфель на террасе</span>
          {infoLinks}
        </div>
      </footer>
      {page && (
        <Modal
          key={page}
          kind={page === 'chat' || page === 'photo' ? 'chat' : page}
          title={titles[page]}
          close={close}
        >
          {page === 'menu' && (
            <div className="stack menuLinks">
              {nav}
              {account}
              {infoLinks}
            </div>
          )}
          {(page === 'recipes' || page === 'favorites') && (
            <div className="stack">
              {page === 'favorites' && !data.favorites.length && (
                <>
                  <p>Нажмите на сердечко на фото блюда, чтобы сохранить рецепт здесь.</p>
                  <button className="primary" onClick={() => show('recipes')}>
                    Выбрать рецепт
                  </button>
                </>
              )}
              {ids
                .filter((k) => page === 'recipes' || data.favorites.includes(k))
                .map((k) => (
                  <button key={k} className="recipeRow" onClick={() => go(k)}>
                    <img src={imagePath(k + '.webp')} alt="" />
                    <span>
                      <b>{catalog[k].title}</b>
                      <small>
                        {catalog[k].time} · {catalog[k].level}
                      </small>
                    </span>
                    <ChevronRight />
                  </button>
                ))}
            </div>
          )}
          {page === 'account' && <Auth data={data} resume={resume} />}
          {page === 'profile' && (
            <ProfileForm
              initial={data.profile}
              email={config.email}
              logout={async () => {
                try {
                  await saved.current
                  await api('logout', {})
                  location.reload()
                } catch {
                  notify('Не удалось выйти')
                }
              }}
              account={() => signIn(null)}
              remove={
                cloud && config.email
                  ? async () => {
                      await saved.current
                      await api('delete-account', { confirm: config.email })
                      location.reload()
                    }
                  : undefined
              }
              save={(profile) => {
                setData({ ...data, profile })
                show('chat')
              }}
            />
          )}
          {(page === 'chat' || page === 'photo') && (
            <Chat
              id={id}
              ai={config.ai && !needsLogin}
              signIn={needsLogin ? () => signIn(page) : undefined}
              provider={config.provider}
              profile={data.profile}
              version={version}
              update={update}
              close={close}
              photo={page === 'photo'}
            />
          )}
          {page === 'share' && <Share id={id} config={config} />}
          {page === 'cook' && (
            <div className="stack">
              <small>
                {info.title} · {servings} порц.
              </small>
              <progress value={index + 1} max={dish.steps.length} />
              <strong>
                Шаг {index + 1} из {dish.steps.length}
              </strong>
              <h2>{step.title}</h2>
              <p>{step.text}</p>
              {timer(id + index, step)}
              {dish.steps.map((s, i) =>
                i !== index && alarms[id + i] ? (
                  <div key={i}>
                    {s.timer}
                    {timer(id + i, s)}
                  </div>
                ) : null,
              )}
              <details>
                <summary>Ингредиенты</summary>
                {dish.items.map((it) => (
                  <p key={it.name}>
                    {it.name} — {amount(it.amount * servings)} {it.unit}
                  </p>
                ))}
              </details>
              <div className="cookNav">
                <button
                  className="icon"
                  aria-label="Назад"
                  disabled={!index}
                  onClick={() => advance(index - 1)}
                >
                  <ArrowLeft />
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    if (index + 1 < dish.steps.length) advance(index + 1)
                    else {
                      advance(0)
                      close()
                      notify('Приятного аппетита!')
                    }
                  }}
                >
                  {index + 1 === dish.steps.length ? 'Готово' : 'Дальше'}
                  <ArrowRight />
                </button>
              </div>
            </div>
          )}
          {page === 'about' && (
            <div className="stack">
              <div className="brand">
                <img src={imagePath('brand.png')} alt="Трюфель на террасе" />
              </div>
              <p>
                Я KAI Chef. Помогу приготовить ресторанное блюдо дома. Выберите рецепт, расскажите о
                своих предпочтениях и посмотрите, что изменится.
              </p>
              <p>
                Сейчас здесь три пробных рецепта с иллюстрациями, созданными с помощью ИИ. Состав и
                пищевая ценность ориентировочные. Подсказки шефа не заменяют консультацию врача.
              </p>
              <button className="primary" onClick={() => show('recipes')}>
                Открыть рецепты
              </button>
            </div>
          )}
          {alert}
        </Modal>
      )}
      {!page && alert}
      {!page && notice && <div role="status">{notice}</div>}
    </>
  )
}
async function start() {
  const guest = { email: '', ai: false, url: '', telegram: '', contact: '' }
  const session = staticSite ? guest : await api('session').catch(() => ({ ...guest, offline: true }))
  const initial = session.email ? { ...empty, ...session.data } : local('guest', empty)
  createRoot(document.getElementById('root')!).render(<App config={session} initial={initial} />)
}
start()
