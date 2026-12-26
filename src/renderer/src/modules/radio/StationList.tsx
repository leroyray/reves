import { useEffect, useState } from 'react'
import { Heart, Pencil, Plus, Radio as RadioIcon, Search, Trash2, Volume2 } from 'lucide-react'
import type { Station } from '@shared/radio'
import { Cover } from '@/modules/music/controls'
import { useAppStore } from '@/store/useAppStore'
import { COUNTRY_CODES, countryName } from './countries'
import { listGenres, PAGE, searchStations, unique, type StationQuery } from './radioApi'
import { useRadio } from './radioStore'
import { StationForm } from './forms'

export function FavoriteButton({ station }: { station: Station }): JSX.Element {
  const saved = useRadio((s) => s.favorites.some((f) => f.id === station.id))
  const label = saved ? 'Remove from favorites' : 'Add to favorites'
  return (
    <button type="button" className="mu-icon ra-heart" aria-label={label} title={label} aria-pressed={saved} onClick={() => useRadio.getState().toggleFavorite(station)}>
      <Heart />
    </button>
  )
}

const about = (s: Station): string => [countryName(s.country), s.tags.slice(0, 2).join(', ')].filter(Boolean).join(' · ')

export function StationRow({ station, list, own = false, onEdit }: { station: Station; list: Station[]; own?: boolean; onEdit?: () => void }): JSX.Element {
  const current = useRadio((s) => s.station?.id === station.id)
  const live = useRadio((s) => s.status === 'playing')
  const confirm = useAppStore((s) => s.confirm)
  const remove = async (): Promise<void> => {
    if (await confirm({ title: `Remove "${station.name}"?`, message: 'It will also leave your favorites.', confirmLabel: 'Remove', variant: 'danger' })) {
      useRadio.getState().removeStation(station.id)
    }
  }
  return (
    <li data-current={current}>
      <div className="ra-row">
        <button type="button" aria-current={current || undefined} onClick={() => useRadio.getState().tune(station, list)}>
          <Cover src={station.logo || null} icon={RadioIcon} />
          <span className="mu-names">
            <b>{station.name}</b>
            <span>{about(station)}</span>
          </span>
          {current && live ? <Volume2 aria-label="Playing" /> : <small>{station.bitrate > 0 && `${station.bitrate}k`}</small>}
        </button>
        {own && (
          <>
            <button type="button" className="mu-icon" aria-label={`Edit ${station.name}`} title="Edit" onClick={onEdit}>
              <Pencil />
            </button>
            <button type="button" className="mu-icon" aria-label={`Remove ${station.name}`} title="Remove" onClick={() => void remove()}>
              <Trash2 />
            </button>
          </>
        )}
        <FavoriteButton station={station} />
      </div>
    </li>
  )
}

/** Stations from the worldwide directory */
export function useDirectory(query: StationQuery): {
  stations: Station[]
  more: boolean
  busy: boolean
  error: string
  loadMore: () => void
} {
  const { name, country, tag } = query
  const [state, setState] = useState({ stations: [] as Station[], more: false, busy: true, error: '' })
  const [request, setRequest] = useState({ offset: 0 })
  useEffect(() => setRequest({ offset: 0 }), [name, country, tag])
  useEffect(() => {
    const stop = new AbortController()
    const { offset } = request
    setState((s) => ({ ...s, busy: true, error: '' }))
    // Waits for a pause in the typing
    const timer = setTimeout(
      () => {
        searchStations({ name: name.trim(), country, tag }, { offset, signal: stop.signal }).then(
          ({ stations, more }) => setState((s) => ({ stations: offset ? unique([...s.stations, ...stations]) : stations, more, busy: false, error: '' })),
          (err: Error) => !stop.signal.aborted && setState((s) => ({ ...s, stations: offset ? s.stations : [], busy: false, error: err.message }))
        )
      },
      name && !offset ? 350 : 0
    )
    return () => {
      clearTimeout(timer)
      stop.abort()
    }
    // A changed search arrives here as a new request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request])
  const loadMore = (): void => setRequest({ offset: state.error ? request.offset : request.offset + PAGE })
  return { ...state, loadMore }
}

export type StationTab = 'explore' | 'favorites' | 'added'

interface Props {
  tab: StationTab
  setTab: (tab: StationTab) => void
  query: StationQuery
  setQuery: (query: StationQuery) => void
}

export function StationList({ tab, setTab, query, setQuery }: Props): JSX.Element {
  const favorites = useRadio((s) => s.favorites)
  const added = useRadio((s) => s.added)
  const directory = useDirectory(query)
  const [genres, setGenres] = useState<string[]>([])
  const [form, setForm] = useState<Station | 'new' | null>(null)
  useEffect(() => {
    listGenres().then(setGenres, () => {}) // Without genres, the other filters still work
  }, [])

  const words = query.name.trim().toLowerCase().split(/\s+/)
  const matches = (s: Station): boolean =>
    words.every((w) => `${s.name} ${countryName(s.country)} ${s.tags.join(' ')}`.toLowerCase().includes(w)) &&
    (!query.country || s.country === query.country) &&
    (!query.tag || s.tags.includes(query.tag))
  const saved = tab === 'added' ? added : favorites
  const shown = tab === 'explore' ? directory.stations : saved.filter(matches)
  const filtered = Boolean(query.name.trim() || query.country || query.tag)

  const empty = (): string => {
    if (tab === 'explore') return directory.busy ? 'Looking for stations...' : directory.error || 'No stations found. Try another name, country or genre.'
    if (filtered && saved.length > 0) return 'None of these match your search.'
    return tab === 'favorites' ? 'No favorites yet. Press the heart next to a station to keep it here.' : 'No stations of your own yet. Add one with the address of its stream.'
  }

  return (
    <section className="mu-list" aria-label="Stations">
      <div className="mu-tabs">
        {(['explore', 'favorites', 'added'] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}>
            {{ explore: 'Explore', favorites: 'Favorites', added: 'Added' }[t]}
          </button>
        ))}
        <button type="button" className="ra-add" title="Add a station" aria-label="Add a station" onClick={() => setForm('new')}>
          <Plus /> Add
        </button>
      </div>
      <label className="mu-search">
        <Search aria-hidden="true" />
        <input value={query.name} onChange={(e) => setQuery({ ...query, name: e.target.value })} aria-label="Search stations" placeholder={tab === 'explore' ? 'Search stations around the world...' : 'Search these stations...'} />
      </label>
      <div className="ra-filters">
        <select className="hm-input" aria-label="Country" value={query.country} onChange={(e) => setQuery({ ...query, country: e.target.value })}>
          <option value="">All countries</option>
          {COUNTRY_CODES.map((c) => (
            <option key={c} value={c}>
              {countryName(c)}
            </option>
          ))}
        </select>
        <select className="hm-input" aria-label="Genre" value={query.tag} onChange={(e) => setQuery({ ...query, tag: e.target.value })}>
          <option value="">All genres</option>
          {genres.map((g) => (
            <option key={g} value={g}>
              {g}
            </option>
          ))}
        </select>
      </div>
      {shown.length === 0 ? (
        <div className="mu-empty" role="status">
          <p>{empty()}</p>
          {tab === 'explore' && directory.error && (
            <button type="button" className="hm-btn" onClick={directory.loadMore}>
              Try again
            </button>
          )}
        </div>
      ) : (
        <ol aria-busy={tab === 'explore' && directory.busy}>
          {shown.map((s) => (
            <StationRow key={s.id} station={s} list={shown} own={tab === 'added'} onEdit={() => setForm(s)} />
          ))}
          {tab === 'explore' && (directory.more || directory.error) && (
            <li>
              <button type="button" className="ra-more" disabled={directory.busy} onClick={directory.loadMore}>
                {directory.busy ? 'Loading...' : directory.error ? 'Could not load more. Try again' : 'Show more stations'}
              </button>
            </li>
          )}
        </ol>
      )}
      {form && (
        <StationForm
          station={form === 'new' ? null : form}
          onClose={() => setForm(null)}
          onSaved={() => {
            setForm(null)
            setTab('added')
            if (form === 'new') setQuery({ name: '', country: '', tag: '' })
          }}
        />
      )}
    </section>
  )
}
