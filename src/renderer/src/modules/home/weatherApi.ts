/** Forecasts from Open-Meteo (no account or key). Only coordinates or a city name are sent. */

export interface Place {
  name: string
  lat: number
  lon: number
}

export interface WeatherPoint {
  time: number
  temp: number
  feels: number
  code: number
  isDay: boolean
  humidity: number
  pressure: number
  wind: number
  windDirection: number
  gusts: number
  uv: number
  /** metres */
  visibility: number
  cloudCover: number
  rainChance: number
}

export interface Weather {
  timeZone: string
  now: WeatherPoint
  hours: WeatherPoint[]
  high: number
  low: number
  /** Sunrise and sunset pairs in ms, from yesterday to tomorrow */
  suns: { rise: number; set: number }[]
  air: { aqi: number; pm25: number; pm10: number } | null
}

export interface WeatherConfig {
  mode?: 'device' | 'city'
  city?: Place
  /** Shown instead of "Current location" */
  placeName?: string
  tempUnit?: 'C' | 'F'
  windUnit?: 'm/s' | 'km/h' | 'mph'
  pressureUnit?: 'mmHg' | 'hPa'
}

const FIELDS =
  'temperature_2m,apparent_temperature,weather_code,is_day,relative_humidity_2m,pressure_msl,' +
  'wind_speed_10m,wind_direction_10m,wind_gusts_10m,uv_index,visibility,cloud_cover'

async function getJson(url: string): Promise<any> {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000), credentials: 'omit' })
  if (!res.ok) throw new Error(`The weather service answered with an error (${res.status}).`)
  return res.json()
}

function toPoint(src: Record<string, any>, i?: number): WeatherPoint {
  const get = (key: string): number => Number((i === undefined ? src[key] : src[key]?.[i]) ?? 0)
  return {
    time: get('time') * 1000,
    temp: get('temperature_2m'),
    feels: get('apparent_temperature'),
    code: get('weather_code'),
    isDay: get('is_day') === 1,
    humidity: get('relative_humidity_2m'),
    pressure: get('pressure_msl'),
    wind: get('wind_speed_10m'),
    windDirection: get('wind_direction_10m'),
    gusts: get('wind_gusts_10m'),
    uv: get('uv_index'),
    visibility: get('visibility'),
    cloudCover: get('cloud_cover'),
    rainChance: get('precipitation_probability')
  }
}

const cache = new Map<string, { at: number; weather: Weather }>()
const FRESH_MS = 10 * 60_000

export async function fetchWeather(lat: number, lon: number, force = false): Promise<Weather> {
  const key = `${lat},${lon}`
  const hit = cache.get(key)
  if (hit && !force && Date.now() - hit.at < FRESH_MS) return hit.weather

  const where = `latitude=${lat}&longitude=${lon}&timezone=auto&timeformat=unixtime`
  const [data, air] = await Promise.all([
    getJson(
      `https://api.open-meteo.com/v1/forecast?${where}&current=${FIELDS}` +
        `&hourly=${FIELDS},precipitation_probability&daily=temperature_2m_max,temperature_2m_min,sunrise,sunset` +
        `&wind_speed_unit=ms&past_days=1&forecast_days=2`
    ),
    // Air quality is a bonus: the forecast still shows without it
    getJson(
      `https://air-quality-api.open-meteo.com/v1/air-quality?${where}&current=us_aqi,pm2_5,pm10`
    ).catch(() => null)
  ])

  const now = toPoint(data.current)
  const all: WeatherPoint[] = data.hourly.time.map((_: number, i: number) => toPoint(data.hourly, i))
  const next = all.findIndex((h) => h.time > now.time)
  now.rainChance = all[Math.max(0, next - 1)]?.rainChance ?? 0
  const weather: Weather = {
    timeZone: data.timezone,
    now,
    hours: next < 0 ? [] : all.slice(next, next + 24),
    // Index 0 is yesterday, which is only there for the night before sunrise
    high: data.daily.temperature_2m_max[1],
    low: data.daily.temperature_2m_min[1],
    suns: data.daily.sunrise.map((r: number, i: number) => ({
      rise: r * 1000,
      set: data.daily.sunset[i] * 1000
    })),
    air:
      air?.current?.us_aqi != null
        ? { aqi: air.current.us_aqi, pm25: air.current.pm2_5, pm10: air.current.pm10 }
        : null
  }
  cache.set(key, { at: Date.now(), weather })
  return weather
}

export async function searchCities(name: string): Promise<(Place & { detail: string })[]> {
  const data = await getJson(
    `https://geocoding-api.open-meteo.com/v1/search?count=6&language=en&format=json&name=${encodeURIComponent(name)}`
  )
  return (data.results ?? []).map((r: any) => ({
    name: r.name,
    lat: r.latitude,
    lon: r.longitude,
    detail: [r.admin1, r.country].filter(Boolean).join(', ')
  }))
}

let device: Promise<{ lat: number; lon: number }> | null = null

/** Asks Windows once per launch; a failure is not remembered. */
export function deviceLocation(): Promise<{ lat: number; lon: number }> {
  device ??= window.reves.device.getLocation().then((res) => {
    if (!res.ok || !res.data) throw new Error(res.error ?? 'Your location could not be found.')
    return res.data
  })
  device.catch(() => (device = null))
  return device
}

/** How far through the day (or night) a moment is. */
export function sunProgress(weather: Weather, at: number): { progress: number; isDay: boolean } {
  const { suns } = weather
  for (let i = 0; i < suns.length; i++) {
    const { rise, set } = suns[i]
    if (set > rise && at >= rise && at < set) return { progress: (at - rise) / (set - rise), isDay: true }
    const next = suns[i + 1]?.rise ?? rise + 86_400_000
    if (at >= set && at < next) return { progress: (at - set) / (next - set), isDay: false }
  }
  return { progress: 0.5, isDay: weather.now.isDay }
}

export function describe(code: number): string {
  if (code === 0) return 'Clear sky'
  if (code === 1) return 'Mostly clear'
  if (code === 2) return 'Partly cloudy'
  if (code === 3) return 'Overcast'
  if (code === 45 || code === 48) return 'Fog'
  if (code <= 55) return 'Drizzle'
  if (code <= 57) return 'Freezing drizzle'
  if (code <= 61) return 'Light rain'
  if (code <= 63) return 'Rain'
  if (code <= 65) return 'Heavy rain'
  if (code <= 67) return 'Freezing rain'
  if (code <= 71) return 'Light snow'
  if (code <= 73) return 'Snow'
  if (code <= 75) return 'Heavy snow'
  if (code <= 77) return 'Snow grains'
  if (code <= 82) return 'Rain showers'
  if (code <= 86) return 'Snow showers'
  return 'Thunderstorm'
}

export function airLabel(aqi: number): string {
  if (aqi <= 50) return 'Good'
  if (aqi <= 100) return 'Moderate'
  if (aqi <= 150) return 'Unhealthy for some'
  if (aqi <= 200) return 'Unhealthy'
  if (aqi <= 300) return 'Very unhealthy'
  return 'Hazardous'
}

export const compass = (deg: number): string =>
  ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(deg / 45) % 8]
