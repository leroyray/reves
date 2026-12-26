import { app, net } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { z } from 'zod'
import { EMPTY_RADIO, type RadioData } from '@shared/radio'

const text = z.string().max(2000)
const lat = z.number().min(-90).max(90)
const lon = z.number().min(-180).max(180)
const stationSchema = z.object({
  id: text.min(1),
  name: text.min(1),
  url: text.regex(/^https?:\/\//i),
  homepage: text,
  logo: text,
  tags: z.array(text),
  country: text,
  region: text,
  codec: text,
  bitrate: z.number(),
  lat: lat.nullable(),
  lon: lon.nullable()
})
const dataSchema = z.object({
  favorites: z.array(stationSchema),
  added: z.array(stationSchema),
  layout: z.enum(['default', 'globe']),
  // Missing in files saved before this could be chosen
  globeStyle: z.enum(['lines', 'ascii']).default('lines'),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
  last: stationSchema.nullable(),
  place: z.object({ name: text, lat, lon }).nullable()
})

const file = (): string => path.join(app.getPath('userData'), 'radio.json')

/** A damaged file is set aside, never overwritten. */
export async function loadRadio(): Promise<{ data: RadioData; damaged: boolean }> {
  let raw: string
  try {
    raw = await fs.readFile(file(), 'utf-8')
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { data: EMPTY_RADIO, damaged: false }
    throw err
  }
  try {
    return { data: dataSchema.parse({ ...EMPTY_RADIO, ...JSON.parse(raw) }), damaged: false }
  } catch {
    await fs.rename(file(), `${file()}.damaged-${Date.now()}`)
    return { data: EMPTY_RADIO, damaged: true }
  }
}

// One write at a time, so that two quick saves cannot mix
let writing: Promise<void> = Promise.resolve()
export function saveRadio(input: unknown): Promise<void> {
  const data = dataSchema.parse(input)
  const write = async (): Promise<void> => {
    await fs.writeFile(`${file()}.tmp`, JSON.stringify(data, null, 2), 'utf-8')
    await fs.rename(`${file()}.tmp`, file())
  }
  writing = writing.then(write, write)
  return writing
}

const CONNECT_MS = 12_000
const isPlaylist = (type: string, url: string): boolean =>
  /mpegurl|scpls|pls\+xml|xspf/i.test(type) || (/\.(m3u8?|pls|xspf)$/i.test(new URL(url).pathname) && !/^audio\/(mpeg|aac|ogg)/i.test(type))

/** Passes a station's sound on to the app's own window, and nothing that is not sound. */
export async function serveRadioStream(url: string, depth = 0): Promise<Response> {
  if (!/^https?:\/\//i.test(url) || depth > 3) return new Response('Not a stream', { status: 400 })
  const connection = new AbortController()
  const timer = setTimeout(() => connection.abort(), CONNECT_MS)
  try {
    const res = await net.fetch(url, {
      signal: connection.signal,
      credentials: 'omit',
      headers: { 'User-Agent': 'RadioPlayer/1.0', Accept: '*/*' }
    })
    clearTimeout(timer)
    const type = res.headers.get('content-type') ?? ''
    if (!res.ok || !res.body) {
      connection.abort()
      return new Response('The station did not answer', { status: 502 })
    }
    if (isPlaylist(type, url)) {
      const list = await readStart(res.body)
      connection.abort()
      if (/#EXT-X-/.test(list)) return new Response('HLS is not supported', { status: 415 })
      const next = list.match(/https?:\/\/[^\s"'<>]+/i)?.[0]
      return next ? serveRadioStream(next, depth + 1) : new Response('Empty playlist', { status: 415 })
    }
    if (type && !/^(audio|video)\/|^application\/(ogg|octet-stream)/i.test(type)) {
      connection.abort()
      return new Response('Not a stream', { status: 415 })
    }
    // Hangs up on the station as soon as the player stops listening
    const reader = res.body.getReader()
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        try {
          const { done, value } = await reader.read()
          if (done) controller.close()
          else controller.enqueue(value)
        } catch (err) {
          controller.error(err)
        }
      },
      cancel: () => connection.abort()
    })
    return new Response(body, {
      headers: { 'Content-Type': type || 'audio/mpeg', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' }
    })
  } catch {
    clearTimeout(timer)
    return new Response('The station could not be reached', { status: 504 })
  }
}

async function readStart(body: ReadableStream<Uint8Array>): Promise<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let out = ''
  while (out.length < 65_536) {
    const { done, value } = await reader.read()
    if (done) break
    out += decoder.decode(value, { stream: true })
  }
  return out
}
