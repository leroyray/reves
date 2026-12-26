import { create } from 'zustand'
import type { SongNote, TracklistRow } from '@shared/music'
import { isSamePath } from '@shared/utils'
import { toFileUrl } from '@/modules/editor/fileUrl'
import { useAppStore } from '@/store/useAppStore'
import { songKey, useLibrary } from './library'

export interface Track {
  /** Absolute path of the audio file */
  audio: string
  notePath: string | null
  title: string
  artist: string
  genre: string
  language: string
  cover: string | null
  tracklist: TracklistRow[]
}

/** A playable note. Without audio of its own, it stands for the songs it lists. */
export interface Entry {
  song: SongNote
  tracks: Track[]
}

type Repeat = 'off' | 'all' | 'one'

interface Player {
  queue: Track[]
  /** The queue in its own order, kept while shuffled */
  ordered: Track[] | null
  index: number
  sourceLabel: string
  playing: boolean
  time: number
  duration: number
  volume: number
  muted: boolean
  repeat: Repeat
  play: (tracks: Track[], start: Track, sourceLabel: string) => void
  jumpTo: (index: number) => void
  toggle: () => void
  next: () => void
  previous: () => void
  seek: (seconds: number) => void
  setVolume: (volume: number) => void
  toggleMuted: () => void
  toggleShuffle: () => void
  cycleRepeat: () => void
  close: () => void
  openWorkspace: (path: string | null) => Promise<void>
}

/** Recordings at least this long continue where they were left */
const LONG = 600

const audio = new Audio()
audio.preload = 'metadata'
audio.crossOrigin = 'anonymous' // Lets the spectrum read the sound

let analyser: AnalyserNode | null = null
let context: AudioContext | null = null
export const getAnalyser = (): AnalyserNode | null => analyser

/**
 * Sends the sound through an analyser for the spectrum. Until the audio system is running, the
 * song keeps playing directly: sound sent to a sleeping one would not be heard.
 */
async function connectAnalyser(): Promise<void> {
  try {
    context ??= new AudioContext()
    if (context.state !== 'running') await context.resume()
    if (analyser) return
    analyser = context.createAnalyser()
    analyser.fftSize = 8192
    analyser.smoothingTimeConstant = 0 // The spectrum does its own smoothing
    context.createMediaElementSource(audio).connect(analyser).connect(context.destination)
  } catch {
    // No spectrum, but the music plays on
  }
}
let workspace: string | null = null
let resumeAt = 0
let failures = 0
let positions: Record<string, number> = {}

function tracksOfNote(song: SongNote): Track[] {
  const { artist, genre, language, cover, tracklist } = song
  return song.audio.map((path) => ({
    audio: path,
    notePath: song.path,
    // A note with several recordings names each one after its file
    title: song.audio.length > 1 ? fileTitle(path) : song.stem,
    artist,
    genre,
    language,
    cover,
    tracklist
  }))
}

export const fileTitle = (path: string): string => path.replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '')

export function entriesOf(notes: string[], songs: Map<string, SongNote>): Entry[] {
  return notes.flatMap((path) => {
    const song = songs.get(songKey(path))
    if (!song) return []
    const listed = song.songs.flatMap((s) => songs.get(songKey(s)) ?? [])
    return [{ song, tracks: song.audio.length > 0 ? tracksOfNote(song) : listed.flatMap(tracksOfNote) }]
  })
}

/** Plays one entry and then the rest of its list. An entry that is itself a list plays on its own. */
export function playEntry(entries: Entry[], entry: Entry, label: string): void {
  if (!entry.tracks[0]) return
  if (entry.song.audio.length === 0) usePlayer.getState().play(entry.tracks, entry.tracks[0], entry.song.stem)
  else {
    const tracks = entries.filter((e) => e.song.audio.length > 0).flatMap((e) => e.tracks)
    usePlayer.getState().play(tracks, entry.tracks[0], label)
  }
}

/** Plays audio from inside a note. Songs that belong to a base carry on with the rest of it. */
export async function playFromNote(audioPath: string, notePath: string | null): Promise<void> {
  await useLibrary.getState().ensure()
  const { songs, sources } = useLibrary.getState()
  for (const source of notePath ? sources : []) {
    if (!source.notes.some((n) => isSamePath(n, notePath!))) continue
    const tracks = entriesOf(source.notes, songs).filter((e) => e.song.audio.length > 0).flatMap((e) => e.tracks)
    const track = tracks.find((t) => isSamePath(t.audio, audioPath) && isSamePath(t.notePath ?? '', notePath!))
    if (track) return usePlayer.getState().play(tracks, track, source.label)
  }
  const song = notePath ? songs.get(songKey(notePath)) : undefined
  const track = (song ? tracksOfNote(song) : []).find((t) => isSamePath(t.audio, audioPath)) ?? {
    audio: audioPath,
    notePath,
    title: fileTitle(audioPath),
    artist: '',
    genre: '',
    language: '',
    cover: null,
    tracklist: []
  }
  usePlayer.getState().play([track], track, song?.stem ?? track.title)
}

function shuffled(tracks: Track[], first: Track): Track[] {
  const rest = tracks.filter((t) => t !== first)
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[rest[i], rest[j]] = [rest[j], rest[i]]
  }
  return [first, ...rest]
}

export const usePlayer = create<Player>((set, get) => {
  const load = (index: number, start: number, autoplay: boolean): void => {
    const track = get().queue[index]
    if (!track) return
    rememberPosition()
    resumeAt = start || positions[track.audio] || 0
    set({ index, time: resumeAt, duration: 0 })
    audio.src = toFileUrl(track.audio)
    if (autoplay) void audio.play().catch(() => {}) // Failures arrive as an 'error' event
    describeToSystem(track)
    save()
  }
  /** Moves by one. At the end of the list, only "repeat all" goes round. */
  const step = (by: number, autoplay: boolean): void => {
    const { index, queue, repeat } = get()
    const target = index + by
    if (target >= 0 && target < queue.length) load(target, 0, autoplay)
    else if (repeat === 'all' && queue.length > 0) load((target + queue.length) % queue.length, 0, autoplay)
    else if (by > 0) {
      audio.pause()
      audio.currentTime = 0
    }
  }

  audio.addEventListener('loadedmetadata', () => {
    const duration = Number.isFinite(audio.duration) ? audio.duration : 0
    if (resumeAt > 0 && resumeAt < duration - 10) audio.currentTime = resumeAt
    else if (resumeAt > 0) set({ time: 0 })
    resumeAt = 0
    set({ duration })
  })
  audio.addEventListener('durationchange', () => {
    if (Number.isFinite(audio.duration)) set({ duration: audio.duration })
  })
  audio.addEventListener('timeupdate', () => {
    if (resumeAt === 0) set({ time: audio.currentTime })
  })
  audio.addEventListener('playing', () => {
    failures = 0
  })
  audio.addEventListener('play', () => {
    set({ playing: true })
    void connectAnalyser()
    // Only one thing plays at a time
    document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((m) => m.pause())
  })
  audio.addEventListener('pause', () => {
    set({ playing: false })
    save()
  })
  audio.addEventListener('ended', () => {
    const { repeat, queue, index } = get()
    delete positions[queue[index]?.audio]
    if (repeat === 'one') {
      audio.currentTime = 0
      void audio.play()
    } else step(1, true)
  })
  audio.addEventListener('error', () => {
    const { queue, index, playing } = get()
    if (!audio.getAttribute('src') || !queue[index]) return
    set({ playing: false })
    if (!playing) return
    useAppStore.getState().notify(`Could not play "${queue[index].title}".`, 'error')
    if (++failures < Math.min(3, queue.length)) step(1, true)
  })
  document.addEventListener(
    'play',
    () => audio.pause(), // A video or other sound was started in the page
    true
  )

  const media = navigator.mediaSession
  media.setActionHandler('play', () => void audio.play().catch(() => {}))
  media.setActionHandler('pause', () => audio.pause())
  media.setActionHandler('nexttrack', () => get().next())
  media.setActionHandler('previoustrack', () => get().previous())
  media.setActionHandler('seekto', (d) => d.seekTime !== undefined && get().seek(d.seekTime))

  return {
    queue: [],
    ordered: null,
    index: -1,
    sourceLabel: '',
    playing: false,
    time: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    repeat: 'off',
    play: (tracks, start, sourceLabel) => {
      const shuffle = get().ordered !== null
      const queue = shuffle ? shuffled(tracks, start) : tracks
      failures = 0
      rememberPosition()
      set({ queue, ordered: shuffle ? tracks : null, sourceLabel, index: -1 })
      load(queue.indexOf(start), 0, true)
    },
    jumpTo: (index) => load(index, 0, true),
    toggle: () => {
      if (!get().queue[get().index]) return
      if (audio.paused) void audio.play().catch(() => {})
      else audio.pause()
    },
    next: () => step(1, get().playing),
    previous: () => {
      if (audio.currentTime > 3 || (get().index === 0 && get().repeat !== 'all')) get().seek(0)
      else step(-1, get().playing)
    },
    seek: (seconds) => {
      const time = Math.max(0, Math.min(seconds, get().duration || seconds))
      if (audio.readyState > 0) audio.currentTime = time
      else resumeAt = time
      set({ time })
    },
    setVolume: (volume) => {
      audio.volume = volume
      audio.muted = false
      set({ volume, muted: false })
      saveSoon()
    },
    toggleMuted: () => {
      audio.muted = !audio.muted
      set({ muted: audio.muted })
      saveSoon()
    },
    toggleShuffle: () => {
      const { queue, ordered, index } = get()
      const current = queue[index]
      if (ordered) set({ queue: ordered, ordered: null, index: ordered.indexOf(current) })
      else if (current) set({ queue: shuffled(queue, current), ordered: queue, index: 0 })
      save()
    },
    cycleRepeat: () => {
      set({ repeat: { off: 'all', all: 'one', one: 'off' }[get().repeat] as Repeat })
      save()
    },
    close: () => {
      rememberPosition()
      audio.pause()
      audio.removeAttribute('src')
      audio.load()
      set({ queue: [], ordered: null, index: -1, time: 0, duration: 0, playing: false, sourceLabel: '' })
      media.metadata = null
      save()
    },
    openWorkspace: async (path) => {
      if (path === workspace) return
      if (workspace) save()
      workspace = null // Nothing is saved while the player is being emptied
      get().close()
      positions = {}
      workspace = path
      if (path) restore(path)
    }
  }
})

function describeToSystem(track: Track): void {
  navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist })
}

/* ---- Remembered between sessions, for each workspace ---- */

const storageKey = (path: string): string => `reves-player:${path.toLowerCase()}`
let saveTimer: ReturnType<typeof setTimeout> | undefined

function rememberPosition(): void {
  const { queue, index, time, duration } = usePlayer.getState()
  const track = queue[index]
  if (!track || duration < LONG) return
  if (time > 20 && time < duration - 20) positions[track.audio] = time
  else delete positions[track.audio]
}

function save(): void {
  if (!workspace) return
  rememberPosition()
  const { queue, ordered, index, time, sourceLabel, volume, muted, repeat } = usePlayer.getState()
  const data = { queue: ordered ?? queue, current: queue[index]?.audio, shuffle: ordered !== null, time, sourceLabel, volume, muted, repeat, positions }
  try {
    localStorage.setItem(storageKey(workspace), JSON.stringify(data))
  } catch {
    // Only means the player starts empty next time
  }
}

function saveSoon(): void {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(save, 400)
}

/** Brings back the last song, paused. Nothing plays by itself. */
function restore(path: string): void {
  try {
    const data = JSON.parse(localStorage.getItem(storageKey(path)) ?? 'null')
    if (!data || !Array.isArray(data.queue)) return
    const queue = data.queue as Track[]
    positions = data.positions ?? {}
    audio.volume = Math.max(0, Math.min(1, Number(data.volume ?? 0.8)))
    audio.muted = Boolean(data.muted)
    usePlayer.setState({ volume: audio.volume, muted: audio.muted, repeat: data.repeat ?? 'off' })
    const current = queue.find((t) => t.audio === data.current)
    if (!current) return
    const list = data.shuffle ? shuffled(queue, current) : queue
    const time = Number(data.time) || 0
    usePlayer.setState({
      queue: list,
      ordered: data.shuffle ? queue : null,
      index: list.indexOf(current),
      sourceLabel: String(data.sourceLabel ?? ''),
      time
    })
    resumeAt = time
    audio.src = toFileUrl(current.audio)
    describeToSystem(current)
  } catch {
    // Unreadable: start empty
  }
}

setInterval(() => {
  if (usePlayer.getState().playing) save()
}, 10_000)
window.addEventListener('pagehide', save)

// Edited notes: new titles, artists and covers reach the songs already in the queue
useLibrary.subscribe((state, previous) => {
  if (state.status !== 'ready' || state.songs === previous.songs) return
  const { queue, ordered } = usePlayer.getState()
  if (queue.length === 0) return
  const fresh = new Map<string, Track>()
  for (const song of state.songs.values()) {
    for (const t of tracksOfNote(song)) {
      const key = songKey(t.audio)
      // The same recording can be in two notes; prefer the one it was played from
      if (!fresh.has(key) || queue.some((q) => q.audio === t.audio && q.notePath === t.notePath)) fresh.set(key, t)
    }
  }
  const renewed = new Map(queue.map((t) => [t, fresh.get(songKey(t.audio)) ?? t]))
  usePlayer.setState({
    queue: queue.map((t) => renewed.get(t)!),
    ordered: ordered && ordered.map((t) => renewed.get(t) ?? t)
  })
})
