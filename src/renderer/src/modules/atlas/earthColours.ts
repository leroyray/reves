import type { EarthColours } from '@/modules/radio/asciiEarth'

/** A colour part of the way from one #rrggbb to another */
export const mix = (a: string, b: string, share: number): string => {
  const [p, q] = [a, b].map((c) => [1, 3, 5].map((i) => parseInt(c.trim().slice(i, i + 2), 16)))
  return `#${p.map((v, i) => Math.round(v + (q[i] - v) * share).toString(16).padStart(2, '0')).join('')}`
}

/** The colours of the Atlas globe in characters */
export const earthColours = (accent: string, text: string, cyber: boolean): EarthColours =>
  cyber
    ? { sea: '#5b45d6', land: '#b06cff', desert: '#e08cf5', ice: '#eadfff', city: '#ff9ad5', air: '#a970ff', text }
    : { sea: accent, land: mix(accent, text, 0.35), desert: mix(accent, text, 0.6), ice: mix(accent, text, 0.85), city: text, air: accent, text }
