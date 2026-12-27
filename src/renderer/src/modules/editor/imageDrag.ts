import type { VaultFile } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { targetOf } from './linkCompletion'

/** A picture that is dragged out of a note: the path of its file, or a web address */
export const IMAGE_DRAG = 'application/x-reves-image'
/** A file dragged from the explorer */
export const FILE_DRAG = 'application/x-reves-path'

export function startImageDrag(e: DragEvent, url: string): void {
  const data = e.dataTransfer
  const source = url.startsWith('reves-file:') ? new URL(url).searchParams.get('path') : /^https?:/i.test(url) ? url : null
  if (!data || !source) return
  // Otherwise the browser adds the picture itself, and a drop would save a second copy of it
  data.clearData()
  data.setData(IMAGE_DRAG, source)
  data.effectAllowed = 'copy'
  const image = e.target instanceof Element ? (e.target instanceof HTMLImageElement ? e.target : e.target.querySelector('img')) : null
  if (!image) return
  // A small copy, as a full-size picture would hide the properties under it
  const ghost = document.createElement('div')
  ghost.className = 'reves-drag-picture'
  const small = image.cloneNode() as HTMLImageElement
  small.removeAttribute('style')
  small.removeAttribute('class')
  ghost.append(small)
  document.body.append(ghost)
  data.setDragImage(ghost, -10, -10)
  setTimeout(() => ghost.remove())
}

/** [[name]] for a file, or the address of a web picture */
export function linkTo(source: string, files: VaultFile[]): string {
  if (/^https?:/i.test(source)) return source
  const file = files.find((f) => isSamePath(f.path, source))
  return `[[${file ? targetOf(file, files) : (source.replace(/\\/g, '/').split('/').pop() ?? source).replace(/\.(md|markdown)$/i, '')}]]`
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** A screenshot has no name of its own, so it gets the time, as in Obsidian */
function nameOf(file: File, pasted: boolean): string {
  if (!pasted || !/^image\.\w+$/i.test(file.name)) return file.name
  const d = new Date()
  const stamp = [d.getFullYear(), d.getMonth() + 1, d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()].map(pad).join('')
  return `Pasted image ${stamp}.${file.name.split('.').pop()}`
}

/** Saves files beside the note and gives the name to link each of them with. Throws with a message. */
export async function attachFiles(notePath: string, files: File[], pasted = false): Promise<string[]> {
  const saved: string[] = []
  for (const file of files) {
    const res = await window.reves.index.attachFile(notePath, nameOf(file, pasted), file)
    if (!res.ok || !res.data) throw new Error(res.error ?? `"${file.name}" could not be saved.`)
    saved.push(res.data)
  }
  const all = (await window.reves.index.listFiles()).data ?? []
  return saved.map((relative) => {
    const file = all.find((f) => f.relativePath.replace(/\\/g, '/') === relative)
    return file ? targetOf(file, all) : relative
  })
}

/** Files on the clipboard. Text wins: copied table cells also come with a picture of themselves. */
export function pastedFiles(data: DataTransfer | null): File[] {
  if (!data || data.getData('text/plain').trim()) return []
  return [...data.files]
}
