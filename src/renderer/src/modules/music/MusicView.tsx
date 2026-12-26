import { LINK_TARGET } from '@shared/utils'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FileText, ListMusic, Plus, Search, Volume2 } from 'lucide-react'
import type { BacklinkEntry } from '@shared/types'
import { ImageLightbox } from '@/components/ImageLightbox'
import { splitFrontmatter } from '@/modules/editor/embedUtils'
import { hydrateMarkdown } from '@/modules/editor/hydrateMarkdown'
import { renderMarkdown } from '@/modules/editor/renderMarkdown'
import { useDashboardStore } from '@/modules/home/dashboardStore'
import { getDefaultNoteDir, useAppStore } from '@/store/useAppStore'
import { Cover, SeekBar, Transport, useCurrentTrack, Volume } from './controls'
import { songKey, useLibrary } from './library'
import { entriesOf, playEntry, usePlayer, type Track } from './playerStore'
import { MusicBanner } from './MusicBanner'
import { Spectrum } from './Spectrum'
import { formatDuration } from './time'

/** The Now playing page: the song, its list, and what your note says about it */
export function MusicView(): JSX.Element {
  const track = useCurrentTrack()
  const status = useLibrary((s) => s.status)
  const height = useDashboardStore((s) => s.data?.music.height)
  useEffect(() => {
    void useLibrary.getState().ensure()
  }, [])

  return (
    <div className="mu-page" style={{ '--banner': `${height}px` } as React.CSSProperties}>
      <MusicBanner />
      <div className="mu-grid">
        <NowPlaying track={track} />
        <SongList />
        {track?.notePath ? <AboutSong key={track.notePath} track={track} notePath={track.notePath} /> : <div />}
      </div>
      {status === 'error' && (
        <p role="alert" className="mu-error">
          Your songs could not be loaded. Restart Rêves and try again.
        </p>
      )}
    </div>
  )
}

function NowPlaying({ track }: { track: Track | undefined }): JSX.Element {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const label = usePlayer((s) => s.sourceLabel)
  if (!track) {
    return (
      <section className="mu-now">
        <Cover src={null} />
        <h1>Nothing playing</h1>
        <p>Choose a song from the list.</p>
      </section>
    )
  }
  const { notePath } = track
  return (
    <section className="mu-now" aria-label="Now playing">
      <Cover src={track.cover} />
      <h1>{track.title}</h1>
      <p>{[track.artist, label !== track.title && label].filter(Boolean).join(' · ')}</p>
      {(track.genre || track.language) && (
        <p className="mu-facts">
          {[...track.genre.split(','), ...track.language.split(',')].map((fact) => fact.trim() && <span key={fact}>{fact.trim()}</span>)}
        </p>
      )}
      <SeekBar />
      <Spectrum large />
      <Transport full />
      <div className="mu-now-foot">
        <Volume />
        {notePath && (
          <button type="button" className="mu-link" onClick={() => openFileTab(notePath)}>
            <FileText /> Open note
          </button>
        )}
      </div>
    </section>
  )
}

interface Row {
  key: string
  title: string
  artist: string
  detail: string
  cover: string | null
  current: boolean
  play: () => void
}

function SongList(): JSX.Element {
  const { songs, sources, status } = useLibrary()
  const queue = usePlayer((s) => s.queue)
  const index = usePlayer((s) => s.index)
  const [picked, setPicked] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const track = queue[index]

  // Starts on the queue when there is one, and otherwise on the longest song list
  const tab = picked && (picked === 'queue' || sources.some((s) => s.id === picked)) ? picked : queue.length > 1 ? 'queue' : (sources[0]?.id ?? 'queue')
  const source = sources.find((s) => s.id === tab)
  const entries = useMemo(() => (source ? entriesOf(source.notes, songs) : []), [source, songs])

  const rows: Row[] = source
    ? entries.map((entry) => ({
        key: entry.song.path,
        title: entry.song.stem,
        artist: entry.song.artist,
        detail: entry.song.audio.length === 0 ? `${entry.tracks.length} ${entry.tracks.length === 1 ? 'song' : 'songs'}` : entry.song.genre,
        cover: entry.song.cover,
        current: track?.notePath === entry.song.path,
        play: () => playEntry(entries, entry, source.label)
      }))
    : queue.map((t, i) => ({
        key: `${i}-${t.audio}`,
        title: t.title,
        artist: t.artist,
        detail: t.genre,
        cover: t.cover,
        current: i === index,
        play: () => usePlayer.getState().jumpTo(i)
      }))
  const words = query.trim().toLowerCase().split(/\s+/)
  const shown = rows.filter((r) => words.every((w) => `${r.title} ${r.artist} ${r.detail}`.toLowerCase().includes(w)))

  const listRef = useRef<HTMLOListElement>(null)
  useEffect(() => {
    listRef.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: 'nearest' })
  }, [tab, index])

  return (
    <section className="mu-list" aria-label="Songs">
      <div className="mu-tabs">
        {queue.length > 0 && (
          <button type="button" aria-pressed={tab === 'queue'} onClick={() => setPicked('queue')}>
            <ListMusic /> Queue
          </button>
        )}
        {sources.map((s) => (
          <button key={s.id} type="button" aria-pressed={tab === s.id} onClick={() => setPicked(s.id)}>
            {s.label}
          </button>
        ))}
      </div>
      {rows.length > 8 && (
        <label className="mu-search">
          <Search aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a song" placeholder="Find a song, artist or genre..." />
        </label>
      )}
      {rows.length === 0 ? (
        <p className="mu-empty">
          {status === 'ready'
            ? 'No songs yet. Embed an audio file in a note, like ![[song.mp3]], and list those notes in a .base file. The base then appears here.'
            : status === 'error'
              ? ''
              : 'Loading your songs...'}
        </p>
      ) : shown.length === 0 ? (
        <p className="mu-empty">No songs match "{query.trim()}".</p>
      ) : (
        <ol ref={listRef}>
          {shown.map((row) => (
            <li key={row.key} data-current={row.current}>
              <button type="button" aria-current={row.current || undefined} onClick={row.play}>
                <Cover src={row.cover} />
                <span className="mu-names">
                  <b>{row.title}</b>
                  {row.artist && <span>{row.artist}</span>}
                </span>
                {row.current ? <Volume2 aria-hidden="true" /> : <small>{row.detail}</small>}
              </button>
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

type Panel = 'tracklist' | 'note' | 'links'

function AboutSong({ track, notePath }: { track: Track; notePath: string }): JSX.Element {
  const hasList = track.tracklist.length > 0
  const [panel, setPanel] = useState<Panel>(hasList ? 'tracklist' : 'note')
  const tabs: [Panel, string][] = [
    ...(hasList ? ([['tracklist', 'Tracklist']] as [Panel, string][]) : []),
    ['note', 'Your note'],
    ['links', 'Linked notes']
  ]
  return (
    <section className="mu-about" aria-label="About this song">
      <div className="mu-tabs">
        {tabs.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={panel === id} onClick={() => setPanel(id)}>
            {label}
          </button>
        ))}
      </div>
      {panel === 'tracklist' ? <Tracklist track={track} /> : panel === 'note' ? <NoteText notePath={notePath} /> : <LinkedNotes track={track} notePath={notePath} />}
    </section>
  )
}

function Tracklist({ track }: { track: Track }): JSX.Element {
  const time = usePlayer((s) => Math.floor(s.time))
  const songs = useLibrary((s) => s.songs)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const rows = track.tracklist
  const current = rows.filter((r) => r.start !== undefined && r.start <= time).length - 1
  return (
    <ol className="mu-tracklist">
      {rows.map((row, i) => {
        const names = (
          <span className="mu-names">
            <b>{row.title}</b>
            {row.artist && <span>{row.artist}</span>}
          </span>
        )
        const { start, notePath } = row
        return (
          <li key={i} data-current={i === current}>
            {start !== undefined ? (
              <button type="button" title="Jump to this part" onClick={() => usePlayer.getState().seek(start)}>
                {names}
                <small>{formatDuration(start)}</small>
              </button>
            ) : notePath && songs.has(songKey(notePath)) ? (
              <button type="button" title="Open this song's note" onClick={() => openFileTab(notePath)}>
                {names}
                <FileText aria-hidden="true" />
              </button>
            ) : (
              <div>{names}</div>
            )}
          </li>
        )
      })}
    </ol>
  )
}

const MEDIA_EMBED_RE = new RegExp(
  String.raw`!\[\[${LINK_TARGET}(?<=\.(?:mp3|wav|flac|ogg|m4a|aac|opus|png|jpe?g|gif|webp|svg|bmp|avif))(?:[|#][^\]\n]*)?\]\]`,
  'gi'
)

/** The note without what the page already shows: its title, cover and player */
function withoutMedia(body: string): string {
  return body
    .replace(/^#\s.*$/m, '')
    .replace(/^\s*(Date|Last Update):.*$/gim, '')
    .replace(MEDIA_EMBED_RE, '')
    .replace(/^\s*(?:_{3,}|-{3,}|\*{3,})\s*$/m, '')
    .trim()
}

function NoteText({ notePath }: { notePath: string }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  const songs = useLibrary((s) => s.songs)
  const [text, setText] = useState<string | null>(null)
  const [image, setImage] = useState<{ src: string; alt: string } | null>(null)

  useEffect(() => {
    let cancelled = false
    window.reves.fs.readFileText(notePath).then((res) => {
      if (!cancelled) setText(withoutMedia(splitFrontmatter(res.data ?? '').body))
    })
    return () => {
      cancelled = true
    }
  }, [notePath, songs])

  useEffect(() => {
    if (!text) return
    const content = document.createElement('div')
    content.innerHTML = renderMarkdown(text)
    host.current?.replaceChildren(content)
    hydrateMarkdown(content, { notePath, onOpenImage: (src, alt) => setImage({ src, alt }) })
  }, [text, notePath])

  if (text === '') return <p className="mu-empty">This note has no text besides the song.</p>
  return (
    <>
      <div ref={host} className="mu-note reves-markdown-reading selectable" tabIndex={0} />
      {image && <ImageLightbox image={image} onClose={() => setImage(null)} />}
    </>
  )
}

function LinkedNotes({ track, notePath }: { track: Track; notePath: string }): JSX.Element {
  const revision = useAppStore((s) => s.indexRevision)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const createNoteAt = useAppStore((s) => s.createNoteAt)
  const [links, setLinks] = useState<BacklinkEntry[] | null>(null)
  useEffect(() => {
    let cancelled = false
    window.reves.index.getBacklinks(notePath).then((res) => {
      if (cancelled) return
      const seen = new Set<string>()
      setLinks((res.data ?? []).filter((l) => !seen.has(l.sourcePath) && seen.add(l.sourcePath)))
    })
    return () => {
      cancelled = true
    }
  }, [notePath, revision])
  const stem = notePath.replace(/^.*[\\/]/, '').replace(/\.md$/i, '')
  return (
    <div className="mu-links">
      {links?.length === 0 && <p className="mu-empty">No other notes link to this one yet.</p>}
      {links?.map((l) => (
        <button key={l.sourcePath} type="button" className="mu-linked" onClick={() => openFileTab(l.sourcePath)}>
          <FileText />
          <span>{l.sourceName.replace(/\.md$/i, '')}</span>
        </button>
      ))}
      <button
        type="button"
        className="mu-link"
        onClick={() => void createNoteAt(getDefaultNoteDir(), `About ${track.title}`, `[[${stem}]]\n\n`, true)}
      >
        <Plus /> New linked note
      </button>
    </div>
  )
}
