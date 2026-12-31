/** Runs beside the login helper in every website. It notices highlighted words, for the dictionary. */
import { ipcRenderer } from 'electron'
import { isLookable, WORD_CHANNEL, type PickedWord } from '@shared/dictionary'

let shown = false
const tell = (word: PickedWord | null): void => {
  if (!word && !shown) return
  shown = Boolean(word)
  ipcRenderer.send(WORD_CHANNEL, word)
}

function read(): void {
  const selection = getSelection()
  const text = selection?.toString().trim() ?? ''
  if (!selection?.rangeCount || !isLookable(text)) return tell(null)
  const node = selection.anchorNode
  const element = node instanceof Element ? node : node?.parentElement
  // What someone is writing is left alone
  if (!element || element.closest('input, textarea') || (element as HTMLElement).isContentEditable) return tell(null)
  const { x, y, width, height } = selection.getRangeAt(0).getBoundingClientRect()
  if (width <= 0) return tell(null)
  tell({ text, lang: (element.closest('[lang]')?.getAttribute('lang') ?? '').slice(0, 20), x, y, width, height })
}

window.addEventListener('mouseup', (e) => e.isTrusted && e.button === 0 && setTimeout(read), true)
window.addEventListener('mousedown', () => tell(null), true)
window.addEventListener('scroll', () => tell(null), { capture: true, passive: true })
window.addEventListener('keydown', (e) => e.key === 'Escape' && tell(null), true)
