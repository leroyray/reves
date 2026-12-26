/** One line of a tracklist table in a note */
export interface TracklistRow {
  title: string
  artist: string
  /** Seconds into the recording. Only set when every row has a rising timestamp. */
  start?: number
  /** The note of the song with this title, when there is one */
  notePath?: string
}

/** A note that can be played: it embeds audio, or lists songs that have their own notes. */
export interface SongNote {
  path: string
  stem: string
  /** Absolute paths of the embedded audio files, in order */
  audio: string[]
  /** Absolute path or https address of the cover */
  cover: string | null
  artist: string
  genre: string
  language: string
  tracklist: TracklistRow[]
  /** Notes with audio that this note names in its tracklist or links to. Only filled without own audio. */
  songs: string[]
}
