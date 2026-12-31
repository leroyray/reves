import type { WebviewTag } from 'electron'
import { useEffect, useMemo, useRef, useState } from 'react'
import { isWebUrl, WEB_PARTITION, type WebKey } from '@shared/browser'
import { openDictionary } from '@/modules/dictionary/dictionaryStore'
import { useAppStore } from '@/store/useAppStore'
import { findTabLocation, getAllLeafPanes } from '@/utils/layoutTree'
import { loadDownloads, receiveDownload, useDownloads } from './DownloadsPanel'
import { pressInMenu, usePasswords } from './Passwords'
import { loadSites } from './SiteAccess'
import { loadGuard, useGuard } from './WebGuard'
import { addToNote, forgetPage, isGoogleSignIn, pageKey, setPage, startPage, tabOf, tabWith, useBrowser, usePages, viewOf, views } from './browserStore'

/**
 * Every open web page. They live here rather than inside their tabs, because a page
 * that is moved in the document starts over: this way they survive switching tabs.
 */
export function WebLayer(): JSX.Element {
  const layout = useAppStore((s) => s.metadata.layout)
  const started = usePages((s) => s.started)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void useBrowser.getState().load()
    void loadDownloads()
    void loadSites()
    void loadGuard()
    return window.reves.browser?.onEvent((event) => {
      const app = useAppStore.getState()
      if (event.type === 'notice') {
        app.notify(event.text, event.tone)
        return
      }
      if (event.type === 'guard') {
        useGuard.setState({ guard: event.guard })
        return
      }
      if (event.type === 'passwords') {
        usePasswords.setState({ passwords: event.passwords })
        return
      }
      if (event.type === 'download') {
        receiveDownload(event.item)
        return
      }
      if (event.type === 'download-gone') {
        useDownloads.setState(({ items }) => ({ items: items.filter((d) => d.id !== event.id) }))
        return
      }
      const tabId = tabOf(event.from)
      if (!tabId) {
        if (event.type === 'ask' && event.ask) void window.reves.browser.answer(event.ask.id, null)
        return
      }
      if (event.type === 'ask') {
        setPage(tabId, { ask: event.ask })
        return
      }
      if (event.type === 'blocked') {
        setPage(tabId, { blocked: event.count })
        return
      }
      if (event.type === 'logins') {
        setPage(tabId, { logins: event.menu })
        return
      }
      if (event.type === 'login-key') {
        pressInMenu(tabId, event.key)
        return
      }
      if (event.type === 'offer') {
        setPage(tabId, { offer: event.offer })
        return
      }
      if (event.type === 'word') {
        const { word } = event
        if (!useBrowser.getState().dictionary) return
        // The page counts in its own pixels, which differ when it is zoomed
        const zoom = viewOf(tabId)?.getZoomFactor() ?? 1
        setPage(tabId, { word: word && { ...word, x: word.x * zoom, y: word.y * zoom, width: word.width * zoom, height: word.height * zoom } })
        return
      }
      if (event.type === 'define') {
        openDictionary(event.text)
        return
      }
      if (event.type === 'open') {
        const id = app.openWeb(event.url, { near: tabId, background: event.background })
        if (event.background) startPage(id)
      } else if (event.type === 'quote') void addToNote(tabId, event.text, event.newNote)
      else if (!pageKey(tabId, event.key, true)) passOn(event.key)
    })
  }, [])

  // Pages take the mouse for themselves, which would break dragging across them
  useEffect(() => {
    const start = (): void => setBusy(true)
    const end = (): void => setBusy(false)
    window.addEventListener('pointerdown', start, true)
    window.addEventListener('dragstart', start, true)
    const ends = ['pointerup', 'dragend', 'drop', 'blur']
    ends.forEach((name) => window.addEventListener(name, end, true))
    return () => {
      window.removeEventListener('pointerdown', start, true)
      window.removeEventListener('dragstart', start, true)
      ends.forEach((name) => window.removeEventListener(name, end, true))
    }
  }, [])

  const open = useMemo(
    () => getAllLeafPanes(layout).flatMap((p) => p.tabs.filter((t) => t.kind === 'web' && t.url && started[t.id]).map((t) => t.id)),
    [layout, started]
  )
  return (
    <div className="web-layer" data-busy={busy}>
      {[...open].sort().map((id) => (
        <Page key={id} tabId={id} />
      ))}
    </div>
  )
}

/** Runs one of the app's own shortcuts, pressed while a page had the keyboard */
function passOn({ key, code, ctrl, alt, shift }: WebKey): void {
  document.body.dispatchEvent(
    new KeyboardEvent('keydown', { key, code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, bubbles: true, cancelable: true })
  )
}

function Page({ tabId }: { tabId: string }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const place = usePages((s) => s.places[tabId])
  const failed = usePages((s) => Boolean(s.pages[tabId]?.error))
  const [full, setFull] = useState(false)

  useEffect(() => {
    const view = document.createElement('webview') as WebviewTag
    const entry = { view, ready: false }
    const app = useAppStore.getState
    view.setAttribute('partition', WEB_PARTITION)
    view.setAttribute('allowpopups', 'true') // They open as tabs
    view.src = tabWith(tabId)?.url ?? ''

    const refresh = (): void => {
      if (entry.ready) setPage(tabId, { canBack: view.canGoBack(), canForward: view.canGoForward() })
    }
    const arrived = (url: string): void => {
      if (!isWebUrl(url)) return
      const before = tabWith(tabId)
      app().updateWebTab(tabId, { url })
      setPage(tabId, isGoogleSignIn(url) ? {} : { site: url })
      if (!isGoogleSignIn(url)) useBrowser.getState().visit({ title: before?.title ?? '', url })
      refresh()
    }
    const on = <T,>(name: string, handler: (event: T) => void): void => {
      view.addEventListener(name as 'close', handler as unknown as () => void)
    }

    on('dom-ready', () => {
      entry.ready = true
      refresh()
    })
    on('did-start-loading', () => setPage(tabId, { loading: true }))
    on('did-stop-loading', () => {
      setPage(tabId, { loading: false })
      refresh()
    })
    on<{ isMainFrame: boolean }>('did-start-navigation', (e) => e.isMainFrame && setPage(tabId, { error: null, word: null }))
    on<{ url: string }>('did-navigate', (e) => arrived(e.url))
    on<{ url: string; isMainFrame: boolean }>('did-navigate-in-page', (e) => e.isMainFrame && arrived(e.url))
    on<{ title: string }>('page-title-updated', (e) => {
      const title = e.title.slice(0, 300)
      app().updateWebTab(tabId, { title })
      const { history } = useBrowser.getState()
      const url = tabWith(tabId)?.url
      if (history[0]?.url === url && history[0].title !== title) {
        useBrowser.setState({ history: [{ ...history[0], title }, ...history.slice(1)] })
      }
    })
    on<{ errorCode: number; errorDescription: string; isMainFrame: boolean }>('did-fail-load', (e) => {
      // -3 means that another page was opened before this one had loaded
      if (e.isMainFrame && e.errorCode !== -3) setPage(tabId, { loading: false, error: e.errorDescription || `Error ${e.errorCode}` })
    })
    on('render-process-gone', () => setPage(tabId, { loading: false, error: 'This page stopped working' }))
    on<{ result: { activeMatchOrdinal: number; matches: number } }>('found-in-page', (e) =>
      setPage(tabId, { found: { at: e.result.activeMatchOrdinal, total: e.result.matches } })
    )
    on('enter-html-full-screen', () => setFull(true))
    on('leave-html-full-screen', () => setFull(false))
    on('focus', () => {
      const at = findTabLocation(app().metadata.layout, (t) => t.id === tabId)
      if (at) app().setActivePane(at.paneId)
      // Open menus close, as they do for a click anywhere else
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    })

    views.set(tabId, entry)
    ref.current!.append(view)
    return () => {
      views.delete(tabId)
      view.remove()
      // Still there when React only mounts twice, as it does in development
      setTimeout(() => !tabWith(tabId) && forgetPage(tabId))
    }
  }, [tabId])

  const shown = place && !failed
  return (
    <div
      ref={ref}
      className="web-page"
      data-shown={Boolean(shown || full)}
      data-full={full}
      style={place && !full ? { left: place.x, top: place.y, width: place.width, height: place.height } : undefined}
    />
  )
}
