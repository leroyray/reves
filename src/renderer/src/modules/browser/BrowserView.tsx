import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels'
import { ArrowLeft, ArrowRight, ChevronDown, ChevronUp, Compass, ExternalLink, Globe2, Info, Pencil, RotateCw, Star, Trash2, X } from 'lucide-react'
import type { WebPage } from '@shared/browser'
import type { TabItem } from '@shared/types'
import { ContextMenu } from '@/components/ContextMenu'
import { rememberWebTab, useAppStore } from '@/store/useAppStore'
import { AddressBar } from './AddressBar'
import { DownloadsButton, DownloadsPanel, useDownloads } from './DownloadsPanel'
import { NotesPanel } from './NotesPanel'
import { activeWebTab, goTo, hostOf, isGoogleSignIn, openInNormalBrowser, pageKey, reload, setPlace, useBrowser, usePage, viewOf } from './browserStore'
import './browser.css'

/** One web tab: its bars, the page, and a note beside it. The page itself is drawn by WebLayer. */
export function BrowserView({ tab }: { tab: TabItem }): JSX.Element {
  const notesOpen = useBrowser((s) => s.notesOpen)
  const downloadsOpen = useDownloads((s) => s.open)
  const tabId = tab.id

  useEffect(() => rememberWebTab(tabId), [tabId])
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.defaultPrevented || activeWebTab() !== tabId || document.querySelector('[aria-modal="true"]')) return
      if (pageKey(tabId, { key: e.key, code: e.code, ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey }, false)) e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tabId])

  if (!window.reves.browser) {
    return <div className="web-blank"><p>Close and restart Rêves to start using the browser.</p></div>
  }
  return (
    <div className="web-view">
      <Toolbar tab={tab} />
      <Bookmarks tabId={tabId} />
      <PanelGroup direction="horizontal" autoSaveId="reves-browser-notes" className="web-body">
        <Panel id="page" order={1} minSize={30}>
          <PageArea tab={tab} />
        </Panel>
        {(notesOpen || downloadsOpen) && (
          <>
            <PanelResizeHandle className="w-[3px] bg-border-subtle hover:bg-accent cursor-col-resize" />
            <Panel id="notes" order={2} defaultSize={38} minSize={20}>
              {/* One above the other, so that a download can be dragged into the note */}
              <PanelGroup direction="vertical" autoSaveId="reves-browser-side" className="web-side">
                {notesOpen && (
                  <Panel id="note" order={1} minSize={25}>
                    <NotesPanel tabId={tabId} />
                  </Panel>
                )}
                {notesOpen && downloadsOpen && <PanelResizeHandle className="h-[3px] bg-border-subtle hover:bg-accent cursor-row-resize" />}
                {downloadsOpen && (
                  <Panel id="downloads" order={2} defaultSize={notesOpen ? 40 : 100} minSize={15}>
                    <DownloadsPanel />
                  </Panel>
                )}
              </PanelGroup>
            </Panel>
          </>
        )}
      </PanelGroup>
    </div>
  )
}

function Toolbar({ tab }: { tab: TabItem }): JSX.Element {
  const url = tab.url ?? ''
  const { canBack, canForward, loading, site } = usePage(tab.id)
  const saved = useBrowser((s) => s.bookmarks.some((b) => b.url === url))
  const star = saved ? 'Remove bookmark' : 'Bookmark this page'
  return (
    <div className="web-bar">
      <button type="button" aria-label="Previous page" title="Previous page" disabled={!canBack} onClick={() => viewOf(tab.id)?.goBack()}>
        <ArrowLeft />
      </button>
      <button type="button" aria-label="Next page" title="Next page" disabled={!canForward} onClick={() => viewOf(tab.id)?.goForward()}>
        <ArrowRight />
      </button>
      {loading && url ? (
        <button type="button" aria-label="Stop loading" title="Stop loading" onClick={() => viewOf(tab.id)?.stop()}>
          <X />
        </button>
      ) : (
        <button type="button" aria-label="Reload" title="Reload (Ctrl+R)" disabled={!url} onClick={() => reload(tab.id)}>
          <RotateCw />
        </button>
      )}
      <AddressBar tabId={tab.id} url={url} />
      <button type="button" aria-label={star} title={star} aria-pressed={saved} disabled={!url} onClick={() => useBrowser.getState().toggleBookmark({ title: tab.title, url })}>
        <Star />
      </button>
      <button
        type="button"
        className="web-outside"
        aria-label="Open in normal browser"
        title="Open in your normal browser"
        disabled={!url}
        onClick={() => openInNormalBrowser(isGoogleSignIn(url) ? (site ?? url) : url)}
      >
        <ExternalLink />
      </button>
      <DownloadsButton />
      {loading && url && <i className="web-loading" />}
    </div>
  )
}

function Bookmarks({ tabId }: { tabId: string }): JSX.Element | null {
  const bookmarks = useBrowser((s) => s.bookmarks)
  const [menu, setMenu] = useState<{ x: number; y: number; page: WebPage } | null>(null)
  if (bookmarks.length === 0) return null
  const rename = async (page: WebPage): Promise<void> => {
    const title = await useAppStore.getState().prompt({ title: 'Rename bookmark', initialValue: page.title, confirmLabel: 'Rename' })
    if (!title?.trim()) return
    useBrowser.setState((s) => ({ bookmarks: s.bookmarks.map((b) => (b.url === page.url ? { ...b, title: title.trim() } : b)) }))
  }
  return (
    <nav className="web-bookmarks" aria-label="Bookmarks">
      {bookmarks.map((page) => (
        <button
          key={page.url}
          type="button"
          title={`${page.title}\n${page.url}`}
          onClick={() => goTo(tabId, page.url)}
          onAuxClick={(e) => e.button === 1 && useAppStore.getState().openWeb(page.url)}
          onContextMenu={(e) => {
            e.preventDefault()
            setMenu({ x: e.clientX, y: e.clientY, page })
          }}
        >
          <Globe2 />
          <span>{page.title}</span>
        </button>
      ))}
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
          items={[
            { label: 'Open in new tab', icon: <Compass className="w-3.5 h-3.5" />, onClick: () => useAppStore.getState().openWeb(menu.page.url) },
            { label: 'Rename', icon: <Pencil className="w-3.5 h-3.5" />, onClick: () => void rename(menu.page) },
            { label: 'Remove', danger: true, icon: <Trash2 className="w-3.5 h-3.5" />, onClick: () => useBrowser.getState().toggleBookmark(menu.page) }
          ]}
        />
      )}
    </nav>
  )
}

function PageArea({ tab }: { tab: TabItem }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const { error, site } = usePage(tab.id)
  const [stay, setStay] = useState(false)
  const url = tab.url ?? ''
  const blocked = isGoogleSignIn(url) && !stay

  // Tells WebLayer where the page goes. Moving without changing size happens too, so after every change.
  const measure = (): void => {
    if (!ref.current) return
    const { x, y, width, height } = ref.current.getBoundingClientRect()
    if (width > 0 && height > 0) setPlace(tab.id, { x, y, width, height })
  }
  const latest = useRef(measure)
  latest.current = measure
  useLayoutEffect(() => measure())
  useLayoutEffect(() => {
    const observer = new ResizeObserver(() => latest.current())
    observer.observe(ref.current!)
    const again = (): void => latest.current()
    window.addEventListener('resize', again)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', again)
      setPlace(tab.id, null)
    }
  }, [tab.id, Boolean(url)])

  return (
    <div className="web-area">
      {blocked && (
        <div className="web-banner" role="status">
          <Info />
          <p>
            Google may not allow sign-in here.
            <small>Use the site's email and password instead, or continue in your normal browser.</small>
          </p>
          <button type="button" className="hm-btn hm-btn-main" onClick={() => openInNormalBrowser(site ?? url)}>Open in normal browser</button>
          <button type="button" className="hm-btn" onClick={() => setStay(true)}>Stay here</button>
        </div>
      )}
      <FindBar tabId={tab.id} />
      <div ref={ref} className="web-slot">
        {!url ? (
          <StartPage tabId={tab.id} />
        ) : (
          error && (
            <div className="web-blank" role="alert">
              <h2>This page could not be shown</h2>
              <p>{error === 'This page stopped working' ? error : `${hostOf(url)} did not answer, or the address is wrong.`}</p>
              <small>{error}</small>
              <div>
                <button type="button" className="hm-btn hm-btn-main" onClick={() => reload(tab.id)}>Try again</button>
                <button type="button" className="hm-btn" onClick={() => openInNormalBrowser(url)}>Open in normal browser</button>
              </div>
            </div>
          )
        )}
      </div>
    </div>
  )
}

function StartPage({ tabId }: { tabId: string }): JSX.Element {
  const bookmarks = useBrowser((s) => s.bookmarks)
  const history = useBrowser((s) => s.history)
  const list = (title: string, pages: WebPage[]): JSX.Element | null =>
    pages.length === 0 ? null : (
      <section>
        <h2>{title}</h2>
        {pages.map((p) => (
          <button key={p.url} type="button" title={p.url} onClick={() => goTo(tabId, p.url)}>
            <Globe2 />
            <span>{p.title || p.url}</span>
            <small>{hostOf(p.url)}</small>
          </button>
        ))}
      </section>
    )
  return (
    <div className="web-start">
      {bookmarks.length + history.length === 0 && (
        <div className="web-blank">
          <Compass />
          <p>Type an address or search above. The star keeps a page as a bookmark.</p>
        </div>
      )}
      {list('Bookmarks', bookmarks)}
      {list('Recent pages', history.slice(0, 12))}
    </div>
  )
}

function FindBar({ tabId }: { tabId: string }): JSX.Element | null {
  const input = useRef<HTMLInputElement>(null)
  const { found } = usePage(tabId)
  const [text, setText] = useState<string | null>(null)
  const open = text !== null

  useEffect(() => {
    const show = (e: Event): void => {
      if ((e as CustomEvent<string>).detail !== tabId || !viewOf(tabId)) return
      setText((t) => t ?? '')
      window.focus()
      setTimeout(() => input.current?.select())
    }
    window.addEventListener('reves-find-in-page', show)
    return () => window.removeEventListener('reves-find-in-page', show)
  }, [tabId])

  if (!open) return null
  const search = (words: string, options?: { forward?: boolean; findNext?: boolean }): void => {
    if (words) viewOf(tabId)?.findInPage(words, options)
    else viewOf(tabId)?.stopFindInPage('clearSelection')
  }
  const close = (): void => {
    setText(null)
    viewOf(tabId)?.stopFindInPage('keepSelection')
    viewOf(tabId)?.focus()
  }
  return (
    <div className="web-find" role="search">
      <input
        ref={input}
        autoFocus
        aria-label="Find on this page"
        placeholder="Find on this page"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          search(e.target.value)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') search(text, { forward: !e.shiftKey, findNext: false })
          else if (e.key === 'Escape') close()
          else return
          e.preventDefault()
        }}
      />
      <span role="status">{text && found ? (found.total ? `${found.at} of ${found.total}` : 'Not found') : ''}</span>
      <button type="button" aria-label="Previous match" onClick={() => search(text, { forward: false, findNext: false })}><ChevronUp /></button>
      <button type="button" aria-label="Next match" onClick={() => search(text, { forward: true, findNext: false })}><ChevronDown /></button>
      <button type="button" aria-label="Close find" onClick={close}><X /></button>
    </div>
  )
}
