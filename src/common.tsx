import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Profile, Flag } from './recipes'

const remote = import.meta.env.VITE_KAI_API?.trim()
export const cloud = remote ? new URL(remote).origin : ''
export const staticSite = import.meta.env.MODE === 'pages' && !cloud
export const imagePath = (file: string) => import.meta.env.BASE_URL + 'images/' + file

export type Config = {
  email: string
  ai: boolean
  provider?: string
  revision?: number
  offline?: boolean
  url: string
  telegram: string
  contact: string
}
export type Message = { role: 'user' | 'assistant'; text: string }
export type Version = { flags: Flag[]; messages: Message[]; proposal?: Flag[]; caution?: boolean }
export type Data = { profile: Profile; favorites: string[]; versions: Record<string, Version> }
export const empty: Data = { profile: {}, favorites: [], versions: {} }
const sessionKey = 'kai-session:' + cloud
export async function api(path: string, payload?: Record<string, unknown>) {
  const headers = new Headers()
  const token = cloud && sessionStorage.getItem(sessionKey)
  if (token) headers.set('Authorization', 'Bearer ' + token)
  if (payload) headers.set('Content-Type', 'application/json')
  if (cloud && (path === 'login' || path === 'signup') && payload) {
    const email = String(payload.email).trim().toLowerCase()
    const enc = new TextEncoder()
    const key = await crypto.subtle.importKey(
      'raw',
      enc.encode(String(payload.password)),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('kai-chef:v1:' + email), iterations: 600000 },
      key,
      256,
    )
    const proof = Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('')
    payload = { email, proof, data: payload.data }
  }
  const res = await fetch(cloud + '/api/' + path, {
    method: payload ? 'POST' : 'GET',
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    credentials: cloud ? 'omit' : 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(path === 'chef' ? 55000 : 12000),
  }).catch(() => {
    throw Error('Сервер недоступен. Проверьте соединение и попробуйте ещё раз.')
  })
  const result = await res.json().catch(() => {
    throw Error('Сервер не ответил. Попробуйте позже.')
  })
  if (
    cloud &&
    (res.status === 401 ||
      (res.ok &&
        (path === 'logout' || path === 'delete-account' || (path === 'session' && !result.email))))
  )
    sessionStorage.removeItem(sessionKey)
  if (!res.ok) {
    const message =
      path === 'chef' && res.status >= 500
        ? 'ИИ временно недоступен. Попробуйте позже.'
        : result.error || 'Ошибка соединения'
    throw Object.assign(new Error(message), { status: res.status })
  }
  if (cloud && (path === 'login' || path === 'signup')) sessionStorage.setItem(sessionKey, result.token)
  return result
}
export function local<T>(key: string, fallback: T): T {
  try {
    return JSON.parse(localStorage.getItem('kai-' + key) || 'null') ?? fallback
  } catch {
    return fallback
  }
}
export function persist(key: string, value: unknown) {
  localStorage.setItem('kai-' + key, JSON.stringify(value))
}
export function Mark() {
  return (
    <span className="mark">
      <img src={imagePath('mark.png')} alt="" />
    </span>
  )
}
export function Modal({
  title,
  close,
  children,
  kind = '',
}: {
  title: string
  close: () => void
  children: ReactNode
  kind?: string
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current!
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={kind}
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="inside">
        <div className="modalTitle">
          <h2>{title}</h2>
          <button className="icon" aria-label="Закрыть" onClick={close}>
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export const amount = (x: number) => x.toLocaleString('ru-RU', { maximumFractionDigits: 1 })
