import { useState } from 'react'
import { radioStreamUrl, type Station } from '@shared/radio'
import { Field, Modal } from '@/modules/home/ui'
import { searchCities } from '@/modules/home/weatherApi'
import { COUNTRY_CODES, countryName } from './countries'
import { useHere } from './Globe'
import { useRadio } from './radioStore'

/** Null when the address plays, or what is wrong with it */
async function problemWith(url: string): Promise<string | null> {
  const stop = new AbortController()
  try {
    const res = await fetch(radioStreamUrl(url, Date.now()), { signal: stop.signal })
    if (res.ok) return null
    if (res.status === 415) return (await res.text()).startsWith('HLS') ? 'This is an HLS stream (.m3u8), which Rêves cannot play. Look for an MP3 or AAC address.' : 'This address is a web page, not a stream. Look for a link that ends in .mp3, .aac, .m3u or .pls.'
    return 'This station is not answering.'
  } catch {
    return 'This station is not answering.'
  } finally {
    stop.abort()
  }
}

/** Adds a station of your own, or changes one */
export function StationForm({ station, onClose, onSaved }: { station: Station | null; onClose: () => void; onSaved: () => void }): JSX.Element {
  const [name, setName] = useState(station?.name ?? '')
  const [url, setUrl] = useState(station?.url ?? '')
  const [country, setCountry] = useState(station?.country ?? '')
  const [genre, setGenre] = useState(station?.tags.join(', ') ?? '')
  const [problem, setProblem] = useState('')
  const [busy, setBusy] = useState(false)

  const save = async (check: boolean): Promise<void> => {
    const address = url.trim()
    if (check && address !== station?.url) {
      if (!/^https?:\/\/[^\s/]+/i.test(address) || !URL.canParse(address)) return setProblem('The address must start with http:// or https://.')
      setBusy(true)
      const found = await problemWith(address)
      setBusy(false)
      if (found) return setProblem(found)
    }
    useRadio.getState().saveStation({
      homepage: '', logo: '', region: '', codec: '', bitrate: 0, lat: null, lon: null,
      ...station,
      id: station?.id ?? `own-${crypto.randomUUID()}`,
      name: name.trim(),
      url: address,
      country,
      tags: genre.split(',').map((t) => t.trim()).filter(Boolean)
    })
    onSaved()
  }

  return (
    <Modal title={station ? 'Edit station' : 'Add a station'} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void save(true)
        }}
      >
        <Field label="Name">
          <input className="hm-input" required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Stream address">
          <input className="hm-input" required maxLength={2000} placeholder="https://example.com/stream.mp3" value={url} onChange={(e) => { setUrl(e.target.value); setProblem('') }} />
        </Field>
        <div className="hm-row">
          <Field label="Country (optional)">
            <select className="hm-input" value={country} onChange={(e) => setCountry(e.target.value)}>
              <option value="">Not set</option>
              {COUNTRY_CODES.map((c) => (
                <option key={c} value={c}>
                  {countryName(c)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Genre (optional)">
            <input className="hm-input" maxLength={200} value={genre} onChange={(e) => setGenre(e.target.value)} />
          </Field>
        </div>
        {problem && <p role="alert" className="hm-error">{problem}</p>}
        <div className="ra-form-end">
          {problem.includes('not answering') && (
            <button type="button" className="hm-btn" onClick={() => void save(false)}>
              Save anyway
            </button>
          )}
          <button type="submit" className="hm-btn hm-btn-main" disabled={busy || !name.trim() || !url.trim()}>
            {busy ? 'Checking...' : station ? 'Save' : 'Add station'}
          </button>
        </div>
      </form>
    </Modal>
  )
}

/** Where the globe places you */
export function PlaceForm({ onClose }: { onClose: () => void }): JSX.Element {
  const { place, failed, ask } = useHere()
  const setPlace = useRadio((s) => s.setPlace)
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<Awaited<ReturnType<typeof searchCities>> | null>(null)
  const [error, setError] = useState('')
  const search = async (): Promise<void> => {
    setError('')
    try {
      setFound(await searchCities(query.trim()))
    } catch {
      setError('Cities could not be searched. Check your connection and try again.')
    }
  }
  return (
    <Modal title="Your location on the globe" onClose={onClose}>
      <p className="hm-hint">
        {place ? `Set to ${place.name}.` : failed ? 'Windows did not share this device\'s location. Turn it on in Windows, or choose a city.' : 'Uses the location of this device.'} It is only used to draw the globe.
      </p>
      <div className="hm-actions-center">
        {(place || failed) && (
          <button type="button" className="hm-btn" onClick={() => { setPlace(null); void ask() }}>
            Use device location
          </button>
        )}
        {failed && (
          <button type="button" className="hm-btn" onClick={() => void window.reves.device.openLocationSettings()}>
            Open Windows settings
          </button>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <div className="hm-row">
          <input className="hm-input" aria-label="City" placeholder="Search for a city..." value={query} onChange={(e) => setQuery(e.target.value)} />
          <button type="submit" className="hm-btn" disabled={query.trim().length < 2}>
            Search
          </button>
        </div>
      </form>
      {error && <p role="alert" className="hm-error">{error}</p>}
      {found?.length === 0 && <p className="hm-hint">No city found with that name.</p>}
      {found?.map((c) => (
        <button key={`${c.lat},${c.lon}`} type="button" className="mu-linked" onClick={() => { setPlace({ name: c.name, lat: c.lat, lon: c.lon }); onClose() }}>
          <span>{[c.name, c.detail].filter(Boolean).join(', ')}</span>
        </button>
      ))}
    </Modal>
  )
}
