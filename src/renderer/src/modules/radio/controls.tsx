import { Loader2, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { VolumeControl } from '@/modules/music/controls'
import { useRadio } from './radioStore'
import './radio.css'

export function RadioTransport(): JSX.Element {
  const status = useRadio((s) => s.status)
  const many = useRadio((s) => s.list.length > 1)
  const ready = useRadio((s) => s.station !== null)
  const { step, toggle } = useRadio.getState()
  const on = status === 'playing' || status === 'connecting'
  return (
    <div className="mu-transport">
      <button type="button" aria-label="Previous station" title="Previous station" disabled={!many} onClick={() => step(-1)}>
        <SkipBack />
      </button>
      <button type="button" className="mu-main" aria-label={on ? 'Stop' : 'Play'} title={on ? 'Stop' : 'Play'} disabled={!ready} onClick={toggle}>
        {status === 'connecting' ? <Loader2 className="ra-wait" /> : on ? <Pause /> : <Play />}
      </button>
      <button type="button" aria-label="Next station" title="Next station" disabled={!many} onClick={() => step(1)}>
        <SkipForward />
      </button>
    </div>
  )
}

export const RadioVolume = (): JSX.Element => (
  <VolumeControl
    volume={useRadio((s) => s.volume)}
    muted={useRadio((s) => s.muted)}
    setVolume={useRadio.getState().setVolume}
    toggleMuted={useRadio.getState().toggleMuted}
  />
)
