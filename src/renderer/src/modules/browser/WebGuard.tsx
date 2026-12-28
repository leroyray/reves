import { useEffect, useRef, useState } from 'react'
import { Settings, ShieldCheck, ShieldOff } from 'lucide-react'
import { create } from 'zustand'
import { isWebUrl, siteName, type GuardChange, type ProxyKind, type ProxyState, type WebGuard } from '@shared/browser'
import { useAppStore } from '@/store/useAppStore'
import { SettingRow, showSettings, Toggle } from '../SettingsView'
import { reload, usePage } from './browserStore'

/** Ad blocking and the proxy, as the main process reports them. Null until then. */
export const useGuard = create<{ guard: WebGuard | null }>(() => ({ guard: null }))

export async function loadGuard(): Promise<void> {
  const res = await window.reves.browser?.guard?.()
  if (!res?.data) return
  useGuard.setState({ guard: res.data })
  if (!res.data.damaged) return
  const { state } = res.data.proxy
  useAppStore.getState().notify(`Your ad blocking settings were damaged, so they were reset. ${state === 'lost' ? PROXY.lost : 'Your proxy settings were kept.'}`, 'error')
}

async function change(patch: GuardChange): Promise<boolean> {
  const res = await window.reves.browser.setGuard(patch)
  if (res.data) useGuard.setState({ guard: res.data })
  else useAppStore.getState().notify(res.error ?? 'That could not be saved.', 'error')
  return res.ok
}

const PROXY: Record<ProxyState, string> = {
  off: 'Off. Pages connect directly.',
  checking: 'Checking the connection...',
  working: 'Working. Pages go through the proxy.',
  refused: 'The proxy refused the connection. Check the user name and password.',
  failed: 'The proxy does not answer. Pages stay closed until it does, or until you switch it off.',
  lost: 'The proxy settings were damaged. Pages stay closed until you set up the proxy again or switch it off.'
}
const isBroken = (state: ProxyState): boolean => state === 'failed' || state === 'refused' || state === 'lost'

/** In the toolbar: what was blocked on this page, with the switches for it */
export function GuardButton({ tabId, url }: { tabId: string; url: string }): JSX.Element | null {
  const guard = useGuard((s) => s.guard)
  const { blocked } = usePage(tabId)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const ref = useRef<HTMLDivElement>(null)
  const isOpen = at !== null
  useEffect(() => {
    if (!isOpen) return
    const onDown = (e: MouseEvent): void => {
      if (!ref.current?.contains(e.target as Node)) setAt(null)
    }
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') setAt(null)
    }
    document.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [isOpen])

  if (!guard) return null
  const { blockAds, allowed, proxy } = guard
  const site = isWebUrl(url) ? siteName(url) : null
  const isOn = blockAds && !(site && allowed.includes(site))
  const label = `Ad blocking ${isOn ? 'on' : 'off'}${proxy.on ? `, proxy ${isBroken(proxy.state) ? 'not working' : 'on'}` : ''}`
  const toSettings = (): void => {
    setAt(null)
    showSettings('browser')
  }
  return (
    <div ref={ref} className="web-guard-wrap">
      <button
        type="button"
        className="web-guard-button"
        data-on={isOn}
        data-broken={proxy.on && isBroken(proxy.state)}
        aria-label={label}
        title={label}
        aria-expanded={isOpen}
        onClick={(e) => {
          const { right, bottom } = e.currentTarget.getBoundingClientRect()
          setAt(at ? null : { x: right - 290, y: bottom + 5 })
        }}
      >
        {isOn ? <ShieldCheck /> : <ShieldOff />}
        {proxy.on && <span>Proxy</span>}
      </button>
      {at && (
        <div className="web-guard" role="group" aria-label="Ad blocking and proxy" style={{ left: Math.max(8, at.x), top: at.y }}>
          <p>
            <strong>{!isOn || !site ? (blockAds ? 'Ad blocking' : 'Ad blocking is off') : `${blocked} blocked on this page`}</strong>
            <small>{listText(guard)}</small>
          </p>
          {site && blockAds && (
            <div>
              <span>Block on {site}</span>
              <Toggle
                label={`Block ads on ${site}`}
                checked={isOn}
                onChange={(block) => void change({ site: { name: site, block } }).then((ok) => ok && reload(tabId))}
              />
            </div>
          )}
          {!blockAds && (
            <div>
              <span>Block ads and trackers</span>
              <Toggle label="Block ads and trackers" checked={false} onChange={() => void change({ blockAds: true }).then((ok) => ok && site && reload(tabId))} />
            </div>
          )}
          {(proxy.host || proxy.on) && (
            <div>
              <span>
                Proxy
                <small>{PROXY[proxy.state]}</small>
              </span>
              <Toggle label="Use the proxy" checked={proxy.on} onChange={(proxyOn) => void change({ proxyOn })} />
            </div>
          )}
          <button type="button" onClick={toSettings}>
            <Settings />
            {proxy.host ? 'Settings' : 'Set up a proxy'}
          </button>
        </div>
      )}
    </div>
  )
}

function listText({ blockAds, lists }: WebGuard): string {
  if (!blockAds) return 'Ads and trackers are not blocked on any website.'
  const from = lists.updated && new Date(lists.updated).toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })
  if (lists.state === 'loading') return from ? 'Updating the blocklists...' : 'Getting the blocklists. Nothing is blocked until they arrive.'
  if (lists.state === 'failed') return from ? `The last update failed. Blocklists from ${from} are in use.` : 'The blocklists could not be loaded, so nothing is blocked yet.'
  return from ? `Blocklists from ${from}. They update every 4 days.` : 'The blocklists are not loaded yet.'
}

const FIELD = 'px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none'
const KINDS: Array<{ id: ProxyKind; label: string; port: number; about: string }> = [
  { id: 'https', label: 'HTTPS', port: 443, about: 'Encrypted between this computer and the proxy.' },
  { id: 'http', label: 'HTTP', port: 8080, about: 'Not encrypted: others on your network can see your proxy password and which websites you open.' },
  { id: 'socks5', label: 'SOCKS5', port: 1080, about: 'Not encrypted: others on your network can see which websites you open. Proxies that need a password do not work with this type.' }
]

export function GuardSettings(): JSX.Element | null {
  const guard = useGuard((s) => s.guard)
  if (!guard) return null
  const { blockAds, allowed, lists, proxy } = guard
  return (
    <>
      <SettingRow label="Block Ads and Trackers" description={blockAds ? listText(guard) : 'Uses EasyList and EasyPrivacy. Some ads, such as those in YouTube videos, may still show.'}>
        <div className="flex items-center gap-3">
          {blockAds && (
            <button
              type="button"
              className="hm-btn"
              disabled={lists.state === 'loading'}
              onClick={() =>
                void window.reves.browser.updateLists().then((res) =>
                  useAppStore.getState().notify(res.ok ? 'The blocklists are up to date.' : 'The blocklists could not be updated. Check your connection.', res.ok ? 'success' : 'error')
                )
              }
            >
              Update now
            </button>
          )}
          <Toggle label="Block ads and trackers" checked={blockAds} onChange={(on) => void change({ blockAds: on })} />
        </div>
      </SettingRow>
      {allowed.length > 0 && (
        <SettingRow label="Websites with Ads" description={`Ads are not blocked on ${allowed.join(', ')}.`}>
          <button type="button" className="hm-btn" onClick={() => void change({ blockEverywhere: true })}>
            Block on all
          </button>
        </SettingRow>
      )}
      <SettingRow
        label="Proxy"
        description={proxy.host || proxy.on ? PROXY[proxy.state] : 'Sends the browser through a server you choose, so that websites see its address instead of yours.'}
      >
        <div className="flex items-center gap-3">
          {proxy.on && proxy.host && (
            <button type="button" className="hm-btn" disabled={proxy.state === 'checking'} onClick={() => void window.reves.browser.checkProxy()}>
              Check again
            </button>
          )}
          <Toggle label="Use the proxy" checked={proxy.on} disabled={!proxy.host && !proxy.on} onChange={(proxyOn) => void change({ proxyOn })} />
        </div>
      </SettingRow>
      <ProxyForm key={JSON.stringify([proxy.kind, proxy.host, proxy.port, proxy.user, proxy.hasPassword])} proxy={proxy} />
    </>
  )
}

function ProxyForm({ proxy }: { proxy: WebGuard['proxy'] }): JSX.Element {
  const [kind, setKind] = useState(proxy.kind)
  const [host, setHost] = useState(proxy.host)
  const [port, setPort] = useState(String(proxy.port))
  const [user, setUser] = useState(proxy.user)
  const [password, setPassword] = useState('')
  const isChanged = kind !== proxy.kind || host.trim() !== proxy.host || port !== String(proxy.port) || user !== proxy.user || password !== ''
  const hasLogin = kind !== 'socks5'
  const save = async (): Promise<void> => {
    const next = { kind, host: host.trim(), port: Number(port), user: hasLogin ? user.trim() : '', ...(hasLogin && password ? { password } : {}) }
    if (await change({ proxy: next })) useAppStore.getState().notify(next.host ? 'The proxy is saved.' : 'The proxy is removed.', 'success')
  }
  return (
    <form
      className="web-proxy"
      onSubmit={(e) => {
        e.preventDefault()
        void save()
      }}
    >
      <div>
        <select
          aria-label="Proxy type"
          value={kind}
          className={FIELD}
          onChange={(e) => {
            const to = KINDS.find((k) => k.id === e.target.value)!
            // A port that was typed in stays
            if (KINDS.some((k) => String(k.port) === port)) setPort(String(to.port))
            setKind(to.id)
          }}
        >
          {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
        </select>
        <input aria-label="Proxy server" placeholder="Server, such as proxy.example.com" value={host} spellCheck={false} onChange={(e) => setHost(e.target.value)} className={`${FIELD} flex-1 min-w-0`} />
        <input aria-label="Proxy port" placeholder="Port" inputMode="numeric" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} className={`${FIELD} w-20`} />
      </div>
      {hasLogin && (
        <div>
          <input aria-label="Proxy user name" placeholder="User name, if it needs one" value={user} autoComplete="off" spellCheck={false} onChange={(e) => setUser(e.target.value)} className={`${FIELD} flex-1 min-w-0`} />
          <input
            aria-label="Proxy password"
            type="password"
            placeholder={proxy.hasPassword ? 'Password saved' : 'Password'}
            value={password}
            autoComplete="new-password"
            onChange={(e) => setPassword(e.target.value)}
            className={`${FIELD} flex-1 min-w-0`}
          />
        </div>
      )}
      <div>
        <p className="text-2xs">
          {KINDS.find((k) => k.id === kind)!.about} It covers only this browser, not the rest of Rêves or your computer, and whoever runs the proxy can see which websites you open.
        </p>
        <button type="submit" className="hm-btn hm-btn-main" disabled={!isChanged}>Save</button>
      </div>
    </form>
  )
}
