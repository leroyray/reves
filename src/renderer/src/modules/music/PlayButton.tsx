import { Pause, Play } from 'lucide-react'
import { usePlayer, type Entry } from './playerStore'
import './music.css'

/** Plays a note from a base. While it is the current song, it pauses and resumes. */
export function PlayButton({
  entry,
  onPlay,
  className
}: {
  entry: Entry
  onPlay: () => void
  className: string
}): JSX.Element {
  const current = usePlayer((s) => {
    const track = s.queue[s.index]
    return track !== undefined && entry.tracks.some((t) => t.audio === track.audio && t.notePath === track.notePath)
  })
  const playing = usePlayer((s) => s.playing) && current
  const label = `${playing ? 'Pause' : 'Play'} ${entry.song.stem}`
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-current={current}
      onClick={(e) => {
        e.stopPropagation()
        if (current) usePlayer.getState().toggle()
        else onPlay()
      }}
      className={`mu-play ${className}`}
    >
      {playing ? <Pause /> : <Play />}
    </button>
  )
}
