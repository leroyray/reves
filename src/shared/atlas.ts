/** What the Atlas page asks the main process for. All of it comes from public sources. */

export interface Figure {
  value: number
  year: string
}
export interface CountryFacts {
  population: Figure | null
  /** In US dollars */
  gdp: Figure | null
  /** Intentional homicides per 100,000 people */
  homicides: Figure | null
  largestCity: string
  languages: string
  religions: string
  government: string
  /** For places the World Bank has no figures for */
  populationText: string
  gdpText: string
}

export interface ArticleSection {
  title: string
  /** 2 for a main section, more for the parts inside it. The introduction has 2 and no title. */
  level: number
  text: string
  images: Array<{ src: string; caption: string }>
}
export interface Article {
  title: string
  url: string
  sections: ArticleSection[]
}

/** The Wikipedia article about a city, and what its panel shows of it */
export interface CityArticle {
  title: string
  description: string
  summary: string
  image: string
}

export type EventKind = 'earthquake' | 'wildfire' | 'storm' | 'volcano' | 'ice' | 'other'
export interface AtlasEvent {
  id: string
  kind: EventKind
  title: string
  lat: number
  lon: number
  time: number
  detail: string
  url: string
}
export interface Flight {
  id: string
  name: string
  country: string
  lat: number
  lon: number
  /** Metres, metres a second, degrees from north */
  height: number
  speed: number
  heading: number
  /** When it was there, in ms */
  time: number
}
export interface Ship {
  id: string
  name: string
  lat: number
  lon: number
  /** Knots */
  speed: number
  heading: number
  time: number
}
/** Orbit data as CelesTrak publishes it */
export type OrbitData = Record<string, string | number> & { OBJECT_NAME: string; NORAD_CAT_ID: number; EPOCH: string }

export interface AtlasAnswers {
  /** A picture of the Earth: all of it, or the part inside [south, west, north, east] */
  picture: ArrayBuffer
  facts: CountryFacts
  article: Article
  /** For each point: temperature in °C, weather code, and 1 by day */
  weather: Array<[number, number, number]>
  satellites: OrbitData[]
  events: AtlasEvent[]
  flights: Flight[]
  /** Where a flight has been: lat, lon */
  track: Track
  ships: Ship[]
  keys: { ships: boolean; flights: boolean; esri: boolean }
  city: CityArticle
  /** One square of Esri's satellite pictures */
  tile: ArrayBuffer
}
/** The way a plane has come so far */
export interface Track {
  points: Array<[lat: number, lon: number]>
  /** The log starts at or near the ground, so the first point is where it took off */
  departed: boolean
}

export type AtlasRequest =
  | { kind: 'picture'; area?: [number, number, number, number] }
  | { kind: 'facts'; iso3: string; factbook: string | null }
  | { kind: 'article'; title: string }
  | { kind: 'city'; name: string; lat: number; lon: number }
  | { kind: 'tile'; z: number; x: number; y: number }
  | { kind: 'weather'; points: Array<[number, number]> }
  | { kind: 'track'; id: string }
  | { kind: 'satellites' }
  | { kind: 'events' }
  | { kind: 'flights' }
  | { kind: 'ships' }
  | { kind: 'keys' }

/** `at` is when the data was fetched. `old` means that newer data could not be fetched. */
export interface AtlasAnswer<T> {
  data: T
  at: number
  old: boolean
}

export interface AtlasKeys {
  /** aisstream.io */
  ships?: string
  /** An API client of opensky-network.org */
  flightsId?: string
  flightsSecret?: string
  /** An access token of ArcGIS Location Platform */
  esri?: string
}
