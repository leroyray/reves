import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, Copy, Eye, EyeOff, KeyRound, Pencil, Settings2, Trash2, X } from 'lucide-react'
import { create } from 'zustand'
import type { Login, LoginMenuKey, Passwords } from '@shared/passwords'
import { useAppStore } from '@/store/useAppStore'
import { SettingRow, showSettings, Toggle } from '../SettingsView'
import { hostOf, setPage, usePage, usePages, viewOf } from './browserStore'

export const usePasswords = create<{ passwords: Passwords | null }>(() => ({ passwords: null }))

export async function loadPasswords(): Promise<void> {
  const res = await window.reves.passwords?.list()
  if (res?.data) usePasswords.setState({ passwords: res.data })
}

/** True when it worked. Otherwise the user is told why not. */
function worked(res: { ok: boolean; error?: string }): boolean {
  if (!res.ok) useAppStore.getState().notify(res.error ?? 'That did not work.', 'error')
  return res.ok
}

const isPlain = (site: string): boolean => site.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(site)

/** Offers to save the login that was just used */
export function SaveBanner({ tabId }: { tabId: string }): JSX.Element | null {
  const { offer } = usePage(tabId)
  if (!offer) return null
  const answer = async (to: 'save' | 'never' | 'no'): Promise<void> => {
    if (worked(await window.reves.passwords.offer(offer.id, to))) setPage(tabId, { offer: null })
  }
  const isUpdate = offer.kind === 'update'
  return (
    <div className="web-banner" role="status">
      <KeyRound />
      <p>
        {isUpdate ? 'Update' : 'Save'} the password for {hostOf(offer.site)}?
        <small>
          {offer.user || 'No user name'}
          {isPlain(offer.site) && ' · This website is not encrypted, so others on your network can see the password.'}
        </small>
      </p>
      <button type="button" className="hm-btn hm-btn-main" onClick={() => void answer('save')}>{isUpdate ? 'Update' : 'Save'}</button>
      {!isUpdate && <button type="button" className="hm-btn" onClick={() => void answer('never')}>Never here</button>}
      <button type="button" className="hm-btn" onClick={() => void answer('no')}>Not now</button>
    </div>
  )
}

/** Keys pressed in the page while its menu is open */
export const pressInMenu = (tabId: string, key: LoginMenuKey): void =>
  void window.dispatchEvent(new CustomEvent('reves-login-key', { detail: { tabId, key } }))

/** Saved logins below the field the user is in. Drawn by the app, so the website cannot see it. */
export function LoginMenu({ tabId }: { tabId: string }): JSX.Element | null {
  const { logins: menu } = usePage(tabId)
  const place = usePages((s) => s.places[tabId])
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState(-1)
  const [spot, setSpot] = useState({ left: 0, top: 0 })
  const close = (): void => setPage(tabId, { logins: null })

  const pick = async (index: number): Promise<void> => {
    close()
    const login = menu?.logins[index]
    if (!login) {
      showSettings('browser')
      return
    }
    const view = viewOf(tabId)
    if (!view) return
    view.focus()
    worked(await window.reves.passwords.fill(view.getWebContentsId(), login.id))
  }

  useEffect(() => setAt(-1), [menu])
  useLayoutEffect(() => {
    if (!menu || !place || !ref.current) return
    const { offsetWidth, offsetHeight } = ref.current
    const { x, y, height } = menu.field
    const below = place.y + y + height + 4
    const fits = below + offsetHeight <= place.y + place.height
    setSpot({
      left: Math.max(place.x + 4, Math.min(place.x + x, place.x + place.width - offsetWidth - 4)),
      top: Math.max(place.y + 4, fits ? below : place.y + y - offsetHeight - 4)
    })
  }, [menu, place])

  const latest = useRef({ pick, at })
  latest.current = { pick, at }
  const count = (menu?.logins.length ?? 0) + 1
  useEffect(() => {
    if (!menu) return
    const onKey = (e: Event): void => {
      const { tabId: tab, key } = (e as CustomEvent<{ tabId: string; key: LoginMenuKey }>).detail
      if (tab !== tabId) return
      if (key !== 'pick') setAt((i) => (key === 'next' ? (i + 1) % count : (i <= 0 ? count : i) - 1))
      else if (latest.current.at >= 0) void latest.current.pick(latest.current.at)
    }
    const outside = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) close()
    }
    window.addEventListener('reves-login-key', onKey)
    window.addEventListener('mousedown', outside)
    window.addEventListener('resize', close)
    return () => {
      window.removeEventListener('reves-login-key', onKey)
      window.removeEventListener('mousedown', outside)
      window.removeEventListener('resize', close)
    }
  }, [menu, tabId, count])
  // A menu left behind in a hidden tab would reappear with it
  useEffect(() => close, [tabId])

  // Only a mouse that really moves: the menu may open right under one that rests
  const hover = (i: number) => (e: React.MouseEvent): void => {
    if (e.movementX || e.movementY) setAt(i)
  }

  if (!menu || !place) return null
  return createPortal(
    // Pressing the mouse here must not take the keyboard from the page
    <div ref={ref} className="web-logins" role="listbox" aria-label="Saved logins" style={{ ...spot, minWidth: Math.min(Math.max(menu.field.width, 220), 340) }} onMouseDown={(e) => e.preventDefault()}>
      {menu.logins.map((login, i) => (
        <div key={login.id} role="option" aria-selected={i === at} onMouseMove={hover(i)} onClick={() => void pick(i)}>
          <KeyRound />
          <span>
            {login.user || 'No user name'}
            <small>••••••••••</small>
          </span>
        </div>
      ))}
      <div role="option" className="web-logins-manage" aria-selected={at === count - 1} onMouseMove={hover(count - 1)} onClick={() => void pick(count - 1)}>
        <Settings2 />
        <span>Manage passwords</span>
      </div>
    </div>,
    document.body
  )
}

/* ---- In Settings ---- */

export function PasswordSettings(): JSX.Element | null {
  const { passwords } = usePasswords()
  const [search, setSearch] = useState('')
  useEffect(() => void loadPasswords(), [])
  if (!window.reves.passwords) return null
  const logins = passwords?.logins ?? []
  const words = search.trim().toLowerCase()
  const shown = logins.filter((l) => `${l.site} ${l.user}`.toLowerCase().includes(words))
  return (
    <section className="pw-settings">
      <SettingRow
        label="Save and Fill Passwords"
        description="Offers to save logins, and to fill them in on the same website. Encrypted by Windows for your account and kept only on this computer."
      >
        <Toggle label="Save and fill passwords" checked={passwords?.on ?? true} onChange={(on) => void window.reves.passwords.switch(on).then(worked)} />
      </SettingRow>
      {passwords?.damaged && <p role="alert">Your saved passwords could not be read. The old file was kept, and this is a new list.</p>}
      <header>
        <h3>Passwords</h3>
        <small>{logins.length === 1 ? '1 login' : `${logins.length} logins`}</small>
        {logins.length > 0 && <input type="search" aria-label="Search passwords" placeholder="Search" value={search} onChange={(e) => setSearch(e.target.value)} />}
      </header>
      {logins.length === 0 && <p>Sign in to a website in the browser, and Rêves offers to save the login.</p>}
      {logins.length > 0 && shown.length === 0 && <p>No login matches.</p>}
      <ul>
        {shown.map((login) => (
          <LoginRow key={login.id} login={login} />
        ))}
      </ul>
      {passwords && passwords.never.length > 0 && (
        <>
          <header>
            <h3>Never Saved</h3>
          </header>
          <ul>
            {passwords.never.map((site) => (
              <li key={site}>
                <div>
                  <strong>{hostOf(site)}</strong>
                </div>
                <button type="button" aria-label={`Offer to save on ${hostOf(site)} again`} title="Offer to save again" onClick={() => void window.reves.passwords.allow(site).then(worked)}>
                  <X />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  )
}

function LoginRow({ login }: { login: Login }): JSX.Element {
  const [password, setPassword] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ user: string; password: string } | null>(null)
  const host = hostOf(login.site)
  const api = window.reves.passwords

  const show = async (): Promise<void> => {
    if (password !== null) return setPassword(null)
    const res = await api.reveal(login.id)
    if (worked(res)) setPassword(res.data ?? null)
  }
  const copy = async (): Promise<void> => {
    if (worked(await api.copy(login.id))) useAppStore.getState().notify('Password copied. It leaves the clipboard in a minute.', 'success')
  }
  const remove = async (): Promise<void> => {
    const sure = await useAppStore.getState().confirm({
      title: 'Delete this password?',
      message: `The login ${login.user ? `"${login.user}" ` : ''}for ${host} is deleted from Rêves. Your account on the website stays.`,
      confirmLabel: 'Delete',
      variant: 'danger'
    })
    if (sure) worked(await api.remove(login.id))
  }

  if (draft) {
    return (
      <li>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void api.edit(login.id, { user: draft.user, ...(draft.password ? { password: draft.password } : {}) }).then((res) => {
              if (!worked(res)) return
              setDraft(null)
              setPassword(null)
            })
          }}
        >
          <strong>{host}</strong>
          <input autoFocus aria-label="User name" placeholder="User name" autoComplete="off" value={draft.user} onChange={(e) => setDraft({ ...draft, user: e.target.value })} />
          <input type="password" aria-label="New password" placeholder="New password (empty keeps it)" autoComplete="new-password" value={draft.password} onChange={(e) => setDraft({ ...draft, password: e.target.value })} />
          <button type="submit" aria-label="Save changes" title="Save changes"><Check /></button>
          <button type="button" aria-label="Cancel" title="Cancel" onClick={() => setDraft(null)}><X /></button>
        </form>
      </li>
    )
  }
  return (
    <li>
      <div>
        <strong title={login.site}>{host}</strong>
        <small>{login.user || 'No user name'}</small>
      </div>
      <code>{password ?? '••••••••••'}</code>
      <button type="button" aria-label={`${password === null ? 'Show' : 'Hide'} password for ${host}`} title={password === null ? 'Show' : 'Hide'} onClick={() => void show()}>{password === null ? <Eye /> : <EyeOff />}</button>
      <button type="button" aria-label={`Copy password for ${host}`} title="Copy" onClick={() => void copy()}><Copy /></button>
      <button type="button" aria-label={`Edit login for ${host}`} title="Edit" onClick={() => setDraft({ user: login.user, password: '' })}><Pencil /></button>
      <button type="button" aria-label={`Delete login for ${host}`} title="Delete" onClick={() => void remove()}><Trash2 /></button>
    </li>
  )
}
