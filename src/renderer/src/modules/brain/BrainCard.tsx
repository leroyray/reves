import { Fragment, useEffect, useMemo, useRef, type ReactNode } from 'react'
import { ArrowLeft, ExternalLink, X } from 'lucide-react'
import { openLink } from '@/modules/browser/browserStore'
import { useCyber } from '@/theme/cyber'
import { useBrain } from './brainStore'
import sources from './data/sources.json'
import { regionOf, type Region } from './regions'
import { transmitterOf, type Transmitter } from './transmitters'

interface Source {
  who: string
  year: number
  title: string
  journal: string
  doi: string
  pmid: string
}
const SOURCES: Record<string, Source> = sources
const MARK = /\{(\w+)\}/g

/** The papers in the order in which the text first names them */
function papersOf(texts: string[]): string[] {
  return [...new Set(texts.flatMap((t) => [...t.matchAll(MARK)].map((m) => m[1])))]
}

export function BrainCard(): JSX.Element | null {
  const region = regionOf(useBrain((s) => s.region))
  const transmitter = transmitterOf(useBrain((s) => s.transmitter))
  if (region) return <RegionCard key={region.id} region={region} transmitter={transmitter} />
  return transmitter ? <TransmitterCard key={transmitter.id} transmitter={transmitter} /> : null
}

function RegionCard({ region, transmitter }: { region: Region; transmitter?: Transmitter }): JSX.Element {
  const papers = useMemo(() => papersOf([region.about, region.works, ...region.does, region.health, region.marker ?? '']), [region])
  const link = transmitter?.made.includes(region.id) ? 'is made here' : transmitter?.acts.includes(region.id) ? 'acts here' : ''
  return (
    <Card
      group={region.group}
      name={region.name}
      detail={<i lang="la">{region.latin}</i>}
      papers={papers}
      back={transmitter && { name: transmitter.name, go: () => useBrain.setState({ region: null }) }}
      onClose={() => useBrain.setState({ region: null, transmitter: null })}
    >
      {transmitter && link && transmitter.id !== region.id && <p className="br-link">{transmitter.id === 'locus-ceruleus' ? 'The locus ceruleus sends norepinephrine here' : `${transmitter.name} ${link}`}</p>}
      <p><Cited text={region.about} papers={papers} /></p>
      <h3>How it works</h3>
      <p><Cited text={region.works} papers={papers} /></p>
      <h3>What it does</h3>
      <ul>{region.does.map((d) => <li key={d}><Cited text={d} papers={papers} /></li>)}</ul>
      <h3>In health and illness</h3>
      <p><Cited text={region.health} papers={papers} /></p>
      {region.marker && <><h3>In this model</h3><p><Cited text={region.marker} papers={papers} /></p></>}
    </Card>
  )
}

function TransmitterCard({ transmitter: t }: { transmitter: Transmitter }): JSX.Element {
  const cyber = useCyber()
  const ascii = useBrain((s) => s.ascii)
  const papers = useMemo(() => papersOf([t.about, t.works, ...t.does, ...t.conditions.map((c) => c.text)]), [t])
  return (
    <Card group="Neurotransmitters" name={t.name} detail={t.kind} papers={papers} onClose={() => useBrain.setState({ transmitter: null })}>
      <ul className="br-key" style={{ '--tone': ascii ? (cyber ? '#ffc2ea' : '#f2a03c') : t.color[cyber ? 1 : 0] } as React.CSSProperties}>
        {t.made.map((id) => (
          <li key={id} data-made=""><button type="button" onClick={() => useBrain.setState({ region: id })}>{regionOf(id)!.name}</button> {t.id === 'locus-ceruleus' ? 'is shown brightest' : 'makes it'}</li>
        ))}
        <li>{t.made.length ? 'Coloured parts: where it has effects' : 'Coloured parts: where it is well studied'}</li>
      </ul>
      <p><Cited text={t.about} papers={papers} /></p>
      <h3>How it works</h3>
      <p><Cited text={t.works} papers={papers} /></p>
      <h3>What it does</h3>
      <ul>{t.does.map((d) => <li key={d}><Cited text={d} papers={papers} /></li>)}</ul>
      <h3>Role in mental health conditions</h3>
      <dl>
        {t.conditions.map((c) => (
          <Fragment key={c.name}>
            <dt>{c.name}</dt>
            <dd><Cited text={c.text} papers={papers} /></dd>
          </Fragment>
        ))}
      </dl>
    </Card>
  )
}

interface CardProps {
  group: string
  name: string
  detail: ReactNode
  papers: string[]
  back?: { name: string; go: () => void }
  onClose: () => void
  children: ReactNode
}
function Card({ group, name, detail, papers, back, onClose, children }: CardProps): JSX.Element {
  const scroll = useRef<HTMLDivElement>(null)
  useEffect(() => {
    scroll.current?.scrollTo(0, 0)
  }, [name])
  return (
    <section className="br-float br-card" aria-label={name}>
      <header>
        <div>
          {back ? <button type="button" className="br-back" onClick={back.go}><ArrowLeft /> {back.name}</button> : <small>{group}</small>}
          <h2>{name}</h2>
          <p>{detail}</p>
        </div>
        <button type="button" className="br-icon" aria-label="Close" title="Close" onClick={onClose}><X /></button>
      </header>
      <div className="br-scroll" ref={scroll} tabIndex={0} role="group" aria-label={`About ${name}`}>
        {children}
        <h3>Sources</h3>
        <ol>
          {papers.map((key) => {
            const s = SOURCES[key]
            return (
              <li key={key} data-paper={key} tabIndex={-1}>
                {s.who} ({s.year}). {s.title}. <i>{s.journal}</i>.
                <span>
                  <button type="button" onClick={() => openLink(`https://doi.org/${s.doi}`)}>Open in browser <ExternalLink /></button>
                  <button type="button" onClick={() => openLink(`https://pubmed.ncbi.nlm.nih.gov/${s.pmid}/`)}>PubMed <ExternalLink /></button>
                </span>
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

/** Text whose marks become the numbers of the papers */
function Cited({ text, papers }: { text: string; papers: string[] }): JSX.Element {
  const show = (key: string, from: HTMLElement): void => {
    const item = from.closest('.br-card')?.querySelector<HTMLElement>(`[data-paper="${key}"]`)
    item?.scrollIntoView({ block: 'center' })
    item?.focus({ preventScroll: true })
  }
  // A word stays on one line with its numbers
  return (
    <>
      {text.split(/(\S+(?:\s*\{\w+\})+)/).map((piece, i) => {
        const keys = papersOf([piece])
        if (!keys.length) return piece
        return (
          <span key={i} className="br-cited">
            {piece.replace(/\s*\{.*$/, '')}
            <sup>
              {keys.map((key, at) => {
                const s = SOURCES[key]
                const number = papers.indexOf(key) + 1
                return (
                  <Fragment key={key}>
                    {at > 0 && ', '}
                    <button type="button" title={`${s.who} (${s.year}). ${s.title}`} aria-label={`Source ${number}`} onClick={(e) => show(key, e.currentTarget)}>{number}</button>
                  </Fragment>
                )
              })}
            </sup>
          </span>
        )
      })}
    </>
  )
}
