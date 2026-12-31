import { useEffect, useState } from 'react'
import { BookOpen, RefreshCw, X } from 'lucide-react'
import type { CityArticle } from '@shared/atlas'
import type { VaultFile } from '@shared/types'
import { ask, openCity, useAtlas, type Place } from './atlasStore'
import { PlaceNotes } from './CountryPanel'
import { createPlaceNote, placeName, setPlace } from './countryNotes'
import { countryOf, flagOf } from './geo'
import { PlacePage } from './CountryPage'

const known = new Map<string, CityArticle>()

function useCity(city: Place): { found: CityArticle | null; error: string; retry: () => void } {
  const key = `${city.name}|${city.lat.toFixed(2)}|${city.lon.toFixed(2)}`
  const [state, setState] = useState<{ key: string; found: CityArticle | null; error: string }>({ key, found: known.get(key) ?? null, error: '' })
  const [round, setRound] = useState(0)
  useEffect(() => {
    let cancelled = false
    setState({ key, found: known.get(key) ?? null, error: '' })
    ask({ kind: 'city', name: city.name, lat: city.lat, lon: city.lon }).then(
      ({ data }) => {
        known.set(key, data)
        if (!cancelled) setState({ key, found: data, error: '' })
      },
      (err: Error) => !cancelled && setState({ key, found: null, error: err.message })
    )
    return () => {
      cancelled = true
    }
  }, [key, round])
  // Never what was found about the city shown before
  const isCurrent = state.key === key
  return { found: isCurrent ? state.found : (known.get(key) ?? null), error: isCurrent ? state.error : '', retry: () => setRound(round + 1) }
}

function Facts({ city, found }: { city: Place; found: CityArticle | null }): JSX.Element {
  const rows: Array<[string, string | undefined]> = [
    ['Country', countryOf(city.country)?.name],
    ['About', found?.description],
    ['Position', `${Math.abs(city.lat).toFixed(2)}° ${city.lat < 0 ? 'S' : 'N'}, ${Math.abs(city.lon).toFixed(2)}° ${city.lon < 0 ? 'W' : 'E'}`]
  ]
  return (
    <dl className="at-facts">
      {rows.map(([name, value]) => value && (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CityPanel({ city, notes }: { city: Place; notes: VaultFile[] }): JSX.Element {
  const tab = useAtlas((s) => s.tab)
  const { found, error, retry } = useCity(city)
  const country = countryOf(city.country)
  const flag = flagOf(city.country)
  return (
    <aside className="at-panel at-country" aria-label={city.name}>
      <header>
        {flag && <img className="at-flag" src={flag} alt={`Flag of ${country?.name}`} />}
        <div>
          <h2>{city.name}</h2>
          <p>{country?.name}</p>
        </div>
        <button type="button" className="at-icon" aria-label="Close" title="Close" onClick={() => openCity(null)}><X /></button>
      </header>
      <div className="at-tabs" role="group" aria-label="Details">
        <button type="button" aria-pressed={tab === 'overview'} onClick={() => useAtlas.setState({ tab: 'overview' })}>Overview</button>
        <button type="button" aria-pressed={tab === 'notes'} onClick={() => useAtlas.setState({ tab: 'notes' })}>Notes{notes.length > 0 && ` (${notes.length})`}</button>
      </div>
      {tab === 'overview' ? (
        <>
          <div className="at-scroll">
            {error && <p className="at-error">{error} <button type="button" onClick={retry}><RefreshCw /> Try again</button></p>}
            {found?.image && <img className="at-photo" src={found.image} alt={city.name} />}
            {found ? <p className="at-summary">{found.summary}</p> : !error && <i className="at-wait" aria-label="Loading" />}
            <Facts city={city} found={found} />
            {found && <p className="at-source">From Wikipedia, by its contributors, under CC BY-SA 4.0.</p>}
          </div>
          <footer>
            <button type="button" className="hm-btn hm-btn-main" disabled={!found} onClick={() => useAtlas.setState({ cityPage: true })}><BookOpen className="w-3.5 h-3.5" /> View full overview</button>
          </footer>
        </>
      ) : (
        <PlaceNotes
          key={placeName(city)}
          name={city.name}
          notes={notes}
          create={(title) => createPlaceNote('city', placeName(city), title, city.name)}
          set={(path, belongs) => setPlace(path, 'city', placeName(city), belongs)}
        />
      )}
    </aside>
  )
}

export function CityPage({ city }: { city: Place }): JSX.Element | null {
  const { found, error, retry } = useCity(city)
  const flag = flagOf(city.country)
  const country = countryOf(city.country)?.name ?? ''
  return (
    <PlacePage
      name={city.name}
      under={found?.description || country}
      title={found?.title ?? null}
      lookupError={error}
      retryLookup={retry}
      back="Back to the map"
      onBack={() => useAtlas.setState({ cityPage: false })}
      onNotes={() => useAtlas.setState({ cityPage: false, tab: 'notes' })}
      aside={
        <>
          {flag && <img className="at-flag" src={flag} alt={`Flag of ${country}`} />}
          <h2>{city.name}</h2>
          <Facts city={city} found={found} />
        </>
      }
    />
  )
}
