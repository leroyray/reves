export interface Station {
  id: string
  name: string
  url: string
  homepage: string
  /** https address of the logo, or empty */
  logo: string
  tags: string[]
  /** Two-letter country code, or empty */
  country: string
  region: string
  codec: string
  bitrate: number
  /** Only when the station says where it is */
  lat: number | null
  lon: number | null
}

export interface RadioPlace {
  name: string
  lat: number
  lon: number
}

/** Saved for the whole app, not per workspace */
export interface RadioData {
  favorites: Station[]
  added: Station[]
  layout: 'default' | 'globe'
  /** How the globe is drawn */
  globeStyle: 'lines' | 'ascii'
  volume: number
  muted: boolean
  last: Station | null
  /** A chosen city, used on the globe instead of the device's own location */
  place: RadioPlace | null
}

export const EMPTY_RADIO: RadioData = {
  favorites: [],
  added: [],
  layout: 'default',
  globeStyle: 'lines',
  volume: 0.8,
  muted: false,
  last: null,
  place: null
}

/** Streams pass through the app, so that http stations play and the waveform can read the sound. */
export const RADIO_HOST = 'radio'
export const radioStreamUrl = (url: string, attempt: number): string =>
  `reves-file://${RADIO_HOST}/?url=${encodeURIComponent(url)}&n=${attempt}`
