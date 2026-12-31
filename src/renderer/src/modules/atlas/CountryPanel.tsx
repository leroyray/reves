import { useEffect, useRef, useState } from 'react'
import { BookOpen, ChevronLeft, FilePlus2, FileText, Link2, PanelRight, RefreshCw, Unlink, X } from 'lucide-react'
import type { CountryFacts, Figure } from '@shared/atlas'
import type { VaultFile } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { ErrorBoundary } from '@/components/ErrorBoundary'
import { MarkdownEditorView } from '@/modules/editor/MarkdownEditorView'
import { useNotes } from '@/modules/browser/NotesPanel'
import { useAppStore } from '@/store/useAppStore'
import { ask, openCountry, useAtlas } from './atlasStore'
import { createCountryNote, setCountry } from './countryNotes'
import { flagOf, type Country } from './geo'

export function Flag({ country }: { country: Country }): JSX.Element | null {
  const src = flagOf(country.code)
  return src ? <img className="at-flag" src={src} alt={`Flag of ${country.name}`} /> : null
}

/** Kept while Rêves is open, so that going back to a country is instant */
const known = new Map<string, CountryFacts>()

export function useFacts(country: Country): { facts: CountryFacts | null; error: string; retry: () => void } {
  const [facts, setFacts] = useState<CountryFacts | null>(known.get(country.code) ?? null)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)
  useEffect(() => {
    let cancelled = false
    setFacts(known.get(country.code) ?? null)
    setError('')
    ask({ kind: 'facts', iso3: country.iso3, factbook: country.factbook }).then(
      ({ data }) => {
        known.set(country.code, data)
        if (!cancelled) setFacts(data)
      },
      (err: Error) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [country, round])
  return { facts, error, retry: () => setRound(round + 1) }
}

const money = (n: number): string => `$${n >= 1e12 ? `${(n / 1e12).toFixed(2)} trillion` : n >= 1e9 ? `${(n / 1e9).toFixed(1)} billion` : `${(n / 1e6).toFixed(0)} million`}`
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1)
const dated = (figure: Figure | null, show: (n: number) => string, instead = ''): JSX.Element | string =>
  figure ? <>{show(figure.value)} <small>({figure.year})</small></> : instead

/** The languages that are official, and the whole list of what is spoken */
function languagesOf(country: Country, facts: CountryFacts | null): { official: string; spoken: string } {
  const spoken = facts?.languages ?? ''
  const official = [...spoken.matchAll(/([^,;:()]+?)\s*\((?:[^)]*\b)?official\b[^)]*\)/gi)].map((m) => m[1].replace(/^\s*(and|or)\s+/i, '').replace(/[\d.%~<>]+/g, '').trim()).filter((l) => l && l.length < 40)
  return { official: [...new Set(official.length ? official : country.languages)].join(', '), spoken }
}

export function FactList({ country, facts, isLoading }: { country: Country; facts: CountryFacts | null; isLoading: boolean }): JSX.Element {
  const { official, spoken } = languagesOf(country, facts)
  const waiting = isLoading ? <i className="at-wait" aria-label="Loading" /> : <span className="at-none">Not known</span>
  const rows: Array<[string, React.ReactNode]> = [
    ['Capital', country.capital.join(', ') || 'None'],
    ['Largest city', facts?.largestCity],
    ['Official language', official],
    ['Also spoken', spoken],
    ['Religions', facts?.religions],
    ['Population', facts && dated(facts.population, (n) => n.toLocaleString('en'), facts.populationText)],
    ['Government', facts && capital(facts.government)],
    ['Currency', country.currencies.join(', ')],
    ['GDP', facts && dated(facts.gdp, money, facts.gdpText)],
    ['Crime', facts?.homicides ? <>{facts.homicides.value.toFixed(1)} homicides per 100,000 people <small>({facts.homicides.year})</small></> : null]
  ]
  return (
    <dl className="at-facts">
      {rows.map(([name, value]) => (
        <div key={name}>
          <dt>{name === 'Also spoken' ? 'Languages spoken' : name}</dt>
          <dd>{value || waiting}</dd>
        </div>
      ))}
    </dl>
  )
}

export function CountryPanel({ country, notes }: { country: Country; notes: VaultFile[] }): JSX.Element {
  const tab = useAtlas((s) => s.tab)
  const { facts, error, retry } = useFacts(country)
  return (
    <aside className="at-panel at-country" aria-label={country.name}>
      <header>
        <Flag country={country} />
        <div>
          <h2>{country.name}</h2>
          <p>{[country.official !== country.name && country.official, country.subregion || country.region].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className="at-icon" aria-label="Close" title="Close" onClick={() => openCountry(null)}><X /></button>
      </header>
      <div className="at-tabs" role="group" aria-label="Details">
        <button type="button" aria-pressed={tab === 'overview'} onClick={() => openCountry(country)}>Overview</button>
        <button type="button" aria-pressed={tab === 'notes'} onClick={() => openCountry(country, 'notes')}>Notes{notes.length > 0 && ` (${notes.length})`}</button>
      </div>
      {tab === 'overview' ? (
        <>
          <div className="at-scroll">
            {error && !facts && (
              <p className="at-error">{error} <button type="button" onClick={retry}><RefreshCw /> Try again</button></p>
            )}
            <FactList country={country} facts={facts} isLoading={!facts && !error} />
            <p className="at-source">Figures: World Bank. Other facts: The World Factbook (public domain).</p>
          </div>
          <footer>
            <button type="button" className="hm-btn hm-btn-main" onClick={() => useAtlas.setState({ page: country })}><BookOpen className="w-3.5 h-3.5" /> View full overview</button>
          </footer>
        </>
      ) : (
        <PlaceNotes key={country.code} name={country.name} notes={notes} create={(title) => createCountryNote(country, title)} set={(path, belongs) => setCountry(path, country, belongs)} />
      )}
    </aside>
  )
}

interface PlaceNotesProps {
  name: string
  notes: VaultFile[]
  create: (title: string) => Promise<string | null>
  set: (path: string, belongs: boolean) => Promise<boolean>
}
export function PlaceNotes({ name: place, notes, create: make, set }: PlaceNotesProps): JSX.Element {
  const openFileTab = useAppStore((s) => s.openFileTab)
  const atlasFolder = useAppStore((s) => s.config.settings.atlasFolder)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState<'new' | 'existing' | null>(null)
  const [title, setTitle] = useState(place)
  const [query, setQuery] = useState('')
  const { find } = useNotes()
  const wasListed = useRef(false)

  // Goes back to the list when the open note is deleted or renamed. A new note takes a moment to be listed.
  const isListed = open !== null && notes.some((n) => isSamePath(n.path, open))
  useEffect(() => {
    if (isListed) wasListed.current = true
    else if (wasListed.current) {
      wasListed.current = false
      setOpen(null)
    }
  }, [isListed])

  if (open) {
    const name = open.replace(/\\/g, '/').split('/').pop()!.replace(/\.(md|markdown)$/i, '')
    return (
      <div className="at-note">
        <div className="at-note-bar">
          <button type="button" className="at-icon" aria-label="Back to the notes" title="Back to the notes" onClick={() => { wasListed.current = false; setOpen(null) }}><ChevronLeft /></button>
          <b>{name}</b>
          <button type="button" className="at-icon" aria-label="Open in a tab" title="Open in a tab" onClick={() => openFileTab(open)}><PanelRight /></button>
        </div>
        <ErrorBoundary key={open} fallbackTitle="This note could not be displayed">
          <MarkdownEditorView key={open} filePath={open} compact />
        </ErrorBoundary>
      </div>
    )
  }
  const create = async (): Promise<void> => {
    const path = await make(title)
    if (path) setOpen(path)
    setAdding(null)
  }
  return (
    <>
      <div className="at-scroll">
        {notes.length === 0 && !adding && <p className="at-empty">No notes about {place} yet. Notes you add here are ordinary files.</p>}
        <ul className="at-notes">
          {notes.map((n) => (
            <li key={n.path}>
              <button type="button" onClick={() => setOpen(n.path)}>
                <FileText />
                <span>{n.stem}<small>{n.folder || 'Main folder'}</small></span>
              </button>
              <button type="button" className="at-icon" aria-label={`Take ${n.stem} off ${place}`} title="Take off this place (keeps the file)" onClick={() => void set(n.path, false)}><Unlink /></button>
            </li>
          ))}
        </ul>
        {adding === 'existing' && (
          <div className="at-find">
            <input autoFocus aria-label="Find a note to add" placeholder="Find a note…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(null)} />
            <ul className="at-notes">
              {find(query, 30).filter((n) => !notes.some((m) => isSamePath(m.path, n.path))).map((n) => (
                <li key={n.path}>
                  <button type="button" onClick={() => void set(n.path, true).then((ok) => ok && setAdding(null))}>
                    <FileText />
                    <span>{n.stem}<small>{n.folder || 'Main folder'}</small></span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      <footer>
        {adding === 'new' ? (
          <form onSubmit={(e) => { e.preventDefault(); void create() }}>
            <input autoFocus aria-label="Name of the note" value={title} onFocus={(e) => e.target.select()} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setAdding(null)} />
            <button type="submit" className="hm-btn hm-btn-main">Create</button>
            <small>Saved in {atlasFolder ? `"${atlasFolder}"` : 'the main folder'}</small>
          </form>
        ) : (
          <>
            <button type="button" className="hm-btn hm-btn-main" onClick={() => setAdding('new')}><FilePlus2 className="w-3.5 h-3.5" /> New note</button>
            <button type="button" className="hm-btn" aria-pressed={adding === 'existing'} onClick={() => setAdding(adding ? null : 'existing')}><Link2 className="w-3.5 h-3.5" /> {adding ? 'Cancel' : 'Add existing'}</button>
          </>
        )}
      </footer>
    </>
  )
}
