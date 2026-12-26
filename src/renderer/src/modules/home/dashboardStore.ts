import { create } from 'zustand'
import {
  createHubPage,
  HOME_ID,
  normalizeDashboard,
  type DashboardData,
  type DashboardPage,
  type DashboardWidget
} from '@shared/dashboard'
import { normalizePath } from '@shared/utils'
import { registerFlusher } from '@/utils/flushRegistry'
import { toFileUrl } from '@/modules/editor/fileUrl'

interface DashboardState {
  root: string | null
  data: DashboardData | null
  error: string | null
  /** Resolves true when a damaged file had to be set aside. */
  load: (root: string, name: string) => Promise<boolean>
  update: (change: (data: DashboardData) => DashboardData) => void
  updatePage: (pageId: string, change: (page: DashboardPage) => DashboardPage) => void
  updateWidget: (pageId: string, widgetId: string, patch: Partial<DashboardWidget>) => void
  updateConfig: (pageId: string, widgetId: string, patch: Record<string, unknown>) => void
  addHub: (title: string, image: string | null) => string
  removeHub: (hubId: string) => void
  remapPath: (oldPath: string, newPath: string) => void
}

let timer: ReturnType<typeof setTimeout> | null = null
let pending: { root: string; data: DashboardData } | null = null

async function flush(): Promise<void> {
  if (timer) clearTimeout(timer)
  const save = pending
  pending = null
  if (!save) return
  const res = await window.reves.dashboard.save(save.root, save.data)
  useDashboardStore.setState({ error: res.ok ? null : `Home could not be saved: ${res.error}` })
}
registerFlusher(flush)

export const useDashboardStore = create<DashboardState>((set, get) => ({
  root: null,
  data: null,
  error: null,

  load: async (root, name) => {
    await flush()
    set({ root, data: null, error: null })
    const res = await window.reves.dashboard.load(root)
    if (get().root !== root) return false
    if (!res.ok || !res.data) {
      // Without the saved file nothing may be written, or it would be replaced by an empty one
      set({ error: res.error ?? 'Home could not be loaded.' })
      return false
    }
    set({ data: normalizeDashboard(res.data.data, name) })
    return res.data.damaged
  },

  update: (change) => {
    const { data, root } = get()
    if (!data || !root) return
    const next = change(data)
    if (next === data) return
    set({ data: next })
    pending = { root, data: next }
    if (timer) clearTimeout(timer)
    timer = setTimeout(flush, 400)
  },

  updatePage: (pageId, change) =>
    get().update((d) =>
      pageId === HOME_ID
        ? { ...d, home: change(d.home) }
        : { ...d, hubs: d.hubs.map((h) => (h.id === pageId ? change(h) : h)) }
    ),

  updateWidget: (pageId, widgetId, patch) =>
    get().updatePage(pageId, (p) => ({
      ...p,
      widgets: p.widgets.map((w) => (w.id === widgetId ? { ...w, ...patch } : w))
    })),

  updateConfig: (pageId, widgetId, patch) =>
    get().updatePage(pageId, (p) => ({
      ...p,
      widgets: p.widgets.map((w) =>
        w.id === widgetId ? { ...w, config: { ...w.config, ...patch } } : w
      )
    })),

  addHub: (title, image) => {
    const hub = createHubPage(title, image)
    get().update((d) => ({ ...d, hubs: [...d.hubs, hub] }))
    return hub.id
  },

  removeHub: (hubId) => {
    const dropButtons = (page: DashboardPage): DashboardPage => ({
      ...page,
      widgets: page.widgets.map((w) =>
        Array.isArray(w.config.buttons)
          ? {
              ...w,
              config: {
                ...w.config,
                buttons: w.config.buttons.filter(
                  (b) => !(b?.target?.type === 'hub' && b.target.value === hubId)
                )
              }
            }
          : w
      )
    })
    get().update((d) => ({
      ...d,
      home: dropButtons(d.home),
      hubs: d.hubs.filter((h) => h.id !== hubId).map(dropButtons)
    }))
  },

  remapPath: (oldPath, newPath) => {
    const { root, data } = get()
    if (!root || !data) return
    const rel = (p: string): string => normalizePath(p).slice(normalizePath(root).length + 1)
    const from = rel(oldPath)
    const to = rel(newPath)
    let changed = false
    const walk = (value: unknown, key = ''): unknown => {
      if (typeof value === 'string') {
        if (!['image', 'value', 'folder'].includes(key)) return value
        const lower = value.toLowerCase()
        if (lower !== from.toLowerCase() && !lower.startsWith(`${from.toLowerCase()}/`)) return value
        changed = true
        return to + value.slice(from.length)
      }
      if (Array.isArray(value)) return value.map((v) => walk(v))
      if (value && typeof value === 'object') {
        return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k)]))
      }
      return value
    }
    const next = walk(data) as DashboardData
    if (changed) get().update(() => next)
  }
}))

export function usePage(pageId: string): DashboardPage | null {
  return useDashboardStore((s) =>
    !s.data ? null : pageId === HOME_ID ? s.data.home : (s.data.hubs.find((h) => h.id === pageId) ?? null)
  )
}

export function absolutePath(root: string, relative: string): string {
  const sep = root.includes('\\') ? '\\' : '/'
  return `${root.replace(/[\\/]+$/, '')}${sep}${relative.replace(/\//g, sep)}`
}

export function imageUrl(root: string | null, image: string | null | undefined): string | null {
  if (!image) return null
  if (/^https:/i.test(image)) return image
  return root ? toFileUrl(absolutePath(root, image)) : null
}
