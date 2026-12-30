import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, Search } from 'lucide-react'
import { useDictionary } from './dictionaryStore'
import { useLookup } from './useLookup'
import { LANGUAGES, type Language } from './wiktionary'
import './dictionary.css'

/** The dictionary in the sidebar, in place of the files */
export function DictionaryPanel(): JSX.Element {
  const word = useDictionary((s) => s.word)
  const lang = useDictionary((s) => s.lang)
  const recent = useDictionary((s) => s.recent)
  const search = useDictionary((s) => s.search)
  const [typed, setTyped] = useState(word)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => setTyped(word), [word])
  useEffect(() => input.current?.focus(), [])

  return (
    <section className="dict" aria-label="Dictionary">
      <header>
        <button type="button" aria-label="Back to files" title="Back to files" onClick={() => useDictionary.setState({ open: false })}>
          <ArrowLeft />
        </button>
        <h2>Dictionary</h2>
      </header>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          search(typed)
        }}
      >
        <Search />
        <input ref={input} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="Search for a word" placeholder={lang === 'fr' ? 'Chercher un mot…' : 'Search a word…'} />
      </form>
      <div className="dict-languages" role="group" aria-label="Language">
        {(Object.keys(LANGUAGES) as Language[]).map((l) => (
          <button key={l} type="button" aria-pressed={l === lang} onClick={() => search(typed, l)}>
            {LANGUAGES[l]}
          </button>
        ))}
      </div>
      <div className="dict-body">
        {word ? (
          <Result word={word} lang={lang} />
        ) : recent.length > 0 ? (
          <>
            <h3>Recent</h3>
            {recent.map((r) => (
              <button key={`${r.lang}:${r.word}`} type="button" className="dict-recent" onClick={() => search(r.word, r.lang)}>
                <span>{r.word}</span>
                <small>{r.lang.toUpperCase()}</small>
              </button>
            ))}
          </>
        ) : (
          <p className="dict-note">Type a word and press Enter. Definitions come from Wiktionary.</p>
        )}
      </div>
    </section>
  )
}

function Result({ word, lang }: { word: string; lang: Language }): JSX.Element {
  const [attempt, setAttempt] = useState(0)
  const result = useLookup(word, [lang], attempt)
  if (result.state === 'loading') return <p className="dict-note" role="status">Looking up…</p>
  if (result.state === 'missing') return <p className="dict-note" role="status">No {lang === 'fr' ? 'French' : 'English'} definition for "{word}".</p>
  if (result.state === 'failed') {
    return (
      <div className="dict-note" role="alert">
        <p>Wiktionary could not be reached. Check your internet connection.</p>
        <button type="button" className="hm-btn" onClick={() => setAttempt(attempt + 1)}>Try again</button>
      </div>
    )
  }
  const { entry } = result
  return (
    <article lang={entry.lang}>
      <h3 className="dict-word">
        {entry.word} <small>{entry.sound}</small>
      </h3>
      {entry.parts.map((part, i) => (
        <div key={i}>
          <h4>{part.name}</h4>
          <ol>
            {part.senses.map((sense, j) => (
              <li key={j}>
                {sense.text}
                {sense.example && <q>{sense.example}</q>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </article>
  )
}
