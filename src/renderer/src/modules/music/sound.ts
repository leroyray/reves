import { create } from 'zustand'

/** The music player and the radio share the speakers: one plays at a time, and media keys go to it. */
export interface SoundOwner {
  id: 'music' | 'radio'
  play: () => void
  pause: () => void
  next: () => void
  previous: () => void
  seek?: (seconds: number) => void
}

const KEY = 'reves-last-sound'

/** Whichever was used last is the one shown in the sidebar */
export const useSound = create<{ last: SoundOwner['id'] }>(() => ({
  last: localStorage.getItem(KEY) === 'radio' ? 'radio' : 'music'
}))

let owner: SoundOwner | null = null

export function showInSidebar(id: SoundOwner['id']): void {
  localStorage.setItem(KEY, id)
  useSound.setState({ last: id })
}

/** Called when a player starts: silences everything else. */
export function takeOver(next: SoundOwner): void {
  if (owner !== next) owner?.pause()
  owner = next
  showInSidebar(next.id)
  document.querySelectorAll<HTMLMediaElement>('audio, video').forEach((m) => m.pause())
  const media = navigator.mediaSession
  media.setActionHandler('play', next.play)
  media.setActionHandler('pause', next.pause)
  media.setActionHandler('nexttrack', next.next)
  media.setActionHandler('previoustrack', next.previous)
  media.setActionHandler('seekto', next.seek ? (d) => d.seekTime !== undefined && next.seek!(d.seekTime) : null)
}

/** Another sound was started: the music or radio makes room */
export const giveWay = (): void => owner?.pause()

// A video or other sound was started in the page
document.addEventListener('play', giveWay, true)

/** What a waveform needs to know about the player it draws */
export interface SoundSource {
  usePlaying: () => boolean
  state: () => { playing: boolean; volume: number; muted: boolean }
  analyser: () => AnalyserNode | null
}

let context: AudioContext | null = null

/**
 * Sends the sound through an analyser for the spectrum. Until the audio system is running, the
 * sound keeps playing directly: sound sent to a sleeping one would not be heard.
 */
export function createTap(audio: HTMLAudioElement): { connect: () => Promise<void>; analyser: () => AnalyserNode | null } {
  let analyser: AnalyserNode | null = null
  return {
    analyser: () => analyser,
    connect: async () => {
      try {
        context ??= new AudioContext()
        if (context.state !== 'running') await context.resume()
        if (analyser) return
        analyser = context.createAnalyser()
        analyser.fftSize = 8192
        analyser.smoothingTimeConstant = 0 // The spectrum does its own smoothing
        context.createMediaElementSource(audio).connect(analyser).connect(context.destination)
      } catch {
        // No spectrum, but the sound plays on
      }
    }
  }
}
