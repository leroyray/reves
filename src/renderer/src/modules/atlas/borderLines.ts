/** Borders and coasts, drawn by the graphics card. Stroking this many points on a 2D canvas keeps a whole processor core busy. */
import { angle, DASH, type Stroke, type View } from '@/modules/radio/globeDrawing'
import type { Borders, WorldMap } from './geo'

// Every piece of a line is a small rectangle, which the second shader rounds off
const VERTEX = `#version 300 es
uniform vec2 size, middle, turn;
uniform float radius, wide, least;
uniform vec4 behind;
in vec2 corner;
in vec3 a, b;
in vec3 info;
out vec2 at;
flat out vec2 from, to;
flat out vec2 dash;
flat out float isBehind;
vec3 project(vec3 p) {
  float cp = cos(turn.x), sp = sin(turn.x), cl = cos(turn.y), sl = sin(turn.y);
  float front = p.x * cl + p.y * sl;
  return vec3(middle.x + radius * (p.y * cl - p.x * sl), middle.y - radius * (p.z * cp - front * sp), front * cp + p.z * sp);
}
void main() {
  vec3 p = project(a), q = project(b);
  isBehind = float(p.z + q.z <= 0.);
  // Hidden by the globe, or an island too small to see
  if ((isBehind > .5 && (behind.a == 0. || info.z > .5)) || info.y * radius <= least) { gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 way = q.xy - p.xy;
  float far = length(way);
  vec2 along = far > 1e-4 ? way / far : vec2(1., 0.);
  float pad = wide * .5 + 1.;
  at = mix(p.xy, q.xy, corner.x) + along * (corner.x * 2. - 1.) * pad + vec2(-along.y, along.x) * corner.y * pad;
  from = p.xy;
  to = q.xy;
  dash = info.xz;
  gl_Position = vec4(at.x / size.x * 2. - 1., 1. - at.y / size.y * 2., 0., 1.);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform float radius;
// Dash, gap, and how wide the lines on the far side are
uniform vec3 gaps;
uniform vec4 behind;
// The strokes that make up a line, the lowest first
uniform vec4 inks[4];
uniform float widths[4];
in vec2 at;
flat in vec2 from, to;
flat in vec2 dash;
flat in float isBehind;
out vec4 color;
void main() {
  vec2 way = to - from;
  float t = clamp(dot(at - from, way) / max(dot(way, way), 1e-6), 0., 1.);
  if (dash.y > .5 && mod(dash.x * radius + t * length(way), gaps.x + gaps.y) > gaps.x) discard;
  float d = distance(at, from + way * t);
  if (isBehind > .5) {
    float faint = behind.a * clamp(gaps.z * .5 + .5 - d, 0., 1.);
    color = vec4(behind.rgb * faint, faint);
    return;
  }
  color = vec4(0.);
  for (int i = 0; i < 4; i++) {
    float share = inks[i].a * clamp(widths[i] * .5 + .5 - d, 0., 1.);
    color = vec4(inks[i].rgb * share, share) + color * (1. - share);
  }
}`

export interface BorderLines {
  draw: (scene: { map: WorldMap; borders: Borders; view: View; dpr: number; /** Up to four, the lowest first */ strokes: Stroke[]; /** The far side, for a globe that can be seen through */ behind?: Stroke }) => void
  free: () => void
}

/** For each piece: both ends, how far along the line it starts, the reach of the line and whether it is dashed */
const FLOATS = 9
function piecesOf(map: WorldMap, borders: Borders): Float32Array {
  const lines = map.lines.filter((l) => l.style[borders] !== 'none')
  const out = new Float32Array(lines.reduce((n, l) => n + l.points.length - 1, 0) * FLOATS)
  let n = 0
  for (const { points, reach, style } of lines) {
    const isDashed = style[borders] === 'dashed'
    let along = 0
    for (let i = 1; i < points.length; i++) {
      out.set([...points[i - 1], ...points[i], along, reach, Number(isDashed)], n)
      n += FLOATS
      if (isDashed) along += angle(points[i - 1], points[i])
    }
  }
  return out
}

/** Null when the graphics card cannot do it */
export function createBorderLines(canvas: HTMLCanvasElement): BorderLines | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const program = gl.createProgram()!
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error('Globe borders:', gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)

  const attribute = (name: string, size: number, stride: number, offset: number, step: number): void => {
    const at = gl.getAttribLocation(program, name)
    gl.enableVertexAttribArray(at)
    gl.vertexAttribPointer(at, size, gl.FLOAT, false, stride * 4, offset * 4)
    gl.vertexAttribDivisor(at, step)
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW)
  attribute('corner', 2, 0, 0, 0)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  attribute('a', 3, FLOATS, 0, 1)
  attribute('b', 3, FLOATS, 3, 1)
  attribute('info', 3, FLOATS, 6, 1)
  // Where pieces meet, the stronger one counts. Adding them up would leave a dot at every joint.
  gl.enable(gl.BLEND)
  gl.blendEquation(gl.MAX)
  gl.clearColor(0, 0, 0, 0)

  const names = ['size', 'middle', 'turn', 'radius', 'wide', 'least', 'gaps', 'inks', 'widths', 'behind'] as const
  const u = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(program, n)])) as Record<(typeof names)[number], WebGLUniformLocation | null>
  const ink = ({ color, alpha }: Stroke): [number, number, number, number] => [...([1, 3, 5].map((i) => parseInt(color.trim().slice(i, i + 2), 16) / 255) as [number, number, number]), alpha]
  const RAD = Math.PI / 180
  let held: { map: WorldMap; borders: Borders; count: number } | null = null

  return {
    draw: ({ map, borders, view, dpr, strokes, behind }) => {
      if (held?.map !== map || held.borders !== borders) {
        const pieces = piecesOf(map, borders)
        gl.bufferData(gl.ARRAY_BUFFER, pieces, gl.STATIC_DRAW)
        held = { map, borders, count: pieces.length / FLOATS }
      }
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform2f(u.size, canvas.width, canvas.height)
      gl.uniform2f(u.middle, view.x * dpr, view.y * dpr)
      gl.uniform2f(u.turn, view.center.lat * RAD, view.center.lon * RAD)
      gl.uniform1f(u.radius, view.r * dpr)
      gl.uniform1f(u.wide, Math.max(...strokes.map((s) => s.width)) * dpr)
      gl.uniform1f(u.least, 1.5 * dpr)
      gl.uniform3f(u.gaps, DASH[0] * dpr, DASH[1] * dpr, (behind?.width ?? 0) * dpr)
      gl.uniform4f(u.behind, ...ink(behind ?? { color: '#000000', alpha: 0, width: 0 }))
      const all = [0, 1, 2, 3].map((i) => strokes[i] ?? { color: '#000000', alpha: 0, width: 0 })
      gl.uniform4fv(u.inks, all.flatMap(ink))
      gl.uniform1fv(u.widths, all.map((s) => s.width * dpr))
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, held.count)
    },
    free: () => gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
