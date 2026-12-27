/** The surface of the globe, drawn by the graphics card: satellite pictures and the weather colours. */
import type { View } from '@/modules/radio/globeDrawing'

const VERTEX = `#version 300 es
in vec2 p; void main() { gl_Position = vec4(p, 0., 1.); }`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size, middle, turn;
uniform float radius, hasEarth, hasPatch, hasHeat;
uniform vec4 area;
uniform vec3 ground, air;
uniform sampler2D earth, patchMap, heat;
out vec4 color;
const float PI = 3.14159265;
void main() {
  vec2 at = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) - middle;
  vec2 q = vec2(at.x, -at.y) / radius;
  float d = dot(q, q);
  float edge = 1. / radius;
  if (d >= 1.) {
    float out_ = sqrt(d) - 1.;
    float glow = exp(-out_ * 26.) * .55 * hasEarth * smoothstep(.16, .0, out_);
    color = vec4(air * glow, glow);
    return;
  }
  float z = sqrt(1. - d);
  float cp = cos(turn.x), sp = sin(turn.x), cl = cos(turn.y), sl = sin(turn.y);
  float front = z * cp - q.y * sp, up = z * sp + q.y * cp;
  float lon = atan(front * sl + q.x * cl, front * cl - q.x * sl);
  float lat = asin(clamp(up, -1., 1.));
  vec2 uv = vec2(lon / (2. * PI) + .5, .5 - lat / PI);
  // Of two ways to count around the globe, the one that does not jump here
  vec2 other = vec2(fract(uv.x + .5) - .5, uv.y);
  vec2 dx = dFdx(uv), dy = dFdy(uv), ox = dFdx(other), oy = dFdy(other);
  if (abs(ox.x) + abs(oy.x) < abs(dx.x) + abs(dy.x)) { dx = ox; dy = oy; }
  vec3 c = ground;
  if (hasEarth > .5) {
    c = textureGrad(earth, uv, dx, dy).rgb;
    vec2 spot = vec2((degrees(lon) - area.y) / (area.w - area.y), (area.z - degrees(lat)) / (area.z - area.x));
    vec2 rim = min(spot, 1. - spot);
    float inside = hasPatch * smoothstep(0., .04, min(rim.x, rim.y));
    vec3 close = texture(patchMap, clamp(spot, 0., 1.)).rgb;
    c = mix(c, close, inside);
    c = pow(c, vec3(.86)) * 1.12;
  }
  if (hasHeat > .5) {
    vec3 h = textureGrad(heat, uv, dx, dy).rgb;
    float light = dot(c, vec3(.3, .6, .1));
    c = hasEarth > .5 ? h * (.62 + .75 * light) : mix(ground, h, .74);
  }
  if (hasEarth > .5) {
    c *= .5 + .5 * pow(z, .45);
    c += air * pow(1. - z, 3.2) * .62;
  } else c *= .72 + .28 * z;
  // Into the glow around it, or into nothing without one
  color = mix(vec4(air, 1.) * .55 * hasEarth, vec4(c, 1.), smoothstep(0., 2. * edge, 1. - sqrt(d)));
}`

export interface SkinScene {
  view: View
  dpr: number
  earth: boolean
  heat: boolean
  /** As #rrggbb */
  ground: string
  air: string
}
export interface Skin {
  draw: (scene: SkinScene) => void
  clear: () => void
  setEarth: (image: ImageBitmap) => void
  setPatch: (image: ImageBitmap, area: [number, number, number, number]) => void
  setHeat: (image: ImageData) => void
  hasEarth: () => boolean
  free: () => void
}

/** Null when the graphics card cannot do it */
export function createSkin(canvas: HTMLCanvasElement): Skin | null {
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false })
  if (!gl) return null
  const program = gl.createProgram()!
  for (const [type, code] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
    const shader = gl.createShader(type)!
    gl.shaderSource(shader, code)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) console.error('Globe surface:', gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const p = gl.getAttribLocation(program, 'p')
  gl.enableVertexAttribArray(p)
  gl.vertexAttribPointer(p, 2, gl.FLOAT, false, 0, 0)
  const at = (name: string): WebGLUniformLocation | null => gl.getUniformLocation(program, name)
  const names = ['size', 'middle', 'turn', 'radius', 'hasEarth', 'hasPatch', 'hasHeat', 'area', 'ground', 'air'] as const
  const u = Object.fromEntries(names.map((n) => [n, at(n)])) as Record<(typeof names)[number], WebGLUniformLocation | null>

  const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
  const has = { earth: false, patch: false, heat: false }
  let area: [number, number, number, number] = [0, 0, 1, 1]
  const textures = ['earth', 'patchMap', 'heat'].map((name, unit) => {
    const texture = gl.createTexture()
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.uniform1i(at(name), unit)
    return texture
  })
  const fill = (unit: number, image: ImageBitmap | ImageData, wrap: boolean): void => {
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, textures[unit])
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap ? gl.REPEAT : gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4)
  }
  const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.trim().slice(i, i + 2), 16) / 255) as [number, number, number]
  const RAD = Math.PI / 180

  return {
    draw: ({ view, dpr, earth, heat, ground, air }) => {
      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.uniform2f(u.size, canvas.width, canvas.height)
      gl.uniform2f(u.middle, view.x * dpr, view.y * dpr)
      gl.uniform2f(u.turn, view.center.lat * RAD, view.center.lon * RAD)
      gl.uniform1f(u.radius, view.r * dpr)
      gl.uniform1f(u.hasEarth, earth && has.earth ? 1 : 0)
      gl.uniform1f(u.hasPatch, has.patch ? 1 : 0)
      gl.uniform1f(u.hasHeat, heat && has.heat ? 1 : 0)
      gl.uniform4f(u.area, ...area)
      gl.uniform3f(u.ground, ...rgb(ground))
      gl.uniform3f(u.air, ...rgb(air))
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    clear: () => {
      gl.clearColor(0, 0, 0, 0)
      gl.clear(gl.COLOR_BUFFER_BIT)
    },
    setEarth: (image) => {
      fill(0, image, true)
      has.earth = true
    },
    setPatch: (image, where) => {
      fill(1, image, false)
      area = where
      has.patch = true
    },
    setHeat: (image) => {
      fill(2, image, true)
      has.heat = true
    },
    hasEarth: () => has.earth,
    free: () => gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
}
