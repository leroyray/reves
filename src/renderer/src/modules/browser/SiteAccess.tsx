import { useEffect, useState } from 'react'
import { Camera, Mic, RotateCcw, Video } from 'lucide-react'
import { create } from 'zustand'
import type { Sense, SiteChoices } from '@shared/browser'
import { ContextMenu, type ContextMenuItem } from '@/components/ContextMenu'
import { useAppStore } from '@/store/useAppStore'
import { hostOf, setPage, usePage } from './browserStore'

/** What the user decided about the camera and microphone, by website */
export const useSites = create<{ sites: SiteChoices }>(() => ({ sites: {} }))

export async function loadSites(): Promise<void> {
  const res = await window.reves.browser?.sites?.()
  if (res?.data) useSites.setState({ sites: res.data })
}

const report = (res: { ok: boolean; error?: string }): void => {
  if (!res.ok) useAppStore.getState().notify(res.error ?? 'That did not work.', 'error')
  void loadSites()
}

/** A website wants the camera or microphone */
export function AskBanner({ tabId }: { tabId: string }): JSX.Element | null {
  const { ask } = usePage(tabId)
  if (!ask) return null
  const answer = async (to: 'allow' | 'block' | null): Promise<void> => {
    setPage(tabId, { ask: null })
    report(await window.reves.browser.answer(ask.id, to))
  }
  return (
    <div className="web-banner" role="alert">
      {ask.senses.includes('camera') ? <Camera /> : <Mic />}
      <p>
        {hostOf(ask.site)} wants to use your {ask.senses.join(' and ')}.
        <small>Allow and Block are remembered for this website. Settings, under Browser, resets them.</small>
      </p>
      <button type="button" className="hm-btn hm-btn-main" onClick={() => void answer('allow')}>Allow</button>
      <button type="button" className="hm-btn" onClick={() => void answer('block')}>Block</button>
      <button type="button" className="hm-btn" onClick={() => void answer(null)}>Not now</button>
    </div>
  )
}

/** Shown for websites that were allowed or blocked before, to change that */
export function SiteButton({ url }: { url: string }): JSX.Element | null {
  const site = URL.canParse(url) ? new URL(url).origin : ''
  const choices = useSites((s) => s.sites[site])
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null)
  useEffect(() => setMenu(null), [site])
  if (!choices) return null
  const allowed = Object.values(choices).includes('allow')
  const label = allowed ? 'This website may use your camera or microphone' : 'Camera or microphone blocked on this website'
  const set = (senses: Sense[], to: 'allow' | 'block' | null) => async (): Promise<void> => report(await window.reves.browser.setSite(site, senses, to))
  const items = (['camera', 'microphone'] as const).flatMap((sense): ContextMenuItem[] =>
    choices[sense]
      ? [{ label: `${choices[sense] === 'allow' ? 'Block' : 'Allow'} ${sense}`, icon: sense === 'camera' ? <Camera className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />, onClick: () => void set([sense], choices[sense] === 'allow' ? 'block' : 'allow')() }]
      : []
  )
  return (
    <>
      <button
        type="button"
        className="web-site-button"
        data-allowed={allowed}
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        onClick={(e) => {
          const { left, bottom } = e.currentTarget.getBoundingClientRect()
          setMenu({ x: left, y: bottom + 4 })
        }}
      >
        <Video />
      </button>
      {menu && (
        <ContextMenu
          {...menu}
          onClose={() => setMenu(null)}
          items={[...items, { separator: true }, { label: 'Ask again next time', icon: <RotateCcw className="w-3.5 h-3.5" />, onClick: () => void set(['camera', 'microphone'], null)() }]}
        />
      )}
    </>
  )
}
