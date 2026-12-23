import { useEffect, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'
import type { Profile, Flag } from './recipes'

export const staticSite = import.meta.env.MODE === 'pages'
export const imagePath = (file: string) => import.meta.env.BASE_URL + 'images/' + file

export type Config = { email: string; ai: boolean; url: string; telegram: string; contact: string }
export type Message = { role: 'user' | 'assistant'; text: string }
export type Version = { flags: Flag[]; messages: Message[]; proposal?: Flag[]; caution?: boolean }
export type Data = { profile: Profile; favorites: string[]; versions: Record<string, Version> }
export const empty: Data = { profile: {}, favorites: [], versions: {} }
export async function api(path: string, payload?: unknown) {
  const res = await fetch(
    '/api/' + path,
    payload
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        }
      : {},
  )
  const result = await res.json()
  if (!res.ok) throw Error(result.error || 'Ошибка соединения')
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
