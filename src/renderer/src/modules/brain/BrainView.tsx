import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Blend, Minus, Plus, RotateCcw, Search, Slice } from 'lucide-react'
import { openLink } from '@/modules/browser/browserStore'
import { BrainCard } from './BrainCard'
import { BrainModel, type ModelControls } from './BrainModel'
import { useBrain, type Plane } from './brainStore'
import { REGIONS } from './regions'
import { TRANSMITTERS } from './transmitters'
import './brain.css'

const PLANES: Array<{ id: Plane; label: string }> = [
  { id: 'sagittal', label: 'Sagittal' },
  { id: 'horizontal', label: 'Horizontal' },
  { id: 'coronal', label: 'Coronal' }
]

export function BrainView(): JSX.Element {
  const { transmitter, plane, cut, opacity, ascii } = useBrain()
  const controls = useRef<ModelControls | null>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const close = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape' || !root.current?.contains(document.activeElement) || (e.target as Element).closest?.('.br-search')) return
      const s = useBrain.getState()
      useBrain.setState(s.region ? { region: null } : { transmitter: null })
    }
    window.addEventListener('keydown', close)
    return () => window.removeEventListener('keydown', close)
  }, [])

  return (
    <div className="br-root" ref={root}>
      <BrainModel controls={controls} />
      <div className="br-left">
        <PartSearch />
        <BrainCard />
      </div>
      <div className="br-right">
        <select
          className="br-float br-pick"
          aria-label="Neurotransmitters"
          data-on={transmitter ? '' : undefined}
          value={transmitter ?? ''}
          onChange={(e) => useBrain.setState({ transmitter: e.target.value || null, region: null })}
        >
          <option value="">{transmitter ? 'Show none' : 'Neurotransmitters'}</option>
          {TRANSMITTERS.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <div className="br-float br-zoom" role="group" aria-label="Zoom">
          <button type="button" className="br-icon" aria-label="Zoom out" title="Zoom out" onClick={() => controls.current?.zoomBy(0.75)}><Minus /></button>
          <button type="button" className="br-icon" aria-label="Zoom in" title="Zoom in" onClick={() => controls.current?.zoomBy(1.33)}><Plus /></button>
          <button
            type="button"
            className="br-icon"
            aria-label="Whole brain"
            title="Whole brain"
            onClick={() => {
              useBrain.setState({ cut: 0, opacity: 1, plane: 'sagittal' })
              controls.current?.reset()
            }}
          ><RotateCcw /></button>
        </div>
        <label className="br-float br-range" title="Cut into the brain">
          <Slice /><span>Slice</span>
          <input type="range" min={0} max={95} style={{ '--at': cut / 0.95 } as CSSProperties} value={Math.round(cut * 100)} onChange={(e) => useBrain.setState({ cut: +e.target.value / 100 })} />
        </label>
        <label className="br-float br-range" title="See through the surface">
          <Blend /><span>Opacity</span>
          <input type="range" min={5} max={100} style={{ '--at': (opacity - 0.05) / 0.95 } as CSSProperties} value={Math.round(opacity * 100)} onChange={(e) => useBrain.setState({ opacity: +e.target.value / 100 })} />
        </label>
        <button
          type="button"
          className="br-float br-ascii"
          aria-pressed={ascii}
          title="Draw the model with characters"
          onClick={() => {
            localStorage.setItem('reves-brain-ascii', ascii ? '0' : '1')
            useBrain.setState({ ascii: !ascii })
          }}
        >ASCII view</button>
        <div className="br-float br-planes" role="group" aria-label="View and direction of the slice">
          {PLANES.map((p) => (
            <button
              key={p.id}
              type="button"
              aria-pressed={plane === p.id}
              onClick={() => {
                useBrain.setState({ plane: p.id })
                controls.current?.look(p.id)
              }}
            >{p.label}</button>
          ))}
        </div>
      </div>
      <p className="br-credit">
        Model: <button type="button" onClick={() => openLink('https://doi.org/10.1002/cne.24080')}>Allen Human Reference Atlas</button> through the{' '}
        <button type="button" onClick={() => openLink('https://humanatlas.io/3d-reference-library')}>Human Reference Atlas</button>,{' '}
        <button type="button" onClick={() => openLink('https://creativecommons.org/licenses/by/4.0/')}>CC BY 4.0</button>, simplified. For learning, not medical advice.
      </p>
    </div>
  )
}

const plain = (s: string): string => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function PartSearch(): JSX.Element {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const found = useMemo(() => {
    const q = plain(query.trim())
    if (!q) return []
    const rank = (name: string, others: string): number => (plain(name).startsWith(q) ? 0 : plain(name).includes(q) ? 1 : plain(others).includes(q) ? 2 : 9)
    return REGIONS.map((r) => ({ region: r, rank: rank(r.name, `${r.latin} ${r.also ?? ''} ${r.group}`) }))
      .filter((f) => f.rank < 9)
      .sort((a, b) => a.rank - b.rank)
      .slice(0, 8)
      .map((f) => f.region)
  }, [query])
  const pick = (i: number): void => {
    if (!found[i]) return
    useBrain.setState({ region: found[i].id, cut: 0 })
    setQuery('')
  }
  return (
    <div className="br-float br-search">
      <Search />
      <input
        role="combobox"
        aria-label="Find area in the brain"
        aria-expanded={found.length > 0}
        aria-controls="br-found"
        aria-activedescendant={found[active] && `br-found-${active}`}
        placeholder="Find area in the brain"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setActive(0)
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') setActive(Math.min(active + 1, found.length - 1))
          else if (e.key === 'ArrowUp') setActive(Math.max(active - 1, 0))
          else if (e.key === 'Enter') pick(active)
          else if (e.key === 'Escape') setQuery('')
          else return
          e.preventDefault()
        }}
      />
      {query.trim() && (
        <ul id="br-found" role="listbox" aria-label="Areas">
          {found.map((r, i) => (
            <li key={r.id} id={`br-found-${i}`} role="option" aria-selected={i === active} onMouseMove={() => i !== active && setActive(i)} onMouseDown={(e) => { e.preventDefault(); pick(i) }}>
              <span>{r.name}</span>
              <small>{r.group}</small>
            </li>
          ))}
          {found.length === 0 && <li className="br-none">Nothing found</li>}
        </ul>
      )}
    </div>
  )
}
