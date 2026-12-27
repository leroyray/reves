/**
 * Makes both maps of the Atlas from Natural Earth's data (public domain):
 *   near-map.json  the detailed map, with outlines of disputed areas and what each border setting draws
 *   far-map.json   the same with fewer points, so that both always agree on where a border is
 * Run it again after updating world-atlas:
 *   node scripts/make-atlas-maps.mjs <ne_50m_admin_0_breakaway_disputed_areas.geojson> <ne_10m_admin_0_disputed_areas.geojson>
 * Both files are in github.com/nvkelso/natural-earth-vector, in the folder geojson.
 */
import fs from 'fs'

const map = JSON.parse(fs.readFileSync('node_modules/world-atlas/countries-50m.json', 'utf-8'))
const [areas50, areas10] = process.argv.slice(2, 4).map((f) => JSON.parse(fs.readFileSync(f, 'utf-8')).features)
const [sx, sy] = map.transform.scale
const [tx, ty] = map.transform.translate

/** Name in the data, name shown, who holds it, who else claims it. The names of countries are those of the map. */
const AREAS = [
  ['Jammu and Kashmir', 'Jammu & Kashmir and Ladakh', 'India', ['Pakistan']],
  ['Gilgit-Baltistan', 'Gilgit-Baltistan and Azad Kashmir', 'Pakistan', ['India']],
  ['Aksai Chin', 'Aksai Chin', 'China', ['India']],
  ['Shaksam Valley', 'Shaksgam Valley', 'China', ['India']],
  ['Siachen Glacier', 'Siachen Glacier', 'India', ['Pakistan']],
  ['Arunachal Pradesh', 'Arunachal Pradesh', 'India', ['China']],
  ['Demchok', 'Demchok', 'India', ['China']],
  ['Samdu Valleys', 'Samdu valleys', 'India', ['China']],
  ['Tirpani Valleys', 'Tirpani valleys', 'India', ['China']],
  ['Bara Hotii Valleys', 'Barahoti', 'India', ['China']],
  ['Junagadh and Manavadar', 'Junagadh', 'India', ['Pakistan']],
  ['Crimea', 'Crimea', 'Russia', ['Ukraine']],
  ["Donetsk People's Republic", 'Part of Donetsk', 'Russia', ['Ukraine']],
  ["Luhansk People's Republic", 'Part of Luhansk', 'Russia', ['Ukraine']],
  ['W. Sahara', 'Western Sahara', 'Morocco', ['W. Sahara']],
  ['Golan Heights', 'Golan Heights', 'Israel', ['Syria']],
  ['N. Cyprus', 'Northern Cyprus', null, ['Cyprus']],
  ['Somaliland', 'Somaliland', null, ['Somalia']],
  ['Abkhazia', 'Abkhazia', null, ['Georgia']],
  ['South Ossetia', 'South Ossetia', null, ['Georgia']],
  ['Transnistria', 'Transnistria', null, ['Moldova']],
  ['Kuril Is.', 'Southern Kuril Islands', 'Russia', ['Japan']],
  ['Abyei', 'Abyei', 'Sudan', ['S. Sudan']],
  ['Ilemi Triangle', 'Ilemi Triangle', 'Kenya', ['S. Sudan']],
  ['Lawa Headwaters', 'Lawa headwaters', 'France', ['Suriname']],
  ['Courantyne Headwaters', 'Courantyne headwaters', 'Guyana', ['Suriname']],
  ['North Borneo', 'Sabah', 'Malaysia', ['Philippines']],
  // Only in the finer data, so just the line through the country is taken from it
  ['West of Essequibo River', 'Essequibo', 'Guyana', ['Venezuela']],
  ['Halayib Triangle', 'Halaib Triangle', 'Egypt', ['Sudan']]
]
/** Borders in dispute as a whole */
const PAIRS = ['Israel/Palestine', 'Kosovo/Serbia', 'Morocco/W. Sahara']
/** India's own map: these are all part of India, and none of what it holds is in dispute */
const INDIA = ['Jammu and Kashmir', 'Gilgit-Baltistan', 'Aksai Chin', 'Shaksam Valley', 'Siachen Glacier']

/* Points are numbered by where they are on the map's grid */
const points = []
const numbers = new Map()
const number = (x, y) => {
  const key = `${x},${y}`
  if (!numbers.has(key)) numbers.set(key, points.push([x, y]) - 1)
  return numbers.get(key)
}
const degrees = (i) => [points[i][0] * sx + tx, points[i][1] * sy + ty]

const oldArcs = map.arcs.map((arc) => {
  let [x, y] = [0, 0]
  return arc.map(([dx, dy]) => number((x += dx), (y += dy)))
})
const polygonsOf = (g) => (g.type === 'Polygon' ? [g.arcs] : (g.arcs ?? []))
const joined = (ring) => {
  const all = ring.flatMap((a, n) => (a < 0 ? [...oldArcs[~a]].reverse() : oldArcs[a]).slice(n > 0 ? 1 : 0))
  return all.slice(0, -1)
}
const countries = map.objects.countries.geometries.map((g) => ({ g, name: g.properties.name, polygons: polygonsOf(g).map((p) => p.map(joined)) }))
const base = points.length

/** Where each point is on the arcs, to follow the map's own line between two of its points */
const spots = new Map()
oldArcs.forEach((arc, a) => arc.forEach((p, i) => spots.set(p, [...(spots.get(p) ?? []), [a, i]])))
const cells = new Map()
const cell = (lon, lat) => `${Math.floor(lon * 5)},${Math.floor(lat * 5)}`
for (let i = 0; i < base; i++) {
  const key = cell(...degrees(i))
  cells.set(key, [...(cells.get(key) ?? []), i])
}
const nearest = ([lon, lat], limit) => {
  let [best, near] = [-1, limit]
  for (const a of [-0.2, 0, 0.2]) for (const b of [-0.2, 0, 0.2]) for (const i of cells.get(cell(lon + a, lat + b)) ?? []) {
    const [x, y] = degrees(i)
    const d = Math.hypot(x - lon, y - lat)
    if (d < near) [best, near] = [i, d]
  }
  return best
}
const between = (p, q) => {
  let best = null
  for (const [a, i] of spots.get(p) ?? []) for (const [b, j] of spots.get(q) ?? []) {
    if (a !== b || Math.abs(i - j) > 12) continue
    const way = i < j ? oldArcs[a].slice(i + 1, j) : oldArcs[a].slice(j + 1, i).reverse()
    if (!best || way.length < best.length) best = way
  }
  return best
}
const length = (p, q) => Math.hypot(degrees(p)[0] - degrees(q)[0], degrees(p)[1] - degrees(q)[1])

/** A ring that uses the map's own points wherever it runs along the map's lines */
function fit(ring) {
  const own = ring.slice(0, -1).map((p) => nearest(p, 0.006))
  const list = []
  own.forEach((id, i) => {
    const beside = own[(i + 1) % own.length] >= 0 || own[(i + own.length - 1) % own.length] >= 0
    // A new line that ends just beside a border ends on it
    if (id < 0 && beside && nearest(ring[i], 0.03) >= 0) id = nearest(ring[i], 0.03)
    if (id < 0) id = number(Math.round((ring[i][0] - tx) / sx), Math.round((ring[i][1] - ty) / sy))
    if (list[list.length - 1] !== id) list.push(id)
  })
  if (list[0] === list[list.length - 1]) list.pop()
  return list.flatMap((p, i) => {
    const q = list[(i + 1) % list.length]
    const way = between(p, q)
    // Not when the map goes a long way around
    const along = way && [p, ...way, q].reduce((sum, v, k, all) => sum + (k ? length(all[k - 1], v) : 0), 0)
    return [p, ...(way && along < length(p, q) * 2 + 0.05 ? way : [])]
  })
}

const isIn = (ring, [x, y]) => {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = degrees(ring[i])
    const [c, d] = degrees(ring[j])
    if (b > y !== d > y && x < ((c - a) * (y - b)) / (d - b) + a) inside = !inside
  }
  return inside
}

/** The part of a country on one side of a line through it */
function cut(country, outline) {
  const ring = countries.find((c) => c.name === country).polygons.map((p) => p[0]).sort((a, b) => b.length - a.length)[0]
  const away = (p) => Math.min(...ring.map((_, i) => toSegment(p, degrees(ring[i]), degrees(ring[(i + 1) % ring.length]))))
  const n = outline.length - 1
  const inner = outline.slice(0, n).map((p) => away(p) > 0.06)
  // The longest stretch inside the country
  let best = [0, 0]
  for (let i = 0; i < n; i++) {
    let k = 0
    while (k < n && (inner[(i + k) % n] || inner[(i + k + 1) % n])) k++
    if (k > best[1]) best = [i, k]
  }
  const line = Array.from({ length: best[1] }, (_, k) => outline[(best[0] + k) % n])
  const end = (p) => ring.reduce((a, b) => (Math.hypot(degrees(a)[0] - p[0], degrees(a)[1] - p[1]) < Math.hypot(degrees(b)[0] - p[0], degrees(b)[1] - p[1]) ? a : b))
  const [from, to] = [end(line[0]), end(line[line.length - 1])]
  const middle = thin(line.map(([lon, lat]) => [Math.round((lon - tx) / sx), Math.round((lat - ty) / sy)]), 0.02).slice(1, -1).map(([x, y]) => number(x, y))
  const [i, j] = [ring.indexOf(from), ring.indexOf(to)]
  const side = i > j ? [...ring.slice(i), ...ring.slice(0, j + 1)] : ring.slice(i, j + 1)
  const other = i > j ? ring.slice(j, i + 1) : [...ring.slice(j), ...ring.slice(0, i + 1)]
  const one = [...side, ...[...middle].reverse()]
  const two = [...other, ...middle]
  const share = (r) => outline.filter((_, k) => k % 5 === 0).filter((p) => isIn(r, p)).length
  return share(one) > share(two) ? one : two
}
function toSegment([px, py], [ax, ay], [bx, by]) {
  const l = (bx - ax) ** 2 + (by - ay) ** 2
  const t = l ? Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / l)) : 0
  return Math.hypot(px - ax - t * (bx - ax), py - ay - t * (by - ay))
}

const areas = AREAS.map(([source, name, holder, claims]) => {
  const find = (list) => list.filter((f) => (f.properties.BRK_NAME ?? f.properties.brk_name) === source)
  const g = find(areas50)[0]?.geometry
  const polygons = g ? (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => [fit(p[0])]) : null
  if (polygons) return { source, name, holder, claims, polygons }
  const fine = find(areas10)[0].geometry
  return { source, name, holder, claims, polygons: [[cut(holder, (fine.type === 'Polygon' ? fine.coordinates : fine.coordinates[0])[0])]] }
})
const areaOf = new Map(areas.map((a) => [a.source, a]))

/* Countries as India's map has them: areas are added and taken away along the lines they share */
const turn = (ring) => ring.reduce((sum, p, i) => {
  const [[a, b], [c, d]] = [degrees(p), degrees(ring[(i + 1) % ring.length])]
  return sum + a * d - c * b
}, 0)
const turned = (ring, sign) => (Math.sign(turn(ring)) === sign ? ring : [...ring].reverse())
function combine(name, plus, minus) {
  const country = countries.find((c) => c.name === name)
  const main = country.polygons.reduce((a, b) => (b[0].length > a[0].length ? b : a))
  const next = new Map()
  const add = (ring) => ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length]
    if (next.get(q)?.has(p)) next.get(q).delete(p)
    else next.set(p, (next.get(p) ?? new Set()).add(q))
  })
  add(turned(main[0], 1))
  for (const hole of main.slice(1)) add(turned(hole, -1))
  for (const a of plus) add(turned(areaOf.get(a).polygons[0][0], 1))
  for (const a of minus) add(turned(areaOf.get(a).polygons[0][0], -1))
  const rings = []
  for (const [start, to] of next) while (to.size > 0) {
    const ring = []
    let at = start
    do {
      ring.push(at)
      const following = [...(next.get(at) ?? [])][0]
      if (following === undefined) throw new Error(`${name}: the outline is open`)
      next.get(at).delete(following)
      at = following
    } while (at !== start)
    rings.push(ring)
  }
  // Slivers where two sources differ by a hair
  const real = rings.filter((r) => Math.abs(turn(r)) > 0.02).sort((a, b) => Math.abs(turn(b)) - Math.abs(turn(a)))
  console.log(name, 'on the map of India:', rings.length, 'rings,', real.map((r) => (turn(r) / 2).toFixed(2)).join(' '))
  const outer = real.filter((r) => turn(r) > 0)
  const holes = real.filter((r) => turn(r) < 0)
  return [...country.polygons.filter((p) => p !== main), ...outer.map((r, i) => (i === 0 ? [r, ...holes] : [r]))]
}
const india = {
  India: combine('India', INDIA.slice(1), []),
  Pakistan: combine('Pakistan', [], ['Gilgit-Baltistan']),
  China: combine('China', [], ['Aksai Chin', 'Shaksam Valley'])
}

/* Every stretch between two points: which countries and areas it belongs to */
const edges = new Map()
const edgeKey = (p, q) => (p < q ? `${p}-${q}` : `${q}-${p}`)
const each = (polygons, use) => {
  for (const ring of polygons.flat()) ring.forEach((p, i) => {
    const key = edgeKey(p, ring[(i + 1) % ring.length])
    if (!edges.has(key)) edges.set(key, { countries: new Set(), areas: new Set(), india: new Set() })
    use(edges.get(key))
  })
}
for (const c of countries) each(c.polygons, (e) => e.countries.add(c.name))
for (const a of areas) each(a.polygons, (e) => e.areas.add(a))
for (const [name, polygons] of Object.entries(india)) each(polygons, (e) => e.india.add(name))

/** What each setting draws: 0 nothing, 1 a line, 2 a dashed line */
function drawn({ countries: at, areas: beside, india: indian }) {
  const isLine = at.size > 0
  const isDisputed = (list) => {
    if (PAIRS.includes([...at].sort().join('/'))) return true
    if (list.length === 0 || at.size === 1) return false
    if (!isLine || list.length > 1 || at.has('Siachen Glacier')) return true
    // Next to a third country the border is not in dispute
    const [a] = list
    return at.has(a.holder ?? a.source) && a.claims.some((c) => at.has(c))
  }
  const all = [...beside]
  const marked = isDisputed(all) ? 2 : isLine ? 1 : 0
  const others = all.filter((a) => a.holder !== 'India' && !INDIA.includes(a.source))
  const kashmir = all.filter((a) => INDIA.includes(a.source))
  let own = marked
  if (kashmir.length > 0) own = at.size === 1 || indian.size > 0 ? 1 : 0
  else if (all.length > 0 && others.length === 0) own = isLine ? 1 : 0
  return `${isLine ? 1 : 0}${marked}${own}`
}

/* Lines run on until they meet another or change what they are */
const kinds = new Map([...edges].map(([key, e]) => [key, `${drawn(e)}|${[...e.countries].sort()}|${[...e.areas].map((a) => a.source).sort()}|${[...e.india].sort()}`]))
const beside = new Map()
for (const key of edges.keys()) {
  const [p, q] = key.split('-').map(Number)
  beside.set(p, [...(beside.get(p) ?? []), q])
  beside.set(q, [...(beside.get(q) ?? []), p])
}
const isEnd = (p) => {
  const n = beside.get(p)
  return n.length !== 2 || kinds.get(edgeKey(p, n[0])) !== kinds.get(edgeKey(p, n[1]))
}
const arcs = []
const styles = []
const arcAt = new Map()
const trace = (from, to) => {
  const line = [from, to]
  while (!isEnd(line[line.length - 1]) && line[line.length - 1] !== from) {
    const at = line[line.length - 1]
    line.push(beside.get(at).find((n) => n !== line[line.length - 2]))
  }
  line.slice(1).forEach((q, i) => {
    arcAt.set(`${line[i]}-${q}`, arcs.length)
    arcAt.set(`${q}-${line[i]}`, ~arcs.length)
  })
  styles.push(kinds.get(edgeKey(from, to)).split('|')[0])
  arcs.push(line)
}
for (const p of beside.keys()) if (isEnd(p)) for (const q of beside.get(p)) if (!arcAt.has(`${p}-${q}`)) trace(p, q)
for (const p of beside.keys()) for (const q of beside.get(p)) if (!arcAt.has(`${p}-${q}`)) trace(p, q)

const refs = (ring) => {
  // Begin where an arc begins
  const start = ring.findIndex((p, i) => {
    const a = arcAt.get(`${p}-${ring[(i + 1) % ring.length]}`)
    const arc = a < 0 ? arcs[~a][arcs[~a].length - 1] : arcs[a][0]
    return arc === p && (isEnd(p) || arcs[a < 0 ? ~a : a][0] === p)
  })
  const list = []
  for (let i = 0; i < ring.length; ) {
    const [p, q] = [ring[(start + i) % ring.length], ring[(start + i + 1) % ring.length]]
    const a = arcAt.get(`${p}-${q}`)
    list.push(a)
    i += arcs[a < 0 ? ~a : a].length - 1
  }
  return list
}
const shape = (polygons) => polygons.map((p) => p.map(refs))
const objects = {
  countries: { type: 'GeometryCollection', geometries: countries.map(({ g, polygons }) => ({ ...g, type: 'MultiPolygon', arcs: shape(polygons) })) },
  india: Object.fromEntries(Object.entries(india).map(([name, polygons]) => [name, shape(polygons)])),
  areas: areas.map(({ source, name, holder, claims, polygons }) => ({ name, holder, claims, indian: INDIA.includes(source) || holder === 'India', arcs: shape(polygons) }))
}

/** Douglas-Peucker. Both ends stay, so neighbours keep sharing the same line. */
function thin(line, tolerance) {
  const keep = new Set([0, line.length - 1])
  const away = (p, a, b) => {
    const k = Math.cos(((p[1] * sy + ty) * Math.PI) / 180)
    return toSegment([p[0] * sx * k, p[1] * sy], [a[0] * sx * k, a[1] * sy], [b[0] * sx * k, b[1] * sy])
  }
  const farthest = (from, to) => {
    let [at, most] = [-1, -1]
    for (let i = from + 1; i < to; i++) {
      const d = away(line[i], line[from], line[to])
      if (d > most) [at, most] = [i, d]
    }
    return [at, most]
  }
  const visit = (from, to) => {
    const [at, most] = farthest(from, to)
    if (at < 0 || most <= tolerance) return
    keep.add(at)
    visit(from, at)
    visit(at, to)
  }
  const last = line.length - 1
  if (line[0][0] === line[last][0] && line[0][1] === line[last][1] && last > 3) {
    // An island: at least a triangle stays, however small it is
    const [half] = farthest(0, last)
    keep.add(half)
    const [a, b] = [farthest(0, half), farthest(half, last)]
    keep.add(a[1] > b[1] ? a[0] : b[0])
    visit(0, half)
    visit(half, last)
  } else visit(0, last)
  return [...keep].filter((i) => i >= 0).sort((a, b) => a - b).map((i) => line[i])
}

/** How far a border may move on the far map, in degrees. About a pixel where it is used. */
const TOLERANCE = 0.14
for (const [file, tolerance] of [['near-map', 0], ['far-map', TOLERANCE]]) {
  const lines = arcs.map((arc) => (tolerance ? thin(arc.map((i) => points[i]), tolerance) : arc.map((i) => points[i])))
  const coded = lines.map((line) => line.map((p, i) => (i ? [p[0] - line[i - 1][0], p[1] - line[i - 1][1]] : p)))
  fs.writeFileSync(`src/renderer/src/modules/atlas/data/${file}.json`, JSON.stringify({ transform: map.transform, objects, styles, arcs: coded }))
  console.log(file, lines.length, 'lines,', lines.reduce((n, l) => n + l.length, 0), 'points')
}
const count = {}
styles.forEach((s) => (count[s] = (count[s] ?? 0) + 1))
console.log('control, marked, India:', count)
