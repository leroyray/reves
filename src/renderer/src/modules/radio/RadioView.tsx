import { useEffect, useState } from 'react'
import { ExternalLink, Globe2, LayoutList, MapPin, Radio as RadioIcon } from 'lucide-react'
import type { Station } from '@shared/radio'
import { Cover } from '@/modules/music/controls'
import { Spectrum } from '@/modules/music/Spectrum'
import { RadioTransport, RadioVolume } from './controls'
import { countryName, spotOf } from './countries'
import { PlaceForm } from './forms'
import { Globe, useHere } from './Globe'
import { searchStations, type StationQuery } from './radioApi'
import { radioSound, signalLevel, useRadio, type RadioStatus } from './radioStore'
import { FavoriteButton, StationList, StationRow, type StationTab } from './StationList'

/** Internet radio: as a list like the Music page, or on a globe */
export function RadioView(): JSX.Element {
  const layout = useRadio((s) => s.layout)
  const globeStyle = useRadio((s) => s.globeStyle)
  const [tab, setTab] = useState<StationTab>('explore')
  const [query, setQuery] = useState<StationQuery>({ name: '', country: '', tag: '' })
  useEffect(() => {
    void useRadio.getState().load()
  }, [])

  const list = <StationList tab={tab} setTab={setTab} query={query} setQuery={setQuery} />
  return (
    <div className="mu-page ra-page">
      <header className="ra-head">
        <h1>Radio</h1>
        {layout === 'globe' && (
          <div className="mu-tabs" role="group" aria-label="Globe style">
            <button type="button" aria-pressed={globeStyle === 'lines'} onClick={() => useRadio.getState().setGlobeStyle('lines')}>
              Lines
            </button>
            <button type="button" aria-pressed={globeStyle === 'ascii'} onClick={() => useRadio.getState().setGlobeStyle('ascii')}>
              ASCII
            </button>
          </div>
        )}
        <div className="mu-tabs" role="group" aria-label="Layout">
          <button type="button" aria-pressed={layout === 'default'} onClick={() => useRadio.getState().setLayout('default')}>
            <LayoutList /> Default
          </button>
          <button type="button" aria-pressed={layout === 'globe'} onClick={() => useRadio.getState().setLayout('globe')}>
            <Globe2 /> Globe
          </button>
        </div>
      </header>
      {layout === 'globe' ? (
        <div className="mu-grid ra-grid-globe">
          <GlobePanel />
          {list}
        </div>
      ) : (
        <div className="mu-grid">
          <NowTuned />
          {list}
          <AboutStation />
        </div>
      )}
    </div>
  )
}

const STATUS_LINE: Record<RadioStatus, string> = {
  off: 'Receiver off',
  connecting: 'Connecting...',
  playing: 'On air',
  error: 'Not answering'
}

function NowTuned(): JSX.Element {
  const station = useRadio((s) => s.station)
  const status = useRadio((s) => s.status)
  if (!station) {
    return (
      <section className="mu-now">
        <Cover src={null} icon={RadioIcon} />
        <h1>No station yet</h1>
        <p>Choose one from the list.</p>
      </section>
    )
  }
  return (
    <section className="mu-now" aria-label="Now tuned">
      <Cover src={station.logo || null} icon={RadioIcon} className="ra-logo" />
      <h1>{station.name}</h1>
      <p role="status">{[STATUS_LINE[status], countryName(station.country)].filter(Boolean).join(' · ')}</p>
      {station.tags.length > 0 && (
        <p className="mu-facts">
          {station.tags.map((t) => (
            <span key={t}>{t}</span>
          ))}
        </p>
      )}
      <Spectrum large source={radioSound} />
      <RadioTransport />
      <div className="mu-now-foot">
        <RadioVolume />
        <FavoriteButton station={station} />
      </div>
    </section>
  )
}

function AboutStation(): JSX.Element {
  const station = useRadio((s) => s.station)
  const [tab, setTab] = useState<'about' | 'near'>('about')
  if (!station) return <div />
  const facts = [
    ['Country', countryName(station.country)],
    ['Region', station.region],
    ['Genre', station.tags.join(', ')],
    ['Sound', [station.codec, station.bitrate > 0 && `${station.bitrate} kbps`].filter(Boolean).join(', ')]
  ].filter(([, value]) => value)
  return (
    <section className="mu-about" aria-label="About this station">
      <div className="mu-tabs">
        <button type="button" aria-pressed={tab === 'about'} onClick={() => setTab('about')}>
          About
        </button>
        {station.country && (
          <button type="button" aria-pressed={tab === 'near'} onClick={() => setTab('near')}>
            More from {countryName(station.country)}
          </button>
        )}
      </div>
      {tab === 'near' && station.country ? (
        <MoreFrom country={station.country} />
      ) : (
        <>
          <dl className="ra-facts">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{value}</dd>
              </div>
            ))}
          </dl>
          {station.homepage && (
            <button type="button" className="mu-link" onClick={() => void window.reves.app.openUrl(station.homepage)}>
              <ExternalLink /> Open website
            </button>
          )}
        </>
      )}
    </section>
  )
}

function MoreFrom({ country }: { country: string }): JSX.Element {
  const [stations, setStations] = useState<Station[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    const stop = new AbortController()
    setStations(null)
    setError('')
    searchStations({ name: '', country, tag: '' }, { limit: 40, signal: stop.signal }).then(
      (r) => setStations(r.stations),
      (err: Error) => !stop.signal.aborted && setError(err.message)
    )
    return () => stop.abort()
  }, [country])
  if (!stations) return <p className="mu-empty">{error || 'Looking for stations...'}</p>
  return (
    <div className="mu-list ra-near">
      <ol>
        {stations.map((s) => (
          <StationRow key={s.id} station={s} list={stations} />
        ))}
      </ol>
    </div>
  )
}

const degrees = (value: number, plus: string, minus: string): string => `${Math.abs(value).toFixed(1)}${value < 0 ? minus : plus}`

function GlobePanel(): JSX.Element {
  const station = useRadio((s) => s.station)
  const status = useRadio((s) => s.status)
  const [choosing, setChoosing] = useState(false)
  const { failed } = useHere()

  const spot = station && spotOf(station)
  const facts = station && [
    spot && `${degrees(spot.lat, 'N', 'S')} ${degrees(spot.lon, 'E', 'W')}${spot.exact ? '' : ' (country)'}`,
    station.country,
    [station.codec, station.bitrate > 0 && `${station.bitrate}k`].filter(Boolean).join(' ')
  ]
  const line = { ...STATUS_LINE, off: 'Receiver off — press [play]', error: 'Not answering — press [play] to retry' }[status]
  return (
    <section className="ra-panel" aria-label="Globe">
      <div className="ra-screen">
        <Globe />
        <Signal />
        <OnAirTime />
        <button type="button" className="mu-link ra-place" onClick={() => setChoosing(true)}>
          <MapPin /> {failed ? 'Set your location' : 'Your location'}
        </button>
        <div className="ra-caption">
          <h2>{station?.name ?? 'No station yet'}</h2>
          <p role="status">{station ? line : 'Choose one from the list'}</p>
          {facts && <small>{facts.filter(Boolean).join(' · ')}</small>}
        </div>
      </div>
      <Spectrum large source={radioSound} />
      <div className="ra-controls">
        <RadioVolume />
        <RadioTransport />
        <span>{station && <FavoriteButton station={station} />}</span>
      </div>
      {choosing && <PlaceForm onClose={() => setChoosing(false)} />}
    </section>
  )
}

/** Runs once a second while a station plays */
function useSeconds(): void {
  const playing = useRadio((s) => s.status === 'playing')
  const [, tick] = useState(0)
  useEffect(() => {
    if (!playing) return undefined
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [playing])
}

function Signal(): JSX.Element {
  useSeconds()
  const level = signalLevel()
  return (
    <div className="ra-signal" role="img" aria-label={`Signal ${level} of 5`} title="Signal: how much sound is waiting to be played">
      Signal
      {[5, 4, 3, 2, 1].map((n) => (
        <i key={n} data-on={n <= level}>
          {n}
        </i>
      ))}
    </div>
  )
}

function OnAirTime(): JSX.Element {
  useSeconds()
  const since = useRadio((s) => s.since)
  const total = since ? Math.max(0, Math.floor((Date.now() - since) / 1000)) : 0
  const two = (n: number): string => String(Math.floor(n)).padStart(2, '0')
  return (
    <time className="ra-time" title="Time on this station">
      {two(total / 3600)}:{two((total / 60) % 60)}:{two(total % 60)}
    </time>
  )
}
