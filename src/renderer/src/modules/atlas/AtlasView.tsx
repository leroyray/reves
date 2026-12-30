import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Activity, CloudSun, Crosshair, Globe2, KeyRound, Layers, LocateFixed, Map as MapIcon, Minus, Plane, Plus, Radio, RotateCcw, Satellite, Search, Ship as ShipIcon, X } from 'lucide-react'
import { deviceLocation } from '@/modules/home/weatherApi'
import { useAppStore } from '@/store/useAppStore'
import { useCyber } from '@/theme/cyber'
import { AtlasGlobe, FEED_COLOURS, type GlobeControls } from './AtlasGlobe'
import { FEEDS, loadWeather, openCity, openCountry, refreshKeys, runFeed, SPACE_STATION, useAtlas, type AtlasLook, type AtlasMode, type FeedId, type Followed } from './atlasStore'
import { CityPage, CityPanel } from './CityPanel'
import { placeName, useCountryNotes } from './countryNotes'
import { CountryPage } from './CountryPage'
import { CountryPanel } from './CountryPanel'
import { CITIES, claimsOn, COUNTRIES, countryOf, countryOfCity, flagOf } from './geo'
import { nextPass, satelliteAt, speedOf } from './tracking'
import { legend } from './weather'
import '@/modules/home/home.css'
import './atlas.css'

const MODES: Array<{ id: AtlasMode; label: string; icon: typeof Globe2 }> = [
  { id: 'map', label: 'Map', icon: Globe2 },
  { id: 'weather', label: 'Weather', icon: CloudSun },
  { id: 'live', label: 'Live', icon: Radio }
]
const LOOKS: Array<{ id: AtlasLook; label: string }> = [
  { id: 'satellite', label: 'Satellite' },
  { id: 'lines', label: 'Lines' },
  { id: 'ascii', label: 'ASCII' }
]
const FEED_ICONS: Record<FeedId, typeof Plane> = { flights: Plane, ships: ShipIcon, satellites: Satellite, events: Activity }

// The map library is large, so it is loaded when the 2D map is first shown
const AtlasMap = lazy(() => import('./AtlasMap').then((m) => ({ default: m.AtlasMap })))

const clock = (time: number, h24: boolean): string => new Date(time).toLocaleTimeString('en', { hour: '2-digit', minute: '2-digit', hour12: !h24 })
function ago(time: number): string {
  const minutes = Math.max(0, Math.round((Date.now() - time) / 60_000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes} min ago`
  return minutes < 48 * 60 ? `${Math.round(minutes / 60)} h ago` : `${Math.round(minutes / 1440)} days ago`
}

export function AtlasView(): JSX.Element {
  const { view, imagery, city, cityPage, mode, look, country, page, unit, weather, area } = useAtlas()
  const flat = view === '2d'
  const hasEsri = useAtlas((s) => s.keys.esri)
  const [askingEsri, setAskingEsri] = useState(false)
  const layers = useAtlas((s) => s.layers)
  const cyber = useCyber()
  const { byCountry, byCity, noted } = useCountryNotes()
  const controls = useRef<GlobeControls | null>(null)

  useEffect(() => {
    void refreshKeys().catch(() => {})
  }, [])
  const isLive = mode === 'live' && !page && !flat
  // Each feed runs only while it is shown
  useEffect(() => (isLive && layers.flights ? runFeed('flights') : undefined), [isLive, layers.flights])
  useEffect(() => (isLive && layers.satellites ? runFeed('satellites') : undefined), [isLive, layers.satellites])
  useEffect(() => (isLive && layers.events ? runFeed('events') : undefined), [isLive, layers.events])
  const hasShipKey = useAtlas((s) => s.keys.ships)
  useEffect(() => (isLive && layers.ships && hasShipKey ? runFeed('ships') : undefined), [isLive, layers.ships, hasShipKey])
  useEffect(() => {
    if (mode !== 'weather' || flat) return
    void loadWeather()
    const timer = setInterval(() => void loadWeather(), 20 * 60_000)
    return () => clearInterval(timer)
  }, [mode, flat])
  useEffect(() => {
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || (e.target as Element).closest?.('input, .cm-editor')) return
      const s = useAtlas.getState()
      if (s.page) useAtlas.setState({ page: null })
      else if (s.cityPage) useAtlas.setState({ cityPage: false })
      else if (s.city) openCity(null)
      else if (s.country) openCountry(null)
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  if (page) return <div className="at-root"><CountryPage country={page} /></div>
  if (city && cityPage) return <div className="at-root"><CityPage city={city} /></div>
  return (
    <div className="at-root" data-view={view} data-look={flat ? undefined : look} data-mode={flat ? 'map' : mode} data-country={country || (flat && city) ? '' : undefined}>
      {flat ? <Suspense fallback={null}><AtlasMap controls={controls} /></Suspense> : <AtlasGlobe noted={noted} controls={controls} />}
      <div className="at-top">
        <div className="at-tabs at-float" role="group" aria-label="Globe or flat map">
          <button type="button" aria-pressed={!flat} onClick={() => useAtlas.setState({ view: 'globe', city: null })}><Globe2 /> Globe</button>
          <button type="button" aria-pressed={flat} onClick={() => useAtlas.setState({ view: '2d', area: null })}><MapIcon /> 2D</button>
        </div>
        {!flat && (
          <div className="at-tabs at-float" role="group" aria-label="What to show">
            {MODES.map(({ id, label, icon: Icon }) => (
              <button key={id} type="button" aria-pressed={mode === id} onClick={() => useAtlas.setState({ mode: id })}><Icon /> {label}</button>
            ))}
          </div>
        )}
        <PlaceSearch show={(place, zoom) => controls.current?.show(place, zoom)} />
        <label className="at-float at-look">
          <Layers />
          {flat ? (
            <select aria-label="Map style" value={imagery} onChange={(e) => useAtlas.setState({ imagery: e.target.value as 'map' | 'satellite' })}>
              <option value="map">Streets</option>
              <option value="satellite">Satellite</option>
            </select>
          ) : (
            <select aria-label="Globe style" value={look} onChange={(e) => useAtlas.setState({ look: e.target.value as AtlasLook })}>
              {LOOKS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}
            </select>
          )}
        </label>
        {flat && imagery === 'satellite' && !hasEsri && (
          <div className="at-esri">
            <button type="button" className="at-float" aria-expanded={askingEsri} onClick={() => setAskingEsri(!askingEsri)}><KeyRound /> Sharper with an Esri key</button>
            {askingEsri && <EsriKey onClose={() => setAskingEsri(false)} />}
          </div>
        )}
      </div>

      {!flat && area && <p className="at-float at-area" role="status"><b>{area.name}</b> {claimsOn(area)}</p>}
      {!flat && mode === 'live' && <LiveHeader recentre={() => controls.current?.recentre()} />}
      {!flat && mode === 'live' && <FeedBar />}
      {!flat && mode === 'weather' && (
        <div className="at-float at-legend">
          <div>
            <span>{weather.error ? (weather.at ? `Could not update. From ${ago(weather.at)}.` : weather.error) : weather.at ? `Temperature, ${ago(weather.at)}` : 'Loading the weather…'}</span>
            <button type="button" onClick={() => useAtlas.setState({ unit: unit === 'C' ? 'F' : 'C' })} aria-label={`Change to ${unit === 'C' ? 'Fahrenheit' : 'Celsius'}`}>°{unit}</button>
          </div>
          <i style={{ background: legend(cyber && look !== 'satellite') }} />
          <div className="at-scale">{[-40, -20, 0, 20, 40].map((t) => <small key={t}>{unit === 'F' ? Math.round(t * 1.8 + 32) : t}°</small>)}</div>
          <small>Open-Meteo.com</small>
        </div>
      )}

      <div className="at-float at-zoom" role="group" aria-label="Zoom">
        <button type="button" aria-label="Zoom in" title="Zoom in" onClick={() => controls.current?.zoomBy(1.7)}><Plus /></button>
        <button type="button" aria-label="Zoom out" title="Zoom out" onClick={() => controls.current?.zoomBy(1 / 1.7)}><Minus /></button>
        <button type="button" aria-label={flat ? 'Whole world' : 'Whole globe'} title={flat ? 'Whole world' : 'Whole globe'} onClick={() => controls.current?.reset()}><RotateCcw /></button>
      </div>
      {country && <CountryPanel country={country} notes={byCountry.get(country.code) ?? []} />}
      {flat && city && <CityPanel key={`${city.name}${city.lat}`} city={city} notes={byCity.get(placeName(city).toLowerCase()) ?? []} />}
    </div>
  )
}

function PlaceSearch({ show }: { show: (place: { lat: number; lon: number }, zoom: number) => void }): JSX.Element {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const { view, mode, flights, ships, satellites, borders } = useAtlas()
  const words = query.trim().toLowerCase()
  const found = useMemo(() => {
    if (!words) return []
    const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
    const q = plain(words)
    const near = (name: string): number => (plain(name) === q ? 0 : plain(name).startsWith(q) ? 1 : plain(name).includes(q) ? 2 : 9)
    const list: Array<{ key: string; rank: number; name: string; detail: string; flag?: string; feed?: FeedId; go: () => void }> = []
    for (const c of COUNTRIES) {
      const rank = Math.min(near(c.name), near(c.official) + 1)
      if (rank < 9) list.push({ key: c.code, rank, name: c.name, detail: 'Country', flag: flagOf(c.code), go: () => openCountry(c) })
    }
    for (const c of CITIES) {
      const rank = near(c.name)
      const code = rank < 9 ? countryOfCity(c, borders) : ''
      if (rank < 9) list.push({ key: `${c.name}${c.lat}`, rank: rank + 0.5, name: c.name, detail: countryOf(code)?.name ?? '', flag: flagOf(code), go: () => {
        if (view === '2d') openCity({ name: c.name, lat: c.lat, lon: c.lon, country: code })
        else openCountry(null)
        show(c, 9)
      } })
    }
    if (mode === 'live' && view === 'globe') {
      for (const [feed, items] of [['flights', flights], ['ships', ships], ['satellites', satellites]] as const) {
        for (const i of items) {
          const rank = near(i.name)
          if (rank < 9) list.push({ key: feed + i.id, rank: rank + 0.3, name: i.name, detail: FEEDS.find((f) => f.id === feed)!.label.slice(0, -1), feed, go: () => useAtlas.setState({ follow: { feed, id: i.id }, country: null }) })
        }
      }
    }
    return list.sort((a, b) => a.rank - b.rank).slice(0, 9)
  }, [words, view, mode, flights, ships, satellites, borders, show])
  const pick = (i: number): void => {
    found[i]?.go()
    if (found[i]) setQuery('')
  }
  return (
    <div className="at-float at-search">
      <Search />
      <input
        role="combobox"
        aria-label="Find a place"
        aria-expanded={found.length > 0}
        aria-controls="at-found"
        placeholder={mode === 'live' ? 'Find a country, city, flight…' : 'Find a country or city…'}
        value={query}
        onChange={(e) => { setQuery(e.target.value); setActive(0) }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive(Math.min(active + 1, found.length - 1))
          else if (e.key === 'ArrowUp') setActive(Math.max(active - 1, 0))
          else if (e.key === 'Enter') pick(active)
          else if (e.key === 'Escape') setQuery('')
          else return
          e.preventDefault()
        }}
      />
      {words && (
        <ul id="at-found" role="listbox" aria-label="Places">
          {found.map((f, i) => {
            const Icon = f.feed && FEED_ICONS[f.feed]
            return (
              <li key={f.key} role="option" aria-selected={i === active} onMouseMove={() => i !== active && setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(i) }}>
                {f.flag ? <img src={f.flag} alt="" /> : Icon && <Icon />}
                <span>{f.name}</span>
                <small>{f.detail}</small>
              </li>
            )
          })}
          {found.length === 0 && <li className="at-none">Nothing found</li>}
        </ul>
      )}
    </div>
  )
}

/** Big words about what is being followed */
function LiveHeader({ recentre }: { recentre: () => void }): JSX.Element {
  const { follow, track, satellites, flights, ships, events, layers } = useAtlas()
  const h24 = useAppStore((s) => s.config.settings.clock24h)
  const openWeb = useAppStore((s) => s.openWeb)
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  const [here, setHere] = useState<{ lat: number; lon: number } | null>(null)
  useEffect(() => {
    deviceLocation().then(setHere, () => {})
  }, [])

  const sat = follow?.feed === 'satellites' ? satellites.find((s) => s.id === follow.id) : undefined
  // Good until the pass is over
  const pass = useMemo(() => (sat && here ? nextPass(sat, here, Date.now()) : null), [sat, here, Math.floor(Date.now() / 600_000)])
  const details = ((): { title: string; line: string; url?: string } | null => {
    if (!follow || !layers[follow.feed]) return null
    if (sat) {
      const now = new Date()
      const spot = satelliteAt(sat, now)
      return { title: sat.id === SPACE_STATION ? 'Space station' : sat.name, line: spot ? `${Math.round(spot.height).toLocaleString('en')} km up, ${(Math.round(speedOf(sat, now) / 10) * 10).toLocaleString('en')} km/h` : '' }
    }
    if (follow.feed === 'flights') {
      const f = flights.find((p) => p.id === follow.id)
      return f ? { title: f.name, line: `${f.height.toLocaleString('en')} m up, ${Math.round(f.speed * 3.6)} km/h, registered in ${f.country}. Last seen ${ago(f.time)}, position since then is estimated.${track?.points.length === 0 ? ' There is no log of its route.' : ''}` } : null
    }
    if (follow.feed === 'ships') {
      const s = ships.find((p) => p.id === follow.id)
      return s ? { title: s.name, line: `${s.speed.toFixed(1)} knots, heard ${ago(s.time)}` } : null
    }
    const e = events.find((p) => p.id === follow.id)
    return e ? { title: e.title, line: `${e.detail}, ${ago(e.time)}`, url: e.url } : null
  })()

  return (
    <div className="at-live">
      <div className="at-float">
        <small>{details ? 'Now following' : 'Live'}</small>
        <h2>{details?.title ?? 'The world right now'}</h2>
        <p>{details?.line ?? 'Click anything on the globe to follow it.'}</p>
        <p className="at-live-actions">
          {details && <button type="button" onClick={recentre}><Crosshair /> Centre</button>}
          {details?.url && <button type="button" onClick={() => openWeb(details.url!)}>Source</button>}
          {details && <button type="button" onClick={() => useAtlas.setState({ follow: null })}><X /> Stop following</button>}
          {follow?.id !== SPACE_STATION && layers.satellites && <button type="button" onClick={() => useAtlas.setState({ follow: { feed: 'satellites', id: SPACE_STATION } satisfies Followed })}><Satellite /> Space station</button>}
        </p>
      </div>
      {sat && pass && (
        <div className="at-float at-pass">
          <small><LocateFixed /> Next over you</small>
          <b>{pass <= Date.now() + 30_000 ? 'Now' : clock(pass, h24)}</b>
        </div>
      )}
    </div>
  )
}

function FeedBar(): JSX.Element {
  const { layers, feeds, keys, flights, ships, satellites, events } = useAtlas()
  const cyber = useCyber()
  const [asking, setAsking] = useState(false)
  const counts: Record<FeedId, number> = { flights: flights.length, ships: ships.length, satellites: satellites.length, events: events.length }
  const allOn = FEEDS.every((f) => layers[f.id])
  const problems = FEEDS.flatMap(({ id, label }) => {
    if (!layers[id] || (id === 'ships' && !keys.ships)) return []
    const f = feeds[id]
    if (f.error) return [`${label}: ${f.error}`]
    return f.old ? [`${label} could not be updated, so they are from ${ago(f.at)}.`] : []
  })
  return (
    <div className="at-feeds">
      {asking && <ShipKey onClose={() => setAsking(false)} />}
      {problems.length > 0 && <p className="at-float at-problem" role="status">{problems.join(' ')}</p>}
      <div role="group" aria-label="Live feeds">
        <button type="button" className="at-float" aria-pressed={allOn} onClick={() => useAtlas.setState({ layers: { flights: !allOn, ships: !allOn, satellites: !allOn, events: !allOn } })}><Layers /> All</button>
        {FEEDS.map(({ id, label }) => {
          const Icon = FEED_ICONS[id]
          const needsKey = id === 'ships' && !keys.ships
          return (
            <button
              key={id}
              type="button"
              className="at-float"
              aria-pressed={layers[id]}
              style={{ '--feed': FEED_COLOURS[cyber ? 'cyber' : 'default'][id] } as React.CSSProperties}
              title={needsKey ? 'Ships need a free key' : feeds[id].at ? `Updated ${ago(feeds[id].at)}` : undefined}
              onClick={() => {
                if (needsKey && (!layers[id] || !asking)) {
                  setAsking(true)
                  useAtlas.setState({ layers: { ...layers, [id]: true } })
                } else {
                  setAsking(false)
                  useAtlas.setState({ layers: { ...layers, [id]: !layers[id] } })
                }
              }}
            >
              <Icon /> {label}
              {needsKey ? <KeyRound className="at-key" /> : layers[id] && <small>{feeds[id].loading && !counts[id] ? '…' : counts[id].toLocaleString('en')}</small>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function EsriKey({ onClose }: { onClose: () => void }): JSX.Element {
  const openWeb = useAppStore((s) => s.openWeb)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="at-panel at-ask"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!key.trim()) return setError('Paste your key first.')
        const res = await window.reves.atlas.saveKeys({ esri: key.trim() })
        if (!res.ok) return setError(res.error ?? 'The key could not be saved.')
        await refreshKeys()
        onClose()
      }}
    >
      <b>Sharper pictures from Esri</b>
      <p>Make a free ArcGIS Location Platform account, create an API key with access to basemaps and paste it here. It is stored encrypted on this computer.</p>
      <input type="password" autoComplete="off" aria-label="Key from Esri" placeholder="Your key" value={key} onChange={(e) => { setKey(e.target.value); setError('') }} />
      {error && <p className="at-error">{error}</p>}
      <div>
        <button type="button" className="hm-btn" onClick={() => openWeb('https://location.arcgis.com')}>Open Esri</button>
        <button type="button" className="hm-btn" onClick={onClose}>Not now</button>
        <button type="submit" className="hm-btn hm-btn-main">Save key</button>
      </div>
    </form>
  )
}

function ShipKey({ onClose }: { onClose: () => void }): JSX.Element {
  const openWeb = useAppStore((s) => s.openWeb)
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  return (
    <form
      className="at-panel at-ask"
      onSubmit={async (e) => {
        e.preventDefault()
        if (!key.trim()) return setError('Paste your key first.')
        const res = await window.reves.atlas.saveKeys({ ships: key.trim() })
        if (!res.ok) return setError(res.error ?? 'The key could not be saved.')
        await refreshKeys()
        onClose()
      }}
    >
      <b>Ships need a free key</b>
      <p>Make an account on aisstream.io, create a key there and paste it here. It is stored encrypted on this computer.</p>
      <input type="password" autoComplete="off" aria-label="Key from aisstream.io" placeholder="Your key" value={key} onChange={(e) => { setKey(e.target.value); setError('') }} />
      {error && <p className="at-error">{error}</p>}
      <div>
        <button type="button" className="hm-btn" onClick={() => openWeb('https://aisstream.io')}>Open aisstream.io</button>
        <button type="button" className="hm-btn" onClick={onClose}>Not now</button>
        <button type="submit" className="hm-btn hm-btn-main">Save key</button>
      </div>
    </form>
  )
}
