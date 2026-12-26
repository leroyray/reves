import { useEffect, useState } from 'react'
import { Music, Pause, Play, Repeat, Repeat1, Shuffle, SkipBack, SkipForward, Volume2, VolumeX, type LucideIcon } from 'lucide-react'
import { toFileUrl } from '@/modules/editor/fileUrl'
import { usePlayer, type Track } from './playerStore'
import { formatDuration } from './time'
import './music.css'

export const useCurrentTrack = (): Track | undefined => usePlayer((s) => s.queue[s.index])

/** The cover, or a plain note symbol when there is none */
export function Cover({ src, className = '', icon: Icon = Music }: { src: string | null; className?: string; icon?: LucideIcon }): JSX.Element {
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [src])
  return (
    <span className={`mu-cover ${className}`}>
      {src && !failed ? (
        <img
          src={/^https:/i.test(src) ? src : toFileUrl(src)}
          alt=""
          loading="lazy"
          draggable={false}
          onError={() => setFailed(true)}
        />
      ) : (
        <Icon aria-hidden="true" />
      )}
    </span>
  )
}

export function SeekBar(): JSX.Element {
  const time = usePlayer((s) => s.time)
  const duration = usePlayer((s) => s.duration)
  return (
    <div className="mu-seek">
      <time>{formatDuration(time)}</time>
      <input
        type="range"
        className="mu-range"
        aria-label="Position"
        aria-valuetext={`${formatDuration(time)} of ${formatDuration(duration)}`}
        min={0}
        max={Math.max(1, Math.floor(duration))}
        value={Math.floor(time)}
        onChange={(e) => usePlayer.getState().seek(Number(e.target.value))}
        style={{ '--fill': `${duration ? (time / duration) * 100 : 0}%` } as React.CSSProperties}
      />
      <time>{formatDuration(duration)}</time>
    </div>
  )
}

export function Transport({ full = false }: { full?: boolean }): JSX.Element {
  const playing = usePlayer((s) => s.playing)
  const shuffle = usePlayer((s) => s.ordered !== null)
  const repeat = usePlayer((s) => s.repeat)
  const player = usePlayer.getState()
  const repeatLabel = { off: 'Repeat: off', all: 'Repeat: whole list', one: 'Repeat: this song' }[repeat]
  return (
    <div className="mu-transport">
      {full && (
        <button type="button" aria-label="Shuffle" title="Shuffle" aria-pressed={shuffle} onClick={player.toggleShuffle}>
          <Shuffle />
        </button>
      )}
      <button type="button" aria-label="Previous" title="Previous" onClick={player.previous}>
        <SkipBack />
      </button>
      <button
        type="button"
        className="mu-main"
        aria-label={playing ? 'Pause' : 'Play'}
        title={playing ? 'Pause' : 'Play'}
        onClick={player.toggle}
      >
        {playing ? <Pause /> : <Play />}
      </button>
      <button type="button" aria-label="Next" title="Next" onClick={player.next}>
        <SkipForward />
      </button>
      {full && (
        <button type="button" aria-label={repeatLabel} title={repeatLabel} aria-pressed={repeat !== 'off'} onClick={player.cycleRepeat}>
          {repeat === 'one' ? <Repeat1 /> : <Repeat />}
        </button>
      )}
    </div>
  )
}

export const Volume = (): JSX.Element => (
  <VolumeControl
    volume={usePlayer((s) => s.volume)}
    muted={usePlayer((s) => s.muted)}
    setVolume={usePlayer.getState().setVolume}
    toggleMuted={usePlayer.getState().toggleMuted}
  />
)

interface VolumeProps {
  volume: number
  muted: boolean
  setVolume: (volume: number) => void
  toggleMuted: () => void
}

export function VolumeControl({ volume, muted, setVolume, toggleMuted }: VolumeProps): JSX.Element {
  const shown = muted ? 0 : volume
  return (
    <div className="mu-volume">
      <button
        type="button"
        className="mu-icon"
        aria-label={muted ? 'Unmute' : 'Mute'}
        title={muted ? 'Unmute' : 'Mute'}
        onClick={toggleMuted}
      >
        {shown === 0 ? <VolumeX /> : <Volume2 />}
      </button>
      <input
        type="range"
        className="mu-range"
        aria-label="Volume"
        min={0}
        max={1}
        step={0.02}
        value={shown}
        onChange={(e) => setVolume(Number(e.target.value))}
        style={{ '--fill': `${shown * 100}%` } as React.CSSProperties}
      />
    </div>
  )
}
