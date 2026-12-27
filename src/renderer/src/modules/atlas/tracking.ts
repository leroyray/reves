import { eciToEcf, gstime, propagate } from 'satellite.js'
import type { Flight } from '@shared/atlas'
import { angle, toVec, type LatLon, type Vec } from '@/modules/radio/globeDrawing'
import type { Sat } from './atlasStore'

/** Where moving things are right now */

const EARTH_KM = 6371
const RAD = Math.PI / 180

export interface Spot {
  at: Vec
  /** Kilometres above the ground */
  height: number
}
export function satelliteAt(sat: Sat, time: Date, spin = gstime(time)): Spot | null {
  const eci = propagate(sat.rec, time)?.position
  if (!eci || typeof eci === 'boolean' || !Number.isFinite(eci.x)) return null
  const p = eciToEcf(eci, spin)
  const far = Math.hypot(p.x, p.y, p.z)
  return { at: [p.x / far, p.y / far, p.z / far], height: far - EARTH_KM }
}
export const lifted = ({ at, height }: Spot): Vec => at.map((v) => v * (1 + height / EARTH_KM)) as Vec

/** The whole orbit, as it lies around the Earth at this moment */
export function orbitOf(sat: Sat, now: Date): Vec[] {
  const minutes = (2 * Math.PI) / sat.rec.no
  const spin = gstime(now)
  return Array.from({ length: 121 }, (_, i) => satelliteAt(sat, new Date(now.getTime() + (i / 120) * minutes * 60_000), spin)).flatMap((s) => (s ? [lifted(s)] : []))
}
export function speedOf(sat: Sat, now: Date): number {
  const v = propagate(sat.rec, now)?.velocity
  return v && typeof v !== 'boolean' ? Math.hypot(v.x, v.y, v.z) * 3600 : 0
}

/** The next time it stands well above the horizon here, or null within a day */
export function nextPass(sat: Sat, here: LatLon, from: number): number | null {
  const place = toVec(here)
  for (let t = from; t < from + 86_400_000; t += 30_000) {
    const s = satelliteAt(sat, new Date(t))
    if (!s) return null
    // Seen from the ground, 10 degrees up
    const limit = Math.acos(Math.cos(10 * RAD) / (1 + s.height / EARTH_KM)) - 10 * RAD
    if (angle(place, s.at) < limit) return t
  }
  return null
}

/** Planes are looked up only now and then. Between that, they go on as they were going. */
interface Course {
  from: Vec
  ahead: Vec
  /** Radians a millisecond */
  pace: number
  time: number
}
const courses = new WeakMap<Flight, Course>()
function courseOf(f: Flight): Course {
  let c = courses.get(f)
  if (!c) {
    const [lat, lon, turn] = [f.lat * RAD, f.lon * RAD, f.heading * RAD]
    const north: Vec = [-Math.sin(lat) * Math.cos(lon), -Math.sin(lat) * Math.sin(lon), Math.cos(lat)]
    const east: Vec = [-Math.sin(lon), Math.cos(lon), 0]
    c = { from: toVec(f), ahead: north.map((n, i) => n * Math.cos(turn) + east[i] * Math.sin(turn)) as Vec, pace: f.speed / EARTH_KM / 1e6, time: f.time }
    courses.set(f, c)
  }
  return c
}
/** `back` is how far behind it to look, in radians */
export function flightAt(f: Flight, now: number, back = 0): Vec {
  const c = courseOf(f)
  const w = c.pace * Math.min(30 * 60_000, Math.max(0, now - c.time)) - back
  const [p, q] = [Math.cos(w), Math.sin(w)]
  return [c.from[0] * p + c.ahead[0] * q, c.from[1] * p + c.ahead[1] * q, c.from[2] * p + c.ahead[2] * q]
}
