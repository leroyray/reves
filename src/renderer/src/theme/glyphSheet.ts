import { GLYPH_FONT } from './cyber'

/** Size of a character of the animals that swim behind a page */
export const CELL_W = 7
export const CELL_H = 11
/** Brightness steps of each colour */
export const SHADES = 14

export type Rgb = [number, number, number]
export const rgb = (hex: string): Rgb => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as Rgb
export const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb

/** Every character of the ramp, from faint to bright, in every shade of every colour, ready to be stamped */
export function makeSheet(ramp: string, palette: Rgb[], light: boolean, cyber: boolean, ratio: number): HTMLCanvasElement {
  const [w, h] = [Math.round(CELL_W * ratio), Math.round(CELL_H * ratio)]
  const sheet = document.createElement('canvas')
  sheet.width = w * SHADES
  sheet.height = h * palette.length
  const ctx = sheet.getContext('2d')!
  ctx.font = `700 ${Math.round(h * 0.98)}px ${GLYPH_FONT}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const [paper, bright]: Rgb[] = light ? [[255, 255, 255], [20, 22, 30]] : [[8, 6, 14], cyber ? rgb('#ffc2ea') : [255, 255, 255]]
  palette.forEach((colour, row) => {
    for (let i = 0; i < SHADES; i++) {
      const strength = (i + 1) / SHADES
      const shade = strength < 0.7 ? mix(paper, colour, 0.22 + (0.78 * strength) / 0.7) : mix(colour, bright, (strength - 0.7) * (light ? 0.8 : 1.5))
      ctx.fillStyle = `rgb(${shade.map(Math.round).join(' ')})`
      ctx.fillText(ramp[Math.min(ramp.length - 1, Math.floor(strength * ramp.length * 0.999))], (i + 0.5) * w, (row + 0.54) * h)
    }
  })
  return sheet
}
