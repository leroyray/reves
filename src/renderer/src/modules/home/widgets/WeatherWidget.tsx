import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Cloud, CloudFog, CloudLightning, CloudMoon, CloudRain, CloudSnow, CloudSun, Droplets, Eye, Gauge,
  Leaf, MapPin, Maximize2, Moon, RefreshCw, Sun, SunMedium, Sunrise, Wind
} from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { useCyber } from '@/theme/cyber'
import { CanvasFilter } from '@/theme/FilteredImage'
import { isRain, isSnow, moonPhaseAt, startSky, type SkyState } from '../skyScene'
import { formatTime } from '../time'
import { Field, IconButton, Modal } from '../ui'
import {
  airLabel, compass, describe, deviceLocation, fetchWeather, searchCities, sunProgress,
  type Place, type Weather, type WeatherConfig, type WeatherPoint
} from '../weatherApi'

const degrees = (c: number, unit: 'C' | 'F' = 'C'): string => {
  const v = Math.round(unit === 'F' ? c * 1.8 + 32 : c)
  return `${v > 0 ? '+' : ''}${v}°`
}
const WIND = { 'm/s': 1, 'km/h': 3.6, mph: 2.23694 }

export function Sky({ sky }: { sky: SkyState }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const cyber = useCyber()
  const { code, isDay, progress, cloudCover, wind, moonPhase } = sky
  useEffect(
    () => (ref.current ? startSky(ref.current, { code, isDay, progress, cloudCover, wind, moonPhase }) : undefined),
    [code, isDay, progress, cloudCover, wind, moonPhase]
  )
  return (
    <>
      <canvas ref={ref} className="hm-sky" aria-hidden="true" data-sky={isDay ? 'day' : 'night'} data-code={code} />
      {cyber && <CanvasFilter source={ref} cell={8} />}
    </>
  )
}

function WeatherIcon({ code, isDay }: { code: number; isDay: boolean }): JSX.Element {
  if (code <= 1) return isDay ? <Sun /> : <Moon />
  if (code === 2) return isDay ? <CloudSun /> : <CloudMoon />
  if (code === 3) return <Cloud />
  if (code >= 95) return <CloudLightning />
  if (isSnow(code)) return <CloudSnow />
  if (isRain(code)) return <CloudRain />
  return <CloudFog />
}

function Hourly({
  points, selected, onSelect, weather, config
}: {
  points: WeatherPoint[]
  selected: number
  onSelect: (i: number) => void
  weather: Weather
  config: WeatherConfig
}): JSX.Element {
  const clock24h = useAppStore((s) => s.config.settings.clock24h)
  const temps = points.map((p) => p.temp)
  const min = Math.min(...temps)
  const range = Math.max(1, Math.max(...temps) - min)
  const step = 54
  const line = points.map((p, i) => `${i * step + step / 2},${30 - ((p.temp - min) / range) * 22}`).join(' ')
  return (
    <section className="hm-tile hm-hourly">
      <h4>Hourly forecast</h4>
      <div className="hm-hours">
        <svg width={points.length * step} height="36" aria-hidden="true">
          <polyline points={line} />
        </svg>
        <div className="hm-hours-row">
          {points.map((p, i) => (
            <button key={p.time} type="button" aria-pressed={i === selected} onClick={() => onSelect(i)}
              title={`${describe(p.code)}, ${p.rainChance}% chance of rain`}>
              <span>{i === 0 ? 'Now' : formatTime(new Date(p.time), clock24h, { timeZone: weather.timeZone }).replace(':00 ', ' ')}</span>
              <WeatherIcon code={p.code} isDay={p.isDay} />
              <b>{degrees(p.temp, config.tempUnit)}</b>
            </button>
          ))}
        </div>
      </div>
    </section>
  )
}

function WeatherReport({
  weather, config, placeName, onRefresh, busy, onExpand
}: {
  weather: Weather
  config: WeatherConfig
  placeName: string
  onRefresh: () => void
  busy: boolean
  onExpand?: () => void
}): JSX.Element {
  const clock24h = useAppStore((s) => s.config.settings.clock24h)
  const [selected, setSelected] = useState(0)
  const points = [weather.now, ...weather.hours]
  const p = points[selected] ?? weather.now
  const at = selected === 0 ? Math.max(Date.now(), weather.now.time) : p.time
  const sun = sunProgress(weather, at)
  const windUnit = config.windUnit ?? 'm/s'
  const speed = (v: number): string => (v * WIND[windUnit]).toFixed(windUnit === 'm/s' ? 1 : 0)
  const pressure = config.pressureUnit === 'hPa' ? Math.round(p.pressure) : Math.round(p.pressure * 0.750062)
  const time = (t: number): string => formatTime(new Date(t), clock24h, { timeZone: weather.timeZone })
  const today = weather.suns[1] ?? weather.suns[0]
  const dayName = new Date(at).toLocaleDateString('en-US', { weekday: 'long', timeZone: weather.timeZone })
  const isToday = dayName === new Date().toLocaleDateString('en-US', { weekday: 'long', timeZone: weather.timeZone })
  const arc = sun.isDay ? sun.progress : 0

  return (
    <div className="hm-weather">
      <div className="hm-hero">
        {/* Rounded so the sky is not redrawn from scratch every minute */}
        <Sky sky={{
          code: p.code, isDay: sun.isDay, progress: Math.round(sun.progress * 100) / 100,
          cloudCover: p.cloudCover, wind: Math.round(p.wind), moonPhase: Math.round(moonPhaseAt(new Date(at)) * 50) / 50
        }} />
        <div className="hm-hero-top">
          <span className="hm-place"><MapPin /> <span>{placeName}</span></span>
          <span className="hm-hero-tools">
            <IconButton label="Refresh weather" onClick={onRefresh} className={busy ? 'hm-spin' : ''}><RefreshCw /></IconButton>
            {onExpand && <IconButton label="Open full weather report" onClick={onExpand}><Maximize2 /></IconButton>}
          </span>
        </div>
        <div className="hm-temp">{degrees(p.temp, config.tempUnit)}</div>
        <div className="hm-cond">{describe(p.code)}</div>
        <div className="hm-feels">
          Feels like {degrees(p.feels, config.tempUnit)} · ↑{degrees(weather.high, config.tempUnit)} ↓{degrees(weather.low, config.tempUnit)}
        </div>
        <span className="hm-pill">{isToday ? 'Today' : dayName} · {time(at)}</span>
      </div>

      <Hourly points={points} selected={selected} onSelect={setSelected} weather={weather} config={config} />

      <div className="hm-tiles">
        <section className="hm-tile"><h4><Wind /> Wind</h4>
          <p><b>{speed(p.wind)}</b> {windUnit}</p>
          <small>{compass(p.windDirection)} · gusts {speed(p.gusts)}</small></section>
        <section className="hm-tile"><h4><Droplets /> Humidity</h4>
          <p><b>{Math.round(p.humidity)}</b>%</p>
          <small>Rain chance {p.rainChance}%</small></section>
        <section className="hm-tile"><h4><Gauge /> Pressure</h4>
          <p><b>{pressure}</b> {config.pressureUnit ?? 'mmHg'}</p></section>
        <section className="hm-tile"><h4><Eye /> Visibility</h4>
          <p><b>{(p.visibility / 1000).toFixed(p.visibility < 10_000 ? 1 : 0)}</b> km</p></section>
        <section className="hm-tile"><h4><SunMedium /> UV index</h4>
          <p><b>{Math.round(p.uv)}</b> {p.uv < 3 ? 'Low' : p.uv < 6 ? 'Moderate' : p.uv < 8 ? 'High' : 'Very high'}</p>
          <div className="hm-scale hm-scale-uv"><i style={{ left: `${Math.min(100, (p.uv / 11) * 100)}%` }} /></div></section>
        <section className="hm-tile"><h4><Sunrise /> Sun</h4>
          <svg viewBox="0 0 100 40" className="hm-arc" aria-hidden="true">
            <path d="M6 36 A44 34 0 0 1 94 36" />
            {sun.isDay && <circle cx={50 - 44 * Math.cos(Math.PI * arc)} cy={36 - 34 * Math.sin(Math.PI * arc)} r="4" />}
          </svg>
          <small className="hm-between"><span>↑ {time(today.rise)}</span><span>↓ {time(today.set)}</span></small></section>
        {weather.air && (
          <section className="hm-tile hm-tile-wide"><h4><Leaf /> Air quality</h4>
            <p><b>{Math.round(weather.air.aqi)}</b> {airLabel(weather.air.aqi)}</p>
            <div className="hm-scale hm-scale-air"><i style={{ left: `${Math.min(100, weather.air.aqi / 3)}%` }} /></div>
            <small>PM2.5 {weather.air.pm25.toFixed(1)} · PM10 {weather.air.pm10.toFixed(1)} µg/m³</small></section>
        )}
      </div>
      <small className="hm-credit">Weather data by Open-Meteo.com</small>
    </div>
  )
}

export function WeatherWidget({ config, onSettings }: { config: WeatherConfig; onSettings: () => void }): JSX.Element {
  const [weather, setWeather] = useState<Weather | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const run = useRef(0)
  const useCity = config.mode === 'city' && config.city
  const lat = useCity ? config.city!.lat : null
  const lon = useCity ? config.city!.lon : null

  const load = useCallback(async (force = false) => {
    const id = ++run.current
    setBusy(true)
    try {
      const at = lat !== null && lon !== null ? { lat, lon } : await deviceLocation()
      const result = await fetchWeather(at.lat, at.lon, force)
      if (id !== run.current) return
      setWeather(result)
      setError(null)
    } catch (err) {
      if (id !== run.current) return
      const message = err instanceof Error ? err.message : String(err)
      setError(/fetch|network|timed? ?out/i.test(message) ? 'No connection to the weather service.' : message)
    } finally {
      if (id === run.current) setBusy(false)
    }
  }, [lat, lon])

  useEffect(() => {
    setWeather(null)
    void load()
    const timer = setInterval(() => void load(), 15 * 60_000)
    return () => {
      run.current++
      clearInterval(timer)
    }
  }, [load])

  if (!weather) {
    return (
      <div className="hm-empty" role="status">
        <MapPin />
        <p>{error ?? 'Finding the weather for your location…'}</p>
        {error && (
          <div className="hm-actions-center">
            <button type="button" className="hm-btn" onClick={() => void load(true)}>Try again</button>
            <button type="button" className="hm-btn" onClick={onSettings}>Choose a city</button>
            {/location/i.test(error) && (
              <button type="button" className="hm-btn" onClick={() => void window.reves.device.openLocationSettings()}>
                Windows location settings
              </button>
            )}
          </div>
        )}
      </div>
    )
  }
  const placeName = useCity ? config.city!.name : config.placeName || 'Current location'
  const report = { weather, config, placeName, busy, onRefresh: () => void load(true) }
  return (
    <>
      {error && <p className="hm-stale" role="status">{error} Showing the last forecast.</p>}
      <WeatherReport {...report} onExpand={() => setOpen(true)} />
      {open && (
        <Modal title={`Weather · ${placeName}`} onClose={() => setOpen(false)} wide>
          <WeatherReport {...report} />
        </Modal>
      )}
    </>
  )
}

export function WeatherSettings({ config, onChange }: {
  config: WeatherConfig
  onChange: (patch: Partial<WeatherConfig>) => void
}): JSX.Element {
  const [query, setQuery] = useState('')
  const [found, setFound] = useState<(Place & { detail: string })[] | null>(null)
  const [error, setError] = useState('')
  const mode = config.mode ?? 'device'
  const find = async (): Promise<void> => {
    if (!query.trim()) return
    try {
      setError('')
      setFound(await searchCities(query.trim()))
    } catch {
      setError('Cities could not be searched. Check your connection.')
    }
  }
  return (
    <>
      <Field label="Location">
        <select className="hm-input" value={mode} onChange={(e) => onChange({ mode: e.target.value as 'device' | 'city' })}>
          <option value="device">This device's location</option>
          <option value="city">A city I choose</option>
        </select>
      </Field>
      {mode === 'device' ? (
        <>
          <Field label="Name to show">
            <input className="hm-input" placeholder="Current location" value={config.placeName ?? ''}
              onChange={(e) => onChange({ placeName: e.target.value })} />
          </Field>
          <p className="hm-hint">Windows supplies the location. It is rounded to about 1 km and sent only to Open-Meteo to get the forecast.</p>
        </>
      ) : (
        <div className="hm-field">
          <span>City{config.city ? `: ${config.city.name}` : ''}</span>
          <form className="hm-row" onSubmit={(e) => { e.preventDefault(); void find() }}>
            <input className="hm-input" aria-label="City name" placeholder="Search for a city" value={query}
              onChange={(e) => setQuery(e.target.value)} />
            <button type="submit" className="hm-btn">Search</button>
          </form>
          {error && <p className="hm-hint">{error}</p>}
          {found?.length === 0 && <p className="hm-hint">No city found.</p>}
          {found?.map((c) => (
            <button key={`${c.lat},${c.lon}`} type="button" className="hm-option"
              onClick={() => { onChange({ city: { name: c.name, lat: c.lat, lon: c.lon } }); setFound(null); setQuery('') }}>
              {c.name} <small>{c.detail}</small>
            </button>
          ))}
        </div>
      )}
      <div className="hm-row">
        <Field label="Temperature">
          <select className="hm-input" value={config.tempUnit ?? 'C'} onChange={(e) => onChange({ tempUnit: e.target.value as 'C' | 'F' })}>
            <option value="C">°C</option><option value="F">°F</option>
          </select>
        </Field>
        <Field label="Wind">
          <select className="hm-input" value={config.windUnit ?? 'm/s'} onChange={(e) => onChange({ windUnit: e.target.value as WeatherConfig['windUnit'] })}>
            {Object.keys(WIND).map((u) => <option key={u}>{u}</option>)}
          </select>
        </Field>
        <Field label="Pressure">
          <select className="hm-input" value={config.pressureUnit ?? 'mmHg'} onChange={(e) => onChange({ pressureUnit: e.target.value as WeatherConfig['pressureUnit'] })}>
            <option>mmHg</option><option>hPa</option>
          </select>
        </Field>
      </div>
    </>
  )
}
