import { useEffect, useRef, useState, type MutableRefObject } from 'react'
import * as maplibre from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useAccent } from '@/theme/cyber'
import { useAppStore } from '@/store/useAppStore'
import type { GlobeControls } from './AtlasGlobe'
import { ask, openCity, useAtlas } from './atlasStore'
import { loadFineMap, shapeAt, zoomFor } from './geo'
import { mapStyle, PLACE_LAYERS, type Imagery } from './mapStyle'

maplibre.setWorkerUrl(workerUrl)

/** Esri's pictures are fetched by the main process, so that the key never reaches this window */
maplibre.addProtocol('reves-esri', async ({ url }) => {
  const [z, x, y] = url.slice('reves-esri://'.length).split('/').map(Number)
  const { data } = await ask({ kind: 'tile', z, x, y })
  return { data }
})

/** Where the map was left, for the next time it is shown */
let left: { center: [number, number]; zoom: number } = { center: [10, 30], zoom: 2 }

const colour = (element: Element, name: string, instead: string): string => {
  const value = getComputedStyle(element).getPropertyValue(name).trim()
  return /^#[0-9a-f]{6}$/i.test(value) ? value : instead
}

export function AtlasMap({ controls }: { controls: MutableRefObject<GlobeControls | null> }): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const map = useRef<maplibre.Map | null>(null)
  const borders = useAtlas((s) => s.borders)
  const satellite = useAtlas((s) => s.imagery === 'satellite')
  const hasKey = useAtlas((s) => s.keys.esri)
  const country = useAtlas((s) => s.country)
  const city = useAtlas((s) => s.city)
  const theme = useAppStore((s) => `${s.config.settings.theme}${s.config.settings.uiTheme}`)
  const accent = useAccent()
  const [problem, setProblem] = useState('')
  const [detailed, setDetailed] = useState(false)
  // The theme's colours change on the page a moment after the setting does
  const [painted, setPainted] = useState(0)
  // Esri's refusal. The free pictures are shown until the key is changed.
  const [refused, setRefused] = useState('')
  useEffect(() => setRefused(''), [hasKey])
  const imagery: Imagery = !satellite ? 'map' : hasKey && !refused ? 'esri' : 'sentinel'

  useEffect(() => {
    void loadFineMap().then(() => setDetailed(true))
    const watch = new MutationObserver(() => setPainted((n) => n + 1))
    watch.observe(document.documentElement, { attributes: true })
    return () => watch.disconnect()
  }, [])

  useEffect(() => {
    const m = new maplibre.Map({ container: box.current!, ...left, maxZoom: 18, attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false })
    m.touchZoomRotate.disableRotation()
    m.keyboard.disableRotation()
    m.addControl(new maplibre.AttributionControl({ compact: false }), 'bottom-left')
    map.current = m

    const placeAt = (point: maplibre.Point): maplibre.MapGeoJSONFeature | undefined => {
      const layers = PLACE_LAYERS.filter((id) => m.getLayer(id))
      return m.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers })[0]
    }
    m.on('click', ({ point }) => {
      const found = placeAt(point)
      if (!found || found.geometry.type !== 'Point') return
      const [lon, lat] = found.geometry.coordinates
      const name = String(found.properties.name_en ?? found.properties['name:latin'] ?? found.properties.name)
      openCity({ name, lat, lon, country: shapeAt({ lat, lon }, useAtlas.getState().borders)?.country?.code ?? '' })
    })
    m.on('mousemove', ({ point }) => {
      m.getCanvas().style.cursor = placeAt(point) ? 'pointer' : ''
    })
    m.on('moveend', () => {
      left = { center: m.getCenter().toArray(), zoom: m.getZoom() }
    })
    m.on('error', ({ error }) => {
      if (/Esri/.test(error?.message ?? '')) setRefused('Esri did not send its pictures, so these are Sentinel-2. Check your Esri key in Settings.')
      else setProblem('Some of the map could not be loaded. Check your internet connection.')
    })
    m.on('data', (e) => {
      if (e.dataType === 'source' && 'tile' in e && e.tile) setProblem('')
    })

    controls.current = {
      show: (at, zoom) => m.flyTo({ center: [at.lon, at.lat], zoom: Math.min(12, (zoom ?? 9) + 2) }),
      zoomBy: (factor) => m.zoomTo(m.getZoom() + Math.log2(factor)),
      reset: () => m.flyTo({ center: [10, 30], zoom: 2 }),
      recentre: () => {}
    }
    const resized = new ResizeObserver(() => m.resize())
    resized.observe(box.current!)
    return () => {
      resized.disconnect()
      controls.current = null
      map.current = null
      m.remove()
    }
  }, [controls])

  useEffect(() => {
    const at = box.current!
    const colours = {
      ground: colour(at, '--bg-surface', '#111215'),
      panel: colour(at, '--bg-elevated', '#1c1e24'),
      text: colour(at, '--fg-primary', '#eceef2'),
      muted: colour(at, '--fg-muted', '#7b8291'),
      accent: /^#[0-9a-f]{6}$/i.test(accent) ? accent : '#7c8cf5'
    }
    setProblem('')
    // Replaced whole: changing it piece by piece can leave the last look's colours behind
    map.current?.setStyle(mapStyle(colours, imagery, borders), { diff: false })
  }, [imagery, borders, theme, accent, painted, detailed])

  // Going to what was picked elsewhere, such as in the search
  useEffect(() => {
    if (country) map.current?.flyTo({ center: [country.lon, country.lat], zoom: Math.log2(zoomFor(country)) + 2.5, padding: { right: 360, top: 0, bottom: 0, left: 0 } })
  }, [country])
  useEffect(() => {
    const m = map.current
    if (!m || !city) return
    const marker = new maplibre.Marker({ color: accent }).setLngLat([city.lon, city.lat]).addTo(m)
    // Only moved when it would be off the picture or under the panel
    const { x, y } = m.project([city.lon, city.lat])
    const { clientWidth, clientHeight } = m.getContainer()
    if (x < 0 || y < 0 || x > clientWidth - 390 || y > clientHeight) m.easeTo({ center: [city.lon, city.lat], offset: [-185, 0] })
    return () => {
      marker.remove()
    }
  }, [city, accent])

  return (
    <>
      <div
        ref={box}
        className="at-map"
        aria-label="Map of roads and cities"
        onClickCapture={(e) => {
          const link = (e.target as Element).closest('a')
          if (!link) return
          e.preventDefault()
          useAppStore.getState().openWeb(link.href)
        }}
      />
      {(problem || (satellite && refused)) && <p className="at-float at-area" role="status">{problem || refused}</p>}
    </>
  )
}
