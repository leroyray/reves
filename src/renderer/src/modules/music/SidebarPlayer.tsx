import { useState } from 'react'
import { ChevronDown, ChevronUp, ListMusic, X } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { Cover, SeekBar, Transport, useCurrentTrack } from './controls'
import { usePlayer } from './playerStore'
import { Spectrum } from './Spectrum'

const COMPACT_KEY = 'reves-player-compact'

/** Sits under the file explorer while something is loaded */
export function SidebarPlayer(): JSX.Element | null {
  const track = useCurrentTrack()
  const openFileTab = useAppStore((s) => s.openFileTab)
  const openModule = useAppStore((s) => s.openModule)
  const [compact, setCompact] = useState(() => localStorage.getItem(COMPACT_KEY) === '1')
  if (!track) return null

  const toggleCompact = (): void => {
    localStorage.setItem(COMPACT_KEY, compact ? '0' : '1')
    setCompact(!compact)
  }
  const { notePath } = track
  return (
    <section aria-label="Music player" className="mu-side" data-compact={compact}>
      <div className="mu-side-tools">
        <button type="button" className="mu-icon" aria-label={compact ? 'Show cover' : 'Hide cover'} title={compact ? 'Show cover' : 'Hide cover'} onClick={toggleCompact}>
          {compact ? <ChevronUp /> : <ChevronDown />}
        </button>
        <button type="button" className="mu-icon" aria-label="Close player" title="Close player" onClick={() => usePlayer.getState().close()}>
          <X />
        </button>
      </div>
      {!compact && (
        <button type="button" className="mu-side-cover" aria-label="Open now playing" title="Open now playing" onClick={() => openModule('media')}>
          <Cover src={track.cover} />
        </button>
      )}
      <div className="mu-side-row">
        <div className="mu-names">
          {notePath ? (
            <button type="button" title={`Open the note "${track.title}"`} onClick={() => openFileTab(notePath)}>
              {track.title}
            </button>
          ) : (
            <b>{track.title}</b>
          )}
          {track.artist && <span>{track.artist}</span>}
        </div>
        <button type="button" className="mu-icon" aria-label="Open queue" title="Open queue" onClick={() => openModule('media')}>
          <ListMusic />
        </button>
      </div>
      <SeekBar />
      <Spectrum />
      <Transport />
    </section>
  )
}
