import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { setPage, usePage, usePages } from '@/modules/browser/browserStore'
import { openDictionary, useDictionary } from './dictionaryStore'
import { useLookup } from './useLookup'
import { LANGUAGES, type Language } from './wiktionary'
import type { PickedWord } from '@shared/dictionary'
import './dictionary.css'

/** The meaning of the words highlighted on a web page, beside them */
export function WordBubble({ tabId }: { tabId: string }): JSX.Element | null {
  const { word } = usePage(tabId)
  return word ? <Bubble key={`${word.text}:${word.x}:${word.y}`} tabId={tabId} picked={word} /> : null
}

function Bubble({ tabId, picked }: { tabId: string; picked: PickedWord }): JSX.Element | null {
  const place = usePages((s) => s.places[tabId])
  const last = useDictionary((s) => s.lang)
  const ref = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState({ left: 0, top: 0 })
  // The page's own language first, then the other one in case the word is not there
  const first: Language = /^fr/i.test(picked.lang) ? 'fr' : /^en/i.test(picked.lang) ? 'en' : last
  const [chosen, setChosen] = useState<Language | null>(null)
  const result = useLookup(picked.text, chosen ? [chosen] : [first, first === 'en' ? 'fr' : 'en'])
  const lang = chosen ?? (result.state === 'found' ? result.entry.lang : first)
  const close = (): void => setPage(tabId, { word: null })

  useLayoutEffect(() => {
    if (!place || !ref.current) return
    const { offsetWidth, offsetHeight } = ref.current
    const below = place.y + picked.y + picked.height + 6
    const above = place.y + picked.y - offsetHeight - 6
    const fits = below + offsetHeight <= place.y + place.height || above < place.y
    setSpot({
      left: Math.max(place.x + 4, Math.min(place.x + picked.x, place.x + place.width - offsetWidth - 4)),
      top: Math.max(place.y + 4, fits ? below : above)
    })
  }, [place, picked, result])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => void (e.key === 'Escape' && close())
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [tabId])

  if (!place) return null
  const part = result.state === 'found' ? result.entry.parts[0] : null
  return (
    <div ref={ref} className="dict-bubble" style={spot} role="dialog" aria-label={`Meaning of ${picked.text}`}>
      <header>
        <strong>{result.state === 'found' ? result.entry.word : picked.text}</strong>
        <small>{part?.name}</small>
        {(Object.keys(LANGUAGES) as Language[]).map((l) => (
          <button key={l} type="button" aria-pressed={l === lang} title={LANGUAGES[l]} onClick={() => setChosen(l)}>
            {l.toUpperCase()}
          </button>
        ))}
        <button type="button" aria-label="Close" title="Close" onClick={close}>
          <X />
        </button>
      </header>
      <div aria-live="polite" lang={lang}>
        {part ? (
          <ol>
            {part.senses.slice(0, 3).map((s, i) => (
              <li key={i}>{s.text}</li>
            ))}
          </ol>
        ) : (
          <p>{result.state === 'loading' ? 'Looking up…' : result.state === 'failed' ? 'Wiktionary could not be reached.' : 'No definition found.'}</p>
        )}
      </div>
      <button
        type="button"
        className="dict-more"
        onClick={() => {
          openDictionary(picked.text, lang)
          close()
        }}
      >
        Open in sidebar
      </button>
    </div>
  )
}
