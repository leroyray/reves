import type { Station } from '@shared/radio'

/** Radio Browser: a free, public directory of stations. Any of its servers can answer. */
const SERVERS = ['de1', 'de2', 'fi1', 'at1', 'all'].map((s) => `https://${s}.api.radio-browser.info/json/`)
let server = 0

async function getJson(path: string, signal?: AbortSignal): Promise<any[]> {
  for (let attempt = 0; attempt < SERVERS.length; attempt++) {
    const timeout = AbortSignal.timeout(8000)
    try {
      const res = await fetch(SERVERS[server] + path, { signal: signal ? AbortSignal.any([signal, timeout]) : timeout })
      if (res.ok) return await res.json()
    } catch (err) {
      if (signal?.aborted) throw err
    }
    server = (server + 1) % SERVERS.length
  }
  throw new Error('The station directory could not be reached. Check your connection and try again.')
}

const text = (v: unknown): string => String(v ?? '').trim().slice(0, 500)

function toStation(raw: any): Station | null {
  const url = text(raw.url_resolved || raw.url)
  const name = text(raw.name)
  if (!name || !/^https?:\/\//i.test(url) || raw.hls === 1 || /\.m3u8(\?|$)/i.test(url)) return null
  const lat = raw.geo_lat
  const lon = raw.geo_long
  const placed = typeof lat === 'number' && typeof lon === 'number' && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)
  return {
    id: text(raw.stationuuid),
    name,
    url,
    homepage: /^https?:/i.test(raw.homepage) ? text(raw.homepage) : '',
    logo: /^https:/i.test(raw.favicon) ? text(raw.favicon) : '',
    tags: text(raw.tags).split(',').map((t) => t.trim()).filter(Boolean).slice(0, 5),
    country: text(raw.countrycode).toUpperCase(),
    region: text(raw.state),
    codec: raw.codec === 'UNKNOWN' ? '' : text(raw.codec),
    bitrate: Number(raw.bitrate) || 0,
    lat: placed ? lat : null,
    lon: placed ? lon : null
  }
}

export interface StationQuery {
  name: string
  country: string
  tag: string
}

export const PAGE = 60

/** `more` is false once the directory has no further stations. */
export async function searchStations(
  query: StationQuery,
  options: { offset?: number; limit?: number; signal?: AbortSignal } = {}
): Promise<{ stations: Station[]; more: boolean }> {
  const { offset = 0, limit = PAGE, signal } = options
  const params = new URLSearchParams({
    order: 'clickcount',
    reverse: 'true',
    hidebroken: 'true',
    limit: String(limit),
    offset: String(offset)
  })
  if (query.name) params.set('name', query.name)
  if (query.country) params.set('countrycode', query.country)
  if (query.tag) params.set('tag', query.tag)
  const raw = await getJson(`stations/search?${params}`, signal)
  return { stations: unique(raw.flatMap((r) => toStation(r) ?? [])), more: raw.length === limit }
}

/** The directory lists some stations more than once */
export function unique(stations: Station[]): Station[] {
  const seen = new Set<string>()
  return stations.filter((s) => {
    const fresh = !seen.has(s.id) && !seen.has(s.url)
    seen.add(s.id).add(s.url)
    return fresh
  })
}

let genres: Promise<string[]> | null = null
export function listGenres(): Promise<string[]> {
  genres ??= getJson('tags?order=stationcount&reverse=true&hidebroken=true&limit=120').then((tags) =>
    tags.map((t) => text(t.name)).filter((t) => t.length > 1).sort((a, b) => a.localeCompare(b))
  )
  genres.catch(() => (genres = null))
  return genres
}
