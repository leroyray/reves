import { useEffect, useState } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import { useCurrentTrack } from '@/modules/music/controls'
import { SidebarPlayer } from '@/modules/music/SidebarPlayer'
import { useSound } from '@/modules/music/sound'
import { Spectrum } from '@/modules/music/Spectrum'
import { useAppStore } from '@/store/useAppStore'
import { RadioTransport, RadioVolume } from './controls'
import { countryName } from './countries'
import { Globe } from './Globe'
import { radioSound, useRadio } from './radioStore'
import { FavoriteButton } from './StationList'

const COMPACT_KEY = 'reves-radio-compact'

/** Under the file explorer: the music player or the radio, whichever was used last */
export function SoundPlayer(): JSX.Element | null {
  const last = useSound((s) => s.last)
  const track = useCurrentTrack()
  const station = useRadio((s) => s.station)
  useEffect(() => {
    void useRadio.getState().load()
  }, [])
  // The other one steps in when that one is closed, but only a radio that was really used
  if (station && (last === 'radio' || !track)) return <SidebarRadio />
  return <SidebarPlayer />
}

function SidebarRadio(): JSX.Element | null {
  const station = useRadio((s) => s.station)
  const status = useRadio((s) => s.status)
  const globe = useRadio((s) => s.layout === 'globe')
  const openModule = useAppStore((s) => s.openModule)
  const [compact, setCompact] = useState(() => localStorage.getItem(COMPACT_KEY) === '1')
  if (!station) return null
  const toggleCompact = (): void => {
    localStorage.setItem(COMPACT_KEY, compact ? '0' : '1')
    setCompact(!compact)
  }
  const compactLabel = compact ? 'Show globe' : 'Hide globe'
  // Only the Globe layout has a picture here
  const pictured = globe && !compact
  const detail = { off: 'Off', connecting: 'Connecting...', playing: '', error: 'Not answering' }[status] || countryName(station.country) || 'On air'
  return (
    <section aria-label="Radio player" className="mu-side" data-compact={!pictured}>
      <div className="mu-side-tools">
        {globe && (
          <button type="button" className="mu-icon" aria-label={compactLabel} title={compactLabel} onClick={toggleCompact}>
            {compact ? <ChevronUp /> : <ChevronDown />}
          </button>
        )}
        <button type="button" className="mu-icon" aria-label="Close radio" title="Close radio" onClick={() => useRadio.getState().close()}>
          <X />
        </button>
      </div>
      {pictured && (
        <button type="button" className="mu-side-cover" aria-label="Open radio" title="Drag to turn the globe, click to open the radio" onClick={() => openModule('radio')}>
          <Globe small />
        </button>
      )}
      <div className="mu-side-row">
        <div className="mu-names">
          <button type="button" title="Open radio" onClick={() => openModule('radio')}>
            {station.name}
          </button>
          <span role="status">{detail}</span>
        </div>
        <FavoriteButton station={station} />
      </div>
      <Spectrum source={radioSound} />
      <RadioTransport />
      <div className="ra-side-volume">
        <RadioVolume />
      </div>
    </section>
  )
}
