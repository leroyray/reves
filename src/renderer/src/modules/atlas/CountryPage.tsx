import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ExternalLink, NotebookPen, RefreshCw } from 'lucide-react'
import type { Article, ArticleSection } from '@shared/atlas'
import { ImageLightbox, type LightboxImage } from '@/components/ImageLightbox'
import { useAppStore } from '@/store/useAppStore'
import { ask, openCountry, useAtlas } from './atlasStore'
import { FactList, Flag, useFacts } from './CountryPanel'
import type { Country } from './geo'

/** What the page is about comes first, the rest of the article after it */
const FIRST = [/^history$/i, /^culture/i, /(government|politics)/i]

interface Chapter {
  title: string
  id: string
  parts: ArticleSection[]
}
function chaptersOf({ sections }: Article): { intro: ArticleSection | null; chapters: Chapter[] } {
  const chapters: Chapter[] = []
  let intro: ArticleSection | null = null
  for (const s of sections) {
    if (s.level === 2 && !s.title) intro = s
    else if (s.level === 2 || chapters.length === 0) chapters.push({ title: s.title, id: `at-${chapters.length}`, parts: [s] })
    else chapters[chapters.length - 1].parts.push(s)
  }
  const rank = (c: Chapter): number => {
    const at = FIRST.findIndex((f) => f.test(c.title))
    return at < 0 ? FIRST.length : at
  }
  return { intro, chapters: chapters.map((c, i) => ({ c, i })).sort((a, b) => rank(a.c) - rank(b.c) || a.i - b.i).map(({ c }) => c) }
}

/** A country's full page, from its Wikipedia article */
export function CountryPage({ country }: { country: Country }): JSX.Element {
  const openWeb = useAppStore((s) => s.openWeb)
  const { facts, error: factError } = useFacts(country)
  const [article, setArticle] = useState<Article | null>(null)
  const [error, setError] = useState('')
  const [round, setRound] = useState(0)
  const [image, setImage] = useState<LightboxImage | null>(null)
  const [current, setCurrent] = useState('')
  const scroller = useRef<HTMLDivElement>(null)

  useEffect(() => {
    let cancelled = false
    setArticle(null)
    setError('')
    scroller.current?.scrollTo(0, 0)
    ask({ kind: 'article', title: country.article }).then(
      ({ data }) => !cancelled && setArticle(data),
      (err: Error) => !cancelled && setError(err.message)
    )
    return () => {
      cancelled = true
    }
  }, [country, round])
  const content = useMemo(() => article && chaptersOf(article), [article])

  const onScroll = (): void => {
    const top = scroller.current!.getBoundingClientRect().top
    const passed = [...scroller.current!.querySelectorAll<HTMLElement>('section[id]')].filter((s) => s.getBoundingClientRect().top < top + 120)
    setCurrent(passed.pop()?.id ?? '')
  }
  const paragraphs = (text: string): JSX.Element[] => text.split(/\n+/).filter((t) => t.trim()).map((t, i) => <p key={i}>{t}</p>)
  const pictures = (s: ArticleSection): JSX.Element[] =>
    s.images.map((i) => (
      <figure key={i.src}>
        <button type="button" aria-label={`Enlarge: ${i.caption || 'picture'}`} onClick={() => setImage({ src: i.src, alt: i.caption })}><img src={i.src} alt={i.caption} loading="lazy" /></button>
        {i.caption && <figcaption>{i.caption}</figcaption>}
      </figure>
    ))

  return (
    <div className="at-page">
      <nav className="at-page-bar">
        <button type="button" className="hm-btn" onClick={() => useAtlas.setState({ page: null })}><ArrowLeft className="w-3.5 h-3.5" /> Back to the globe</button>
        <button type="button" className="hm-btn" onClick={() => { openCountry(country, 'notes'); useAtlas.setState({ page: null }) }}><NotebookPen className="w-3.5 h-3.5" /> Notes</button>
      </nav>
      <div className="at-page-scroll" ref={scroller} onScroll={onScroll}>
        <div className="at-page-grid">
          <nav className="at-contents" aria-label="Contents">
            <b>Contents</b>
            {content?.chapters.map((c) => (
              <button key={c.id} type="button" aria-current={current === c.id || undefined} onClick={() => document.getElementById(c.id)?.scrollIntoView({ block: 'start' })}>{c.title}</button>
            ))}
          </nav>
          <article>
            <h1>{country.name}</h1>
            <p className="at-official">{country.official === country.name ? country.subregion || country.region : country.official}</p>
            {!content && !error && <div className="at-loading" role="status">Loading the article…</div>}
            {error && <p className="at-error">{error} <button type="button" onClick={() => setRound(round + 1)}><RefreshCw /> Try again</button></p>}
            {content?.intro && paragraphs(content.intro.text)}
            {content?.chapters.map((c) => (
              <section key={c.id} id={c.id}>
                {c.parts.map((s, i) => {
                  const Title = `h${Math.min(5, s.level)}` as 'h2'
                  return (
                    <div key={i} className="at-part">
                      <Title>{s.title}</Title>
                      {pictures(s)}
                      {paragraphs(s.text)}
                    </div>
                  )
                })}
              </section>
            ))}
            {article && (
              <p className="at-source">
                From the Wikipedia article <button type="button" onClick={() => openWeb(article.url)}>{article.title} <ExternalLink /></button>, by its contributors, under the CC BY-SA 4.0 license. Sections are in a different order here, and tables are left out.
              </p>
            )}
          </article>
          <aside className="at-box">
            <Flag country={country} />
            <h2>{country.name}</h2>
            <FactList country={country} facts={facts} isLoading={!facts && !factError} />
          </aside>
        </div>
      </div>
      {image && <ImageLightbox image={image} onClose={() => setImage(null)} />}
    </div>
  )
}
