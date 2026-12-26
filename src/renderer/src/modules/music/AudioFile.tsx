import { useEffect, useRef } from 'react'
import { createAudioEmbed } from './audioEmbed'

/** An audio file opened from the explorer */
export function AudioFile({ path }: { path: string }): JSX.Element {
  const host = useRef<HTMLDivElement>(null)
  useEffect(() => {
    host.current?.replaceChildren(createAudioEmbed(path, null))
  }, [path])
  return <div ref={host} className="w-full max-w-lg" />
}
