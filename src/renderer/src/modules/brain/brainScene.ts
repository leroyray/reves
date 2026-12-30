/** Draws the brain with the graphics card and tells which part is at a point. */
import { makeSheet, SHADES } from '@/theme/glyphSheet'
import { GLYPHS } from '@/theme/cyber'
import modelUrl from './data/brain.bin?url'
import model from './data/brain.json'
import type { Plane } from './brainStore'

/* The model file: 12 bytes for each point (position as 3 int16, part as uint16, direction as
   3 int8, openness as uint8), then the triangles as uint32. It is made by scripts/make-brain-model.mjs. */

export interface Part {
  /** Empty for the white matter, which only fills the inside of a cut brain */
  region: string
  /** Inside the brain, so only seen when the surface is cut or see-through */
  deep: boolean
  /** Its triangles in the file */
  first: number
  count: number
  /** The box around it */
  low: number[]
  high: number[]
}
export const PARTS: Part[] = model.parts

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`
const VERTEX = `${HEAD}
layout(location = 0) in vec3 position;
layout(location = 1) in uint part;
layout(location = 2) in vec4 facing;
uniform mat4 camera;
uniform mat3 turn;
uniform vec3 extent;
uniform sampler2D parts;
out vec3 at;
out vec3 normal;
out float open;
flat out vec4 tint;
flat out vec2 look;
flat out uint id;
void main() {
  tint = texelFetch(parts, ivec2(int(part), 0), 0);
  look = texelFetch(parts, ivec2(int(part), 1), 0).rg;
  id = part + 1u;
  at = position * extent;
  normal = turn * facing.xyz;
  open = facing.w;
  gl_Position = camera * vec4(at, 1.);
}`
const SURFACE = `${HEAD}
in vec3 at;
in vec3 normal;
in float open;
flat in vec4 tint;
flat in vec2 look;
uniform vec4 cut;
uniform vec3 base, edge, glow;
/* For the ASCII view the picture holds numbers instead of colours: brightness, glow and whether it is marked */
uniform bool ascii;
out vec4 color;
void main() {
  if (dot(at, cut.xyz) > cut.w) discard;
  vec3 shine = mix(glow, tint.rgb, tint.a);
  vec3 n = normalize(normal);
  vec3 body = mix(base, tint.rgb, tint.a * .75);
  vec3 line = mix(edge, mix(tint.rgb, edge, .35), tint.a);
  vec3 c;
  if (gl_FrontFacing) {
    // A hologram: a quiet body, with light along the grooves and around the outline
    float key = max(0., dot(n, normalize(vec3(-.42, .62, .66))));
    float groove = 1. - smoothstep(.3, .8, open);
    float rim = pow(1. - max(0., n.z), 2.2);
    c = mix(body * (.72 + .5 * key), line, clamp(groove * .62 + rim * .65, 0., 1.));
    c = mix(c, shine * (.72 + .3 * key + .25 * rim) + .1 * groove, look.r * .8);
  } else {
    // The inside of a cut part, shown as a flat face
    c = mix(mix(body, line, .25), shine, look.r * .7);
  }
  if (ascii) {
    float strength = .45;
    if (gl_FrontFacing) {
      float key = max(0., dot(n, normalize(vec3(-.42, .62, .66))));
      float groove = 1. - smoothstep(.45, .92, open);
      float fill = max(0., dot(n, normalize(vec3(.8, -.15, .45))));
      strength = clamp((.25 + .65 * key + .28 * fill) * (1. - .85 * groove) + .25 * pow(1. - max(0., n.z), 2.5), .06, 1.);
    }
    c = vec3(strength, look.r, tint.a);
  }
  color = vec4(c, 1.) * look.g;
}`
const LIGHT = `${HEAD}
in vec3 at;
flat in vec4 tint;
flat in vec2 look;
uniform vec4 cut;
uniform vec3 glow;
out vec4 color;
void main() {
  if (dot(at, cut.xyz) > cut.w) discard;
  color = vec4(mix(glow, tint.rgb, tint.a) * look.r, look.r);
}`
const FIND = `${HEAD}
in vec3 at;
flat in uint id;
uniform vec4 cut;
out vec4 color;
void main() {
  if (dot(at, cut.xyz) > cut.w) discard;
  color = vec4(float(id & 255u) / 255., float(id >> 8) / 255., 0., 1.);
}`
/* The face of a cut: a square in the plane of the cut, drawn where the plane is inside a part */
const FACE = `${HEAD}
uniform mat4 camera;
uniform vec4 cut;
void main() {
  vec2 c = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.4 - 1.2;
  vec3 at = cut.x > .5 ? vec3(cut.w, c) : cut.y > .5 ? vec3(c.x, cut.w, c.y) : vec3(c, cut.w);
  gl_Position = camera * vec4(at, 1.);
}`
const PLAIN = `${HEAD}
uniform vec4 paint;
out vec4 color;
void main() { color = paint; }`
const SCREEN = `#version 300 es
out vec2 uv;
void main() { uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(uv * 2. - 1., 0., 1.); }`
/* Stands a character from the sheet in each cell: a row in the colour of the lines, and one in that of the glow for marked parts */
const ASCII = `${HEAD}
uniform sampler2D image, sheet;
uniform vec2 cell, size;
out vec4 color;
void main() {
  vec2 corner = floor(gl_FragCoord.xy / cell) * cell;
  vec4 d = texture(image, (corner + cell * .5) / size);
  if (d.a < .02) discard;
  float glow = d.g / d.a, lit = step(.35, max(glow, d.b / d.a));
  float strength = d.r / d.a * (.25 + .75 * d.a);
  strength = clamp(mix(strength, max(strength, .45) + glow * .3, lit), 0., 1.);
  vec2 in_ = (gl_FragCoord.xy - corner) / cell;
  float column = min(floor(strength * ${SHADES}.), ${SHADES - 1}.);
  float row = lit > .5 ? 1. : strength > .62 ? 2. : 0.;
  color = texture(sheet, vec2((column + in_.x) / ${SHADES}., (row + 1. - in_.y) / 3.));
}`
const BLUR = `${HEAD}
in vec2 uv;
uniform sampler2D image;
uniform vec2 stride;
uniform float strength;
out vec4 color;
void main() {
  vec4 sum = vec4(0.);
  float all = 0.;
  for (int i = -9; i <= 9; i++) { float w = exp(-float(i * i) / 34.); sum += texture(image, uv + stride * float(i)) * w; all += w; }
  color = sum / all * strength;
}`

export interface Look {
  /** Colour of the part, or null for that of the model */
  tint: string | null
  glow: number
  opacity: number
}
export interface Colours {
  /** The body of the model */
  base: string
  /** The light along its grooves and outline */
  edge: string
  glow: string
  /** The white matter, seen in a cut */
  filling: string
  /** On a light background */
  light?: boolean
  /** ASCII view: a second colour for the brightest characters */
  accent?: string
}
export interface Shot {
  yaw: number
  pitch: number
  zoom: number
  /** How far the middle is moved to the right, as a share of the width */
  shift: number
  /** The room for the brain, as a share of the width */
  room: number
  /** 0 to 1: how far the brain makes place for a card below it */
  lift: number
  /** Draw the model with characters */
  ascii: boolean
  plane: Plane
  cut: number
  looks: Look[]
  colours: Colours
}
export interface Scene {
  draw: (shot: Shot) => void
  /** The region at a point of the canvas, in CSS pixels */
  find: (x: number, y: number, seeThrough: boolean) => string | null
  free: () => void
}

let file: Promise<ArrayBuffer> | null = null
const load = (): Promise<ArrayBuffer> =>
  (file ??= fetch(modelUrl)
    .then((r) => {
      if (!r.ok) throw new Error('The brain model could not be read.')
      return r.arrayBuffer()
    })
    .catch((e) => {
      file = null
      throw e
    }))

const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
const AXES: Record<Plane, number> = { sagittal: 0, horizontal: 1, coronal: 2 }
const DISTANCE = 5.2

/** Null if the page was closed while the model was being read */
export async function createScene(canvas: HTMLCanvasElement, isGone: () => boolean): Promise<Scene | null> {
  const data = await load()
  if (isGone()) return null
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: true, stencil: true })
  if (!gl) throw new Error('This computer cannot draw the 3D model.')

  const programs: WebGLProgram[] = []
  const build = (vertex: string, fragment: string): { use: () => void; at: (name: string) => WebGLUniformLocation | null } => {
    const program = gl.createProgram()!
    for (const [type, code] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, code)
      gl.compileShader(shader)
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(`Brain model: ${gl.getShaderInfoLog(shader)}`)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`Brain model: ${gl.getProgramInfoLog(program)}`)
    programs.push(program)
    const places = new Map<string, WebGLUniformLocation | null>()
    return {
      use: () => gl.useProgram(program),
      at: (name) => {
        if (!places.has(name)) places.set(name, gl.getUniformLocation(program, name))
        return places.get(name)!
      }
    }
  }
  const surface = build(VERTEX, SURFACE)
  const light = build(VERTEX, LIGHT)
  const finder = build(VERTEX, FIND)
  const blur = build(SCREEN, BLUR)
  const face = build(FACE, PLAIN)
  const letters = build(SCREEN, ASCII)

  const mesh = gl.createVertexArray()
  gl.bindVertexArray(mesh)
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(data, 0, model.points * 12), gl.STATIC_DRAW)
  gl.enableVertexAttribArray(0)
  gl.vertexAttribPointer(0, 3, gl.SHORT, true, 12, 0)
  gl.enableVertexAttribArray(1)
  gl.vertexAttribIPointer(1, 1, gl.UNSIGNED_SHORT, 12, 6)
  gl.enableVertexAttribArray(2)
  // The openness comes as int8 too: 0 to 127 is 0 to 1
  gl.vertexAttribPointer(2, 4, gl.BYTE, true, 12, 8)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer())
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(data, model.points * 12, model.triangles * 12), gl.STATIC_DRAW)
  gl.bindVertexArray(null)
  const nothing = gl.createVertexArray()

  const texture = (): WebGLTexture => {
    const t = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, t)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return t
  }
  const target = (): { frame: WebGLFramebuffer; image: WebGLTexture; depth: WebGLRenderbuffer; size: (w: number, h: number) => void } => {
    const frame = gl.createFramebuffer()!
    const image = texture()
    const depth = gl.createRenderbuffer()!
    let is = ''
    return {
      frame, image, depth,
      size: (w, h) => {
        if (is === `${w} ${h}`) return
        is = `${w} ${h}`
        gl.bindTexture(gl.TEXTURE_2D, image)
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
        gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
        gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH24_STENCIL8, w, h)
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, image, 0)
        gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, depth)
      }
    }
  }
  const lit = target()
  const soft = target()
  const spot = target()
  const small = target()

  const sheet = texture()
  let cell: [number, number] = [1, 1]
  let sheetIs = ''
  /** The characters are made again when the theme or the screen's pixel size changes */
  const stamp = ({ edge, glow, light = false, accent = edge }: Colours, ratio: number): void => {
    const is = `${edge} ${glow} ${accent} ${light} ${ratio}`
    if (is === sheetIs) return
    sheetIs = is
    const inks = [edge, glow, accent].map((hex) => rgb(hex).map((v) => v * 255) as [number, number, number])
    const made = makeSheet(GLYPHS.trimStart(), inks, light, false, ratio * 0.68)
    cell = [made.width / SHADES, made.height / 3]
    gl.bindTexture(gl.TEXTURE_2D, sheet)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, made)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  }
  spot.size(1, 1)

  const states = texture()
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST)
  const pixels = new Uint8Array(PARTS.length * 8)

  let camera = new Float32Array(16)
  let turn = new Float32Array(9)
  let cut: [number, number, number, number] = [0, 0, 0, 1]
  /** The cut can be seen from here */
  let faces = false
  let shown: Look[] = []
  const extent = model.extent as [number, number, number]

  const aim = ({ yaw, pitch, zoom, shift, room, lift, plane, cut: share }: Shot): void => {
    const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)]
    // Rows: right, up, towards you
    const r = [cy, 0, -sy, sp * sy, cp, sp * cy, cp * sy, -sp, cp * cy]
    turn = new Float32Array([r[0], r[3], r[6], r[1], r[4], r[7], r[2], r[5], r[8]])
    const ratio = canvas.width / canvas.height
    // The whole brain fits, whatever the shape of the window
    const f = 4.1 * zoom * Math.min(1 - 0.42 * lift, ratio * room * 1.12)
    const [near, far] = [DISTANCE - 1.8, DISTANCE + 1.8]
    const [a, b] = [(far + near) / (near - far), (2 * far * near) / (near - far)]
    camera = new Float32Array(16)
    for (let c = 0; c < 3; c++) {
      const [x, y, z] = [r[c], r[3 + c], r[6 + c]]
      camera.set([(f / ratio) * x - 2 * shift * z, f * y - 0.36 * lift * z, a * z, -z], c * 4)
    }
    camera.set([2 * shift * DISTANCE, 0.36 * lift * DISTANCE, -a * DISTANCE + b, DISTANCE], 12)
    const axis = AXES[plane]
    cut = [0, 0, 0, 9]
    faces = share > 0 && r[6 + axis] * DISTANCE > extent[axis] * (1 - 2 * share)
    if (share > 0) {
      cut[axis] = 1
      cut[3] = extent[axis] * (1 - 2 * share)
    }
  }

  /**
   * Draws the parts of a pass, those next to each other in the file at once. 0: solid parts,
   * 1: see-through parts inside, 5: see-through surface, 2: the light, 3: finding deep parts, 4: finding any part
   */
  const render = (pass: number): void => {
    let [first, count] = [0, 0]
    const send = (): void => {
      if (count) gl.drawElements(gl.TRIANGLES, count * 3, gl.UNSIGNED_INT, first * 12)
      count = 0
    }
    PARTS.forEach((part, i) => {
      const { opacity, glow } = shown[i]
      const isSolid = opacity > 0.99
      const isIn =
        pass === 2 ? isSolid || glow > 0.01
        : opacity > 0.004 && (pass === 0 ? isSolid : pass === 1 ? !isSolid && part.deep : pass === 5 ? !isSolid && !part.deep : pass === 3 ? part.deep : true)
      if (!isIn) return send()
      if (!count) first = part.first
      count += part.count
    })
    send()
  }
  const prepare = (program: ReturnType<typeof build>): void => {
    program.use()
    gl.bindVertexArray(mesh)
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, states)
    gl.uniform1i(program.at('parts'), 0)
    gl.uniformMatrix4fv(program.at('camera'), false, camera)
    gl.uniformMatrix3fv(program.at('turn'), false, turn)
    gl.uniform3f(program.at('extent'), ...extent)
    gl.uniform4f(program.at('cut'), ...cut)
  }

  /** Fills the cut of each solid part, which would otherwise look hollow */
  const fill = (paint: (part: number) => [number, number, number]): void => {
    if (!faces) return
    gl.enable(gl.STENCIL_TEST)
    PARTS.forEach((part, i) => {
      const axis = cut.indexOf(1)
      if (shown[i].opacity <= 0.99 || part.low[axis] > cut[3] || part.high[axis] < cut[3]) return
      // Behind a point inside the part, there is one more way out than ways in
      gl.colorMask(false, false, false, false)
      gl.disable(gl.DEPTH_TEST)
      gl.stencilFunc(gl.ALWAYS, 0, 255)
      gl.stencilOpSeparate(gl.BACK, gl.KEEP, gl.KEEP, gl.INCR_WRAP)
      gl.stencilOpSeparate(gl.FRONT, gl.KEEP, gl.KEEP, gl.DECR_WRAP)
      prepare(finder)
      gl.drawElements(gl.TRIANGLES, part.count * 3, gl.UNSIGNED_INT, part.first * 12)
      gl.colorMask(true, true, true, true)
      gl.enable(gl.DEPTH_TEST)
      gl.stencilFunc(gl.NOTEQUAL, 0, 255)
      gl.stencilOp(gl.ZERO, gl.ZERO, gl.ZERO)
      gl.bindVertexArray(nothing)
      face.use()
      gl.uniformMatrix4fv(face.at('camera'), false, camera)
      gl.uniform4f(face.at('cut'), ...cut)
      gl.uniform4f(face.at('paint'), ...paint(i), 1)
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)
    })
    gl.disable(gl.STENCIL_TEST)
  }

  return {
    draw: (shot) => {
      const { width, height } = canvas
      if (!width || !height) return
      aim(shot)
      shown = shot.looks
      shot.looks.forEach(({ tint, glow, opacity }, i) => {
        const [r, g, b] = tint ? rgb(tint) : [0, 0, 0]
        pixels.set([r * 255, g * 255, b * 255, tint ? 255 : 0], i * 4)
        pixels.set([glow * 255, opacity * 255, 0, 255], (PARTS.length + i) * 4)
      })
      gl.bindTexture(gl.TEXTURE_2D, states)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, PARTS.length, 2, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels)

      const glow = rgb(shot.colours.glow)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.disable(gl.BLEND)
      gl.clearColor(0, 0, 0, 0)

      // For the ASCII view, two pixels each way for every character are enough
      let [across, down] = [width, height]
      if (shot.ascii) {
        stamp(shot.colours, window.devicePixelRatio || 1)
        ;[across, down] = [Math.round((width / cell[0]) * 2), Math.round((height / cell[1]) * 2)]
        small.size(across, down)
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, shot.ascii ? small.frame : null)
      gl.viewport(0, 0, across, down)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
      const [base, edge] = [rgb(shot.colours.base), rgb(shot.colours.edge)]
      const mix = (a: number[], b: number[], share: number): [number, number, number] => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * share) as [number, number, number]
      prepare(surface)
      gl.uniform3f(surface.at('base'), ...base)
      gl.uniform3f(surface.at('edge'), ...edge)
      gl.uniform3f(surface.at('glow'), ...glow)
      gl.uniform1i(surface.at('ascii'), shot.ascii ? 1 : 0)
      render(0)
      fill((i) => {
        const { tint, glow: strength } = shot.looks[i]
        if (shot.ascii) return [PARTS[i].region ? 0.42 : 0.85, strength, tint ? 1 : 0]
        const own = tint ? rgb(tint) : mix(base, edge, PARTS[i].deep ? 0.3 : 0.16)
        return mix(own, glow, strength * 0.8)
      })
      for (const pass of [1, 5]) {
        if (!shot.looks.some((l, i) => l.opacity <= 0.99 && l.opacity > 0.004 && PARTS[i].deep === (pass === 1))) continue
        // First only the depth, so that just the nearest see-through surface is drawn
        prepare(surface)
        gl.colorMask(false, false, false, false)
        render(pass)
        gl.colorMask(true, true, true, true)
        gl.enable(gl.BLEND)
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
        render(pass)
        gl.disable(gl.BLEND)
      }

      if (shot.ascii) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.viewport(0, 0, width, height)
        gl.clear(gl.COLOR_BUFFER_BIT)
        gl.disable(gl.DEPTH_TEST)
        gl.bindVertexArray(nothing)
        letters.use()
        gl.activeTexture(gl.TEXTURE1)
        gl.bindTexture(gl.TEXTURE_2D, sheet)
        gl.activeTexture(gl.TEXTURE0)
        gl.bindTexture(gl.TEXTURE_2D, small.image)
        gl.uniform1i(letters.at('image'), 0)
        gl.uniform1i(letters.at('sheet'), 1)
        gl.uniform2f(letters.at('cell'), ...cell)
        gl.uniform2f(letters.at('size'), width, height)
        gl.drawArrays(gl.TRIANGLES, 0, 3)
        gl.enable(gl.DEPTH_TEST)
      }

      if (!shot.looks.some((l) => l.glow > 0.01)) return
      // A soft light around the glowing parts
      const [w, h] = [Math.max(1, width >> 2), Math.max(1, height >> 2)]
      lit.size(w, h)
      soft.size(w, h)
      gl.viewport(0, 0, w, h)
      gl.bindFramebuffer(gl.FRAMEBUFFER, lit.frame)
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
      prepare(light)
      gl.uniform3f(light.at('glow'), ...glow)
      render(2)
      gl.disable(gl.DEPTH_TEST)
      gl.bindVertexArray(nothing)
      blur.use()
      gl.uniform1i(blur.at('image'), 0)
      const step = Math.max(1, h / 200)
      gl.bindFramebuffer(gl.FRAMEBUFFER, soft.frame)
      gl.bindTexture(gl.TEXTURE_2D, lit.image)
      gl.uniform2f(blur.at('stride'), step / w, 0)
      gl.uniform1f(blur.at('strength'), 1)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.viewport(0, 0, width, height)
      gl.bindTexture(gl.TEXTURE_2D, soft.image)
      gl.uniform2f(blur.at('stride'), 0, step / h)
      gl.uniform1f(blur.at('strength'), 0.95)
      gl.enable(gl.BLEND)
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_COLOR)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.disable(gl.BLEND)
    },
    find: (x, y, seeThrough) => {
      const ratio = canvas.width / (canvas.clientWidth || 1)
      gl.bindFramebuffer(gl.FRAMEBUFFER, spot.frame)
      // One pixel is enough: the picture is moved so that the point falls on it
      gl.viewport(-Math.floor(x * ratio), -(canvas.height - 1 - Math.floor(y * ratio)), canvas.width, canvas.height)
      gl.enable(gl.DEPTH_TEST)
      gl.depthFunc(gl.LEQUAL)
      gl.disable(gl.BLEND)
      gl.clearColor(0, 0, 0, 0)
      const out = new Uint8Array(4)
      for (const pass of seeThrough ? [3, 4] : [4]) {
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT)
        prepare(finder)
        render(pass)
        if (!seeThrough) fill((i) => [((i + 1) & 255) / 255, 0, 0])
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, out)
        const id = out[0] + out[1] * 256
        if (id) return PARTS[id - 1]?.region || null
      }
      return null
    },
    free: () => {
      for (const p of programs) gl.deleteProgram(p)
      // A canvas has one context for life, so it is only given up once the canvas is out of the page.
      // React can start a page twice on the same canvas.
      setTimeout(() => {
        if (!canvas.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext()
      })
    }
  }
}
