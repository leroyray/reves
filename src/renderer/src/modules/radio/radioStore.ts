import { create } from 'zustand'
import { EMPTY_RADIO, radioStreamUrl, type RadioData, type Station } from '@shared/radio'
import { createTap, showInSidebar, takeOver, type SoundOwner, type SoundSource } from '@/modules/music/sound'
import { useAppStore } from '@/store/useAppStore'

export type RadioStatus = 'off' | 'connecting' | 'playing' | 'error'

interface Radio extends Omit<RadioData, 'last'> {
  station: Station | null
  /** The list the station was picked from, for Previous and Next */
  list: Station[]
  status: RadioStatus
  /** When this station was first heard */
  since: number | null
  load: () => Promise<void>
  tune: (station: Station, list: Station[]) => void
  toggle: () => void
  step: (by: number) => void
  close: () => void
  setVolume: (volume: number) => void
  toggleMuted: () => void
  toggleFavorite: (station: Station) => void
  saveStation: (station: Station) => void
  removeStation: (id: string) => void
  setLayout: (layout: RadioData['layout']) => void
  setGlobeStyle: (style: RadioData['globeStyle']) => void
  setPlace: (place: RadioData['place']) => void
}

const audio = new Audio()
audio.crossOrigin = 'anonymous' // Lets the waveform read the sound
const tap = createTap(audio)

let attempt = 0
let retries = 0
let retryTimer: ReturnType<typeof setTimeout> | undefined
let loading: Promise<void> | null = null
let loaded = false

export const useRadio = create<Radio>((set, get) => {
  const connect = (): void => {
    const { station } = get()
    if (!station) return
    clearTimeout(retryTimer)
    set({ status: 'connecting' })
    audio.src = radioStreamUrl(station.url, ++attempt)
    void audio.play().catch(() => {}) // Failures arrive as an 'error' event
    void tap.connect()
    takeOver(owner)
    navigator.mediaSession.metadata = new MediaMetadata({ title: station.name, artist: 'Radio' })
  }
  /** Live sound cannot wait, so stopping hangs up and starting again joins the broadcast where it is now. */
  const disconnect = (status: RadioStatus): void => {
    clearTimeout(retryTimer)
    set({ status, since: null })
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
  }
  const lost = (): void => {
    const { status, since, station } = get()
    if (status !== 'connecting' && status !== 'playing') return
    // A station that was playing gets a few chances to come back
    if (since !== null && retries < 3) {
      retries++
      set({ status: 'connecting' })
      retryTimer = setTimeout(connect, 1000 * retries)
      return
    }
    disconnect('error')
    useAppStore.getState().notify(`"${station?.name}" is not answering. Try again later, or pick another station.`, 'error')
  }
  const owner: SoundOwner = {
    id: 'radio',
    play: () => get().status !== 'playing' && connect(),
    pause: () => disconnect('off'),
    next: () => get().step(1),
    previous: () => get().step(-1)
  }

  audio.addEventListener('playing', () => {
    if (!audio.getAttribute('src')) return
    set({ status: 'playing', since: get().since ?? Date.now() })
  })
  // Steady again: a later interruption starts with fresh chances
  audio.addEventListener('timeupdate', () => {
    if (retries > 0 && audio.currentTime > 10) retries = 0
  })
  audio.addEventListener('waiting', () => {
    if (get().status === 'playing') set({ status: 'connecting' })
  })
  audio.addEventListener('error', () => audio.getAttribute('src') && lost())
  audio.addEventListener('ended', lost)

  const { last: _last, ...saved } = EMPTY_RADIO
  return {
    ...saved,
    station: null,
    list: [],
    status: 'off',
    since: null,
    load: () =>
      (loading ??= window.reves.radio.load().then((res) => {
        if (!res.ok || !res.data) {
          useAppStore.getState().notify('Your radio stations could not be loaded. Changes will not be saved.', 'error')
          return
        }
        const { last, ...data } = res.data.data
        audio.volume = data.volume
        audio.muted = data.muted
        // The last station comes back switched off
        set({ ...data, station: get().station ?? last, list: get().station ? get().list : data.favorites })
        loaded = true
        if (res.data.damaged) useAppStore.getState().notify('Your saved radio stations were damaged. The file was kept, and you start with an empty list.', 'error')
      })),
    tune: (station, list) => {
      retries = 0
      set({ station, list, since: null })
      connect()
    },
    toggle: () => {
      if (get().status === 'connecting' || get().status === 'playing') disconnect('off')
      else {
        retries = 0
        connect()
      }
    },
    step: (by) => {
      const { list, station, status } = get()
      if (list.length === 0) return
      const at = list.findIndex((s) => s.id === station?.id)
      const next = list[at < 0 ? (by > 0 ? 0 : list.length - 1) : (at + by + list.length) % list.length]
      if (status === 'off') {
        set({ station: next })
        showInSidebar('radio')
      } else get().tune(next, list)
    },
    close: () => {
      disconnect('off')
      set({ station: null })
      navigator.mediaSession.metadata = null
    },
    setVolume: (volume) => {
      audio.volume = volume
      audio.muted = false
      set({ volume, muted: false })
    },
    toggleMuted: () => {
      audio.muted = !audio.muted
      set({ muted: audio.muted })
    },
    toggleFavorite: (station) => {
      const { favorites } = get()
      const without = favorites.filter((s) => s.id !== station.id)
      set({ favorites: without.length < favorites.length ? without : [...favorites, station] })
    },
    saveStation: (station) => {
      const put = (list: Station[]): Station[] => list.map((s) => (s.id === station.id ? station : s))
      const { added, favorites, list, station: current } = get()
      const known = added.some((s) => s.id === station.id)
      set({ added: known ? put(added) : [...added, station], favorites: put(favorites), list: put(list) })
      if (current?.id !== station.id) return
      set({ station })
      if (current.url !== station.url && get().status !== 'off') connect()
    },
    removeStation: (id) => {
      const without = (list: Station[]): Station[] => list.filter((s) => s.id !== id)
      set({ added: without(get().added), favorites: without(get().favorites), list: without(get().list) })
      if (get().station?.id === id) get().close()
    },
    setLayout: (layout) => set({ layout }),
    setGlobeStyle: (globeStyle) => set({ globeStyle }),
    setPlace: (place) => set({ place })
  }
})

export const radioSound: SoundSource = {
  usePlaying: () => useRadio((s) => s.status === 'playing'),
  state: () => {
    const { status, volume, muted } = useRadio.getState()
    return { playing: status === 'playing', volume, muted }
  },
  analyser: tap.analyser
}

/** Signal strength from 0 to 5: how many seconds of sound are waiting to be played */
export function signalLevel(): number {
  const { buffered, currentTime } = audio
  if (useRadio.getState().status !== 'playing' || buffered.length === 0) return 0
  const ahead = buffered.end(buffered.length - 1) - currentTime
  return 1 + [0.5, 1.5, 3, 5].filter((s) => ahead > s).length
}

/* ---- Saving ---- */

const SAVED = ['favorites', 'added', 'layout', 'globeStyle', 'volume', 'muted', 'station', 'place'] as const
let saveTimer: ReturnType<typeof setTimeout> | undefined

function save(): void {
  clearTimeout(saveTimer)
  saveTimer = undefined
  const { favorites, added, layout, globeStyle, volume, muted, station, place } = useRadio.getState()
  void window.reves.radio.save({ favorites, added, layout, globeStyle, volume, muted, last: station, place }).then((res) => {
    if (!res.ok) useAppStore.getState().notify(`Your radio stations could not be saved: ${res.error}`, 'error')
  })
}

useRadio.subscribe((state, previous) => {
  if (!loaded || SAVED.every((key) => state[key] === previous[key])) return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, 400)
})
window.addEventListener('pagehide', () => saveTimer && save())
