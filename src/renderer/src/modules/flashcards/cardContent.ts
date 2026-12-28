import katex from 'katex'
import 'katex/contrib/mhchem'

/** Prepares the HTML of a card. Scripts in cards never run, so what Anki does with them is done here. */

const plainText = (html: string): string => {
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>|<\/div>/gi, '\n'), 'text/html')
  return doc.body.textContent ?? ''
}

function math(source: string, displayMode: boolean): string {
  const tex = plainText(source).replace(/\u00a0/g, ' ').trim()
  // MathML is drawn by the browser itself, so cards need no extra fonts
  return katex.renderToString(tex, { displayMode, throwOnError: false, output: 'mathml', trust: false })
}

export function withMath(html: string): string {
  if (!/\\[([]|\[(?:latex|\$)/i.test(html)) return html
  return html
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t: string) => math(t, false))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t: string) => math(t, true))
    .replace(/\[\$\]([\s\S]+?)\[\/\$\]/gi, (_, t: string) => math(t, false))
    .replace(/\[\$\$\]([\s\S]+?)\[\/\$\$\]/gi, (_, t: string) => math(t, true))
    .replace(/\[latex\]([\s\S]+?)\[\/latex\]/gi, (_, t: string) => {
      const inner = t.trim().replace(/^\\begin\{(displaymath|math)\}([\s\S]*)\\end\{\1\}$/, '$2')
      const dollars = inner.match(/^(\$\$?)([\s\S]+)\1$/)
      return dollars ? math(dollars[2], dollars[1] === '$$') : math(inner, true)
    })
}

/** Which characters two texts share, in order */
function align(typed: string[], wanted: string[]): Array<[string, 'both' | 'typed' | 'wanted']> {
  const table = Array.from({ length: typed.length + 1 }, () => new Uint16Array(wanted.length + 1))
  for (let i = typed.length - 1; i >= 0; i--) {
    for (let j = wanted.length - 1; j >= 0; j--) table[i][j] = typed[i] === wanted[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1])
  }
  const out: Array<[string, 'both' | 'typed' | 'wanted']> = []
  let [i, j] = [0, 0]
  while (i < typed.length || j < wanted.length) {
    if (i < typed.length && j < wanted.length && typed[i] === wanted[j]) {
      out.push([typed[i++], 'both'])
      j++
    } else if (j >= wanted.length || (i < typed.length && table[i + 1][j] >= table[i][j + 1])) out.push([typed[i++], 'typed'])
    else out.push([wanted[j++], 'wanted'])
  }
  return out
}

export function showComparison(box: Element, typedText: string, wantedText: string): void {
  const doc = box.ownerDocument
  const letters = (t: string): string[] => [...t.normalize('NFC')].slice(0, 2000)
  const [typed, wanted] = [letters(typedText.trim()), letters(wantedText)]
  const code = doc.createElement('code')
  const add = (text: string, className: string): void => {
    const span = doc.createElement('span')
    span.className = className
    span.textContent = text
    code.append(span)
  }
  if (!typed.length) code.textContent = wanted.join('')
  else if (typed.join('') === wanted.join('')) add(wanted.join(''), 'typeGood')
  else {
    const parts = align(typed, wanted)
    parts.forEach(([c, where]) => where !== 'wanted' && add(c, where === 'both' ? 'typeGood' : 'typeBad'))
    code.append(doc.createElement('br'), '↓', doc.createElement('br'))
    parts.forEach(([c, where]) => where !== 'typed' && add(c, where === 'both' ? 'typeGood' : 'typeMissed'))
  }
  box.replaceChildren(code)
}

const SVG = 'http://www.w3.org/2000/svg'

/** Draws the masks of Anki's image occlusion cards over their picture */
export function drawOcclusions(doc: Document): void {
  const holder = doc.getElementById('image-occlusion-container')
  const image = holder?.querySelector('img')
  if (!holder || !image) return
  const draw = (): void => {
    const [w, h] = [image.naturalWidth, image.naturalHeight]
    if (!w || !h) return
    holder.querySelector('svg.rv-masks')?.remove()
    const svg = doc.createElementNS(SVG, 'svg')
    svg.setAttribute('class', 'rv-masks')
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`)
    const colours = getComputedStyle(doc.getElementById('image-occlusion-canvas') ?? holder)
    const colour = (name: string, or: string): string => colours.getPropertyValue(name).trim() || or
    const looks = {
      'cloze': [colour('--active-shape-color', '#ff8e8e'), '#212121'],
      'cloze-inactive': [colour('--inactive-shape-color', '#ffeba2'), '#212121'],
      'cloze-highlight': [colour('--highlight-shape-color', '#ff8e8e00'), '#ff8e8e']
    }
    doc.querySelectorAll<HTMLElement>('[data-shape]').forEach((el) => {
      const state = el.className as keyof typeof looks
      const d = el.dataset
      if (!looks[state] || (state === 'cloze-inactive' && d.oi !== '1' && d.shape !== 'text')) return
      const n = (key: string): number => Number(d[key]) || 0
      const [x, y] = [n('left') * w, n('top') * h]
      const make = (tag: string, attrs: Record<string, string | number>): SVGElement => {
        const shape = doc.createElementNS(SVG, tag)
        Object.entries(attrs).forEach(([k, v]) => shape.setAttribute(k, String(v)))
        return shape
      }
      let shape: SVGElement
      if (d.shape === 'ellipse') shape = make('ellipse', { cx: x + n('rx') * w, cy: y + n('ry') * h, rx: n('rx') * w, ry: n('ry') * h })
      else if (d.shape === 'polygon') {
        const points = (d.points ?? '').trim().split(/\s+/).map((p) => p.split(',').map(Number)).map(([a, b]) => `${a * w},${b * h}`)
        shape = make('polygon', { points: points.join(' ') })
      } else if (d.shape === 'text') {
        const size = (n('fs') || 0.055) * h * (n('scale') || 1)
        shape = make('text', { x, y: y + size, 'font-size': size })
        shape.textContent = d.text ?? ''
      } else shape = make('rect', { x, y, width: n('width') * w, height: n('height') * h })
      if (d.angle) shape.setAttribute('transform', `rotate(${n('angle')} ${x} ${y})`)
      if (d.shape !== 'text') {
        shape.setAttribute('fill', looks[state][0])
        shape.setAttribute('stroke', looks[state][1])
        shape.setAttribute('vector-effect', 'non-scaling-stroke')
      }
      svg.append(shape)
    })
    holder.append(svg)
  }
  if (image.complete) draw()
  else image.addEventListener('load', draw, { once: true })
}

export const FRAME_CSS = `
html { color-scheme: light; }
html.night { color-scheme: dark; }
body { margin: 20px; overflow-wrap: break-word; font-family: arial; font-size: 20px; }
body.nightMode { background: var(--rv-bg); color: var(--rv-fg); }
#qa { min-height: 1px; }
img { max-width: 100%; max-height: 95vh; }
video { max-width: 100%; max-height: 80vh; }
hr { border: 0; border-top: 1px solid currentColor; opacity: .3; }
li { text-align: start; }
pre { text-align: left; }
ruby rt { font-size: .55em; }
a { color: var(--rv-link); }
#typeans { width: 100%; box-sizing: border-box; line-height: 1.75; font: inherit; }
input#typeans { padding: 4px 10px; text-align: center; border: 1px solid currentColor; border-radius: 6px; background: transparent; color: inherit; }
code#typeans, #typeans code { font-family: inherit; }
.typeGood { background: #afa; color: #000; } .typeBad { background: #faa; color: #000; } .typeMissed { background: #ccc; color: #000; }
.replay-button { display: inline-flex; vertical-align: middle; margin: 3px; text-decoration: none; border-radius: 50%; }
.replay-button svg { width: 40px; height: 40px; } .replay-button circle { fill: #fff; stroke: #414141; } .replay-button path { fill: #414141; }
.replay-button.is-playing circle { fill: var(--rv-link); } .replay-button.is-playing path { fill: #fff; }
.replay-button:focus-visible { outline: 2px solid var(--rv-link); }
.rv-missing { color: #c94652; }
#image-occlusion-container { position: relative; display: inline-block; max-height: none !important; }
#image-occlusion-container img { position: static !important; display: block; }
#image-occlusion-canvas { display: none !important; }
.rv-masks { position: absolute; inset: 0; width: 100%; height: 100%; }
`
