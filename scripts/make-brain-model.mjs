/**
 * Makes the 3D model of the Brain page from the "3D Reference Organ for Brain, Female" v1.3 of the
 * Human Reference Atlas (CC BY 4.0), which is built from the Allen Human Reference Atlas - 3D, 2020.
 *
 * node scripts/make-brain-model.mjs path/to/3d-vh-f-allen-brain.glb
 * https://cdn.humanatlas.io/digital-objects/ref-organ/brain-female/v1.3/assets/3d-vh-f-allen-brain.glb
 */
import fs from 'node:fs'

const OUT = new URL('../src/renderer/src/modules/brain/data/', import.meta.url)
const bytes = fs.readFileSync(process.argv[2])
const jsonSize = bytes.readUInt32LE(12)
const gltf = JSON.parse(bytes.toString('utf8', 20, 20 + jsonSize))
const start = 28 + jsonSize

/**
 * Which structures make up each area of the page. Seven names in the file belong to a neighbour in
 * its list, which shows in where they are: the piece called frontal_pole is part of a ventricle at
 * the back. They are used here for what they are:
 *   posteroventral_putamen = paracingulate gyrus, atrium_of_lateral_ventricle = rostral gyrus,
 *   paracingulate_gyrus = frontomarginal gyrus, rostral_gyrus = frontal pole,
 *   frontomarginal_gyrus = perirhinal gyrus, frontal_pole = atrium of the lateral ventricle (left out),
 *   perirhinal_gyrus_rostral_part_of_FuGt = a sliver of the putamen (left out).
 */
const SURFACE = {
  'frontal-pole': ['paracingulate_gyrus', 'rostral_gyrus'],
  dlpfc: ['middle_frontal_gyrus'],
  sfg: ['superior_frontal_gyrus'],
  ifg: ['inferior_frontal_gyrus_triangular_part', 'inferior_frontal_gyrus_opercular_part', 'frontal_operculum'],
  ofc: ['gyrus_rectus_straight_gyrus', 'medial_orbital_gyrus', 'anterior_intermediate_orbital_gyrus', 'posterior_intermediate_orbital_gyrus', 'lateral_orbital_gyrus', 'atrium_of_lateral_ventricle'],
  precentral: ['precentral_gyrus', 'paracentral_lobule_rostral_part'],
  postcentral: ['postcentral_gyrus', 'paracentral_lobule_caudal_part'],
  spl: ['supraparietal_lobule'],
  ipl: ['supramarginal_gyrus', 'angular_gyrus', 'parietal_operculum'],
  precuneus: ['precuneus'],
  stg: ['superior_temporal_gyrus', 'transverse_temporal_gyrus_Heschls_gyrus', 'planum_temporale', 'planum_polare'],
  itg: ['middle_temporal_gyrus', 'inferior_temporal_gyrus'],
  'temporal-pole': ['temporal_pole'],
  fusiform: ['occipitotemporal_fusiform_gyrus_temporal_part', 'lateral_occipitotemporal_fusiform_gyrus_occipital_part'],
  occipital: ['occipital_pole', 'cuneus', 'lingual_gyrus_medial_occipitotemporal_gyrus', 'inferior_occipital_gyrus', 'superior_occipital_gyrus'],
  parahippocampal: ['anterior_parahippocampal_gyrus', 'posterior_parahippocampal_gyrus', 'gyrus_ambiens', 'frontomarginal_gyrus'],
  cerebellum: ['cerebellar_vermis', 'paravermis_of_cerebellum', 'lateral_hemisphere_of_cerebellum', 'cerebellar_deep_nuclei', 'superior_cerebellar_peduncle_brachium_conjunctivum'],
  midbrain: ['cerebral_peduncle_crus_cerebri', 'midbrain_tegmentum', 'pretectal_region'],
  pons: ['basilar_part_of_pons', 'pontine_tegmentum', 'middle_cerebellar_peduncle'],
  medulla: ['pyramidal_part_of_medulla_oblongata', 'tegmentum_of_medulla_oblongata', 'inferior_olive', 'inferior_cerebellar_peduncle']
}
const DEEP = {
  acc: ['cingulate_gyrus_rostral_anterior_part', 'subcallosal_gyrus_parolfactory_gyrus', 'posteroventral_putamen'],
  pcc: ['cingulate_gyrus_caudal_posterior_part', 'ingulo_parahippocampal_isthmus'],
  insula: ['long_insular_gyri', 'short_insular_gyri', 'limen_insula', 'frontal_agranular_insular_cortex_area_Fl', 'temporal_agranular_insular_cortex_area_Tl'],
  olfactory: ['olfactory_bulb', 'anterior_olfactory_nucleus', 'piriform_region', 'olfactory_tract', 'lateral_olfactory_gyrus'],
  hippocampus: ['head_of_hippocampus', 'body_of_hippocampus', 'tail_of_hippocampus'],
  amygdala: ['amygdaloid_complex', 'anterior_amygdaloid_area', 'central_nuclear_group', 'lateral_nucleus', 'basolateral_nucleus_basal_nucleus', 'basomedial_nucleus_accessory_basal_nucleus', 'anterior_cortical_nucleus', 'posterior_cortical_nucleus', 'medial_nucleus', 'amygdalohippocampal_area'],
  caudate: ['head_of_caudate', 'body_of_caudate', 'tail_of_caudate'],
  putamen: ['putamen'],
  accumbens: ['nucleus_accumbens'],
  pallidum: ['external_segment_of_globus_pallidus', 'internal_segment_of_globus_pallidus'],
  subthalamic: ['subthalamic_nucleus'],
  claustrum: ['claustrum'],
  'basal-forebrain': ['basal_forebrain', 'septal_nuclei'],
  // The pieces called thalamus and amygdaloid_complex are hollow: their nuclei fill them
  thalamus: ['thalamus', 'anterior_nuclear_complex_of_thalamus', 'lateral_dorsal_nucleus_of_thalamus', 'mediodorsal_nucleus_of_thalamus', 'reuniens_nucleus_medioventral_nucleus_of_thalamus', 'lateral_posterior_nucleus_of_thalamus', 'pulvinar_of_thalamus', 'ventral_anterior_nucleus_of_thalamus', 'ventral_lateral_nucleus_of_thalamus', 'ventral_posterior_lateral_nucleus', 'ventral_posterior_medial_nucleus', 'dorsal_lateral_geniculate_nucleus', 'medial_geniculate_nuclei', 'centromedian_nucleus_of_thalamus', 'parafascicular_nucleus_of_thalamus', 'midline_nuclear_complex'],
  hypothalamus: ['hypothalamus', 'supraoptic_region_of_HTH', 'preoptic_region_of_HTH', 'tuberal_region_of_HTH', 'mammillary_region_of_HTH'],
  pineal: ['pineal_body'],
  'midbrain-da': ['substantia_nigra'],
  'red-nucleus': ['red_nucleus'],
  'superior-colliculus': ['superior_colliculus'],
  'inferior-colliculus': ['inferior_colliculus'],
  'corpus-callosum': ['corpus_callosum'],
  fornix: ['fornix']
}
/** Fills the inside where the brain is cut open. Has no page of its own. */
const FILLING = ['white_matter_of_forebrain', 'white_matter_of_hindbrain']

/* ---- Reading ---- */

const read = (accessor) => {
  const a = gltf.accessors[accessor]
  const view = gltf.bufferViews[a.bufferView]
  const from = start + (view.byteOffset ?? 0) + (a.byteOffset ?? 0)
  const wide = a.type === 'VEC3' ? 3 : 1
  const size = a.componentType === 5123 ? 2 : 4
  const stride = view.byteStride ?? wide * size
  const out = new (a.componentType === 5126 ? Float32Array : Uint32Array)(a.count * wide)
  for (let i = 0; i < a.count; i++) for (let k = 0; k < wide; k++) {
    const at = from + i * stride + k * size
    out[i * wide + k] = a.componentType === 5126 ? bytes.readFloatLE(at) : size === 2 ? bytes.readUInt16LE(at) : bytes.readUInt32LE(at)
  }
  return out
}
const nodes = new Map(gltf.nodes.filter((n) => n.mesh !== undefined).map((n) => [n.name.replace(/^Allen_/, ''), n]))
const pieces = []
const add = (region, deep, names, filling = false) => {
  for (const name of names) {
    const both = ['L', 'R'].map((side) => nodes.get(`${name}_${side}`)).filter(Boolean)
    if (!both.length) throw new Error(`There is no ${name} in the file`)
    if (both.length < 2) console.log(`Only one side: ${name}`)
    for (const node of both) for (const p of gltf.meshes[node.mesh].primitives) {
      const points = read(p.attributes.POSITION).map((v) => v * 1000)
      pieces.push({ region, deep, filling, points, normals: read(p.attributes.NORMAL), triangles: read(p.indices) })
    }
  }
}
for (const [region, names] of Object.entries(DEEP)) add(region, true, names)
for (const [region, names] of Object.entries(SURFACE)) add(region, false, names)
add('', false, FILLING, true)

/* ---- The middle and the size ---- */

const low = [Infinity, Infinity, Infinity]
const high = [-Infinity, -Infinity, -Infinity]
for (const { points } of pieces) for (let i = 0; i < points.length; i++) {
  low[i % 3] = Math.min(low[i % 3], points[i])
  high[i % 3] = Math.max(high[i % 3], points[i])
}
const middle = low.map((v, k) => (v + high[k]) / 2)

/* ---- Markers ---- */

/**
 * Nuclei that are too small for the atlas, as egg shapes in mm: distance from the middle plane, then
 * y and z in the file, then the three radii. They follow landmarks in the model. The locus ceruleus
 * lies beside the front wall of the fourth ventricle in the upper pons, up to the level of the
 * inferior colliculi (Keren 2009). The raphe nuclei are on the midline (Hornung 2003), and the
 * ventral tegmental area is between the two substantiae nigrae.
 */
const MARKERS = [
  ['locus-ceruleus', 5, 751, -73.2, 1.5, 7, 1.5],
  ['midbrain-da', 2.9, 769.5, -60, 1.7, 2.2, 3],
  ['raphe', 0, 763, -69.5, 1.7, 5, 1.7],
  ['raphe', 0, 752, -69.5, 1.4, 4.5, 1.6],
  ['raphe', 0, 739, -70, 1.6, 3.2, 1.8],
  ['raphe', 0, 725, -69, 1.2, 7, 1.7]
]
for (const [region, aside, y, z, ...radii] of MARKERS) for (const side of aside ? [-1, 1] : [0]) {
  const [rows, columns] = [14, 20]
  const points = [], normals = [], triangles = []
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= columns; c++) {
    const [a, b] = [(r / rows) * Math.PI, (c / columns) * 2 * Math.PI]
    const n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)]
    points.push(middle[0] + side * aside + n[0] * radii[0], y + n[1] * radii[1], z + n[2] * radii[2])
    const f = n.map((v, k) => v / radii[k])
    const size = Math.hypot(...f)
    normals.push(...f.map((v) => v / size))
    const i = r * (columns + 1) + c
    if (r < rows && c < columns) triangles.push(i, i + 1, i + columns + 1, i + 1, i + columns + 2, i + columns + 1)
  }
  pieces.unshift({ region, deep: true, filling: false, points: Float32Array.from(points), normals: Float32Array.from(normals), triangles: Uint32Array.from(triangles) })
}

// The triangles of an area follow each other: the filling first, then the surface, then what lies inside
const place = (p) => (p.filling ? 0 : p.deep ? 2 : 1)
pieces.sort((a, b) => place(a) - place(b) || (a.region < b.region ? -1 : a.region > b.region ? 1 : 0))

/* ---- How open each point is, which darkens the grooves ---- */

const CELL = 1
const dims = low.map((v, k) => Math.ceil((high[k] - v) / CELL) + 3)
const filled = new Uint8Array(dims[0] * dims[1] * dims[2])
const cell = (x, y, z) => {
  const i = Math.floor((x - low[0]) / CELL) + 1, j = Math.floor((y - low[1]) / CELL) + 1, k = Math.floor((z - low[2]) / CELL) + 1
  return i < 0 || j < 0 || k < 0 || i >= dims[0] || j >= dims[1] || k >= dims[2] ? -1 : i + dims[0] * (j + dims[1] * k)
}
for (const { points, triangles, deep, filling } of pieces) {
  if (deep || filling) continue
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => points.subarray(triangles[t + k] * 3, triangles[t + k] * 3 + 3))
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [0.33, 0.33], [0.5, 0.5], [0, 0.5], [0.5, 0]]) {
      filled[cell(...[0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * u + (c[k] - a[k]) * v))] = 1
    }
  }
}
const RAYS = Array.from({ length: 40 }, (_, i) => {
  const y = 1 - (2 * i + 1) / 40, a = i * 2.399963
  return [Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y)]
})
const openness = ({ points, normals, deep, filling }) => {
  const out = new Float32Array(points.length / 3).fill(1)
  if (deep || filling) return out.fill(0.85)
  for (let i = 0; i < out.length; i++) {
    const [x, y, z] = points.subarray(i * 3, i * 3 + 3)
    const [nx, ny, nz] = normals.subarray(i * 3, i * 3 + 3)
    let free = 0, all = 0
    for (const [rx, ry, rz] of RAYS) {
      const facing = rx * nx + ry * ny + rz * nz
      if (facing < 0.12) continue
      all += facing
      let hit = false
      for (let d = 2.4; d < 20 && !hit; d += 1.1) {
        const at = cell(x + nx * 0.8 + rx * d, y + ny * 0.8 + ry * d, z + nz * 0.8 + rz * d)
        if (at < 0) break
        hit = filled[at] === 1
      }
      if (!hit) free += facing
    }
    out[i] = all ? free / all : 0
  }
  return out
}

/* ---- Writing ---- */

const half = low.map((v, k) => (high[k] - v) / 2)
const unit = Math.max(...half)
const parts = []
const vertices = []
const indices = []
let points = 0
let triangleCount = 0
for (const piece of pieces) {
  let part = parts.findIndex((p) => p.region === piece.region)
  if (part < 0) part = parts.push({ region: piece.region, deep: piece.deep, first: triangleCount, count: 0, low: [9, 9, 9], high: [-9, -9, -9] }) - 1
  triangleCount += piece.triangles.length / 3
  parts[part].count += piece.triangles.length / 3
  const open = openness(piece)
  const block = Buffer.alloc(open.length * 12)
  for (let i = 0; i < piece.points.length; i++) {
    const at = (piece.points[i] - middle[i % 3]) / unit
    parts[part].low[i % 3] = Math.min(parts[part].low[i % 3], at)
    parts[part].high[i % 3] = Math.max(parts[part].high[i % 3], at)
  }
  for (let i = 0; i < open.length; i++) {
    for (let k = 0; k < 3; k++) {
      block.writeInt16LE(Math.round(((piece.points[i * 3 + k] - middle[k]) / half[k]) * 32767), i * 12 + k * 2)
      block.writeInt8(Math.max(-127, Math.min(127, Math.round(piece.normals[i * 3 + k] * 127))), i * 12 + 8 + k)
    }
    block.writeUInt16LE(part, i * 12 + 6)
    block.writeInt8(Math.round(open[i] * 127), i * 12 + 11)
  }
  vertices.push(block)
  indices.push(Buffer.from(Uint32Array.from(piece.triangles, (v) => v + points).buffer))
  points += open.length
}
const triangles = triangleCount
for (const p of parts) for (const end of ['low', 'high']) p[end] = p[end].map((v) => +v.toFixed(4))
fs.mkdirSync(OUT, { recursive: true })
fs.writeFileSync(new URL('brain.bin', OUT), Buffer.concat([...vertices, ...indices]))
fs.writeFileSync(new URL('brain.json', OUT), JSON.stringify({ points, triangles, extent: half.map((v) => +(v / unit).toFixed(5)), parts }) + '\n')
console.log({ points, triangles, parts: parts.length, megabytes: ((points + triangles) * 12) / 1e6, middle })
