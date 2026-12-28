import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react'
import { useAppStore } from '@/store/useAppStore'
import { complain, mediaBase } from './flashcardStore'

export interface CardFieldsHandle {
  values: () => string[]
  setValues: (values: string[]) => void
  command: (name: string) => void
  /** Hides the selected words. `again` gives them the number of the last ones. */
  cloze: (again: boolean) => void
  addFiles: (files: Array<{ name: string; file: File | Blob }>) => Promise<void>
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|bmp|avif|ico)$/i
const SOUND = /\.(mp3|wav|flac|ogg|oga|opus|m4a|aac|mp4|m4v|webm|mkv|mov|ogv|avi|wma|aiff?|3gp|amr)$/i

const CSS = `
* { box-sizing: border-box; }
html { background: transparent; }
body { margin: 0; padding: 1px; font: 14px/1.55 var(--ui); color: var(--fg); }
label { display: block; margin: 0 0 4px; font-size: 12px; color: var(--soft); }
.f { min-height: 40px; max-height: 260px; overflow-y: auto; margin-bottom: 12px; padding: 8px 10px; border: 1px solid var(--line); border-radius: 6px; background: var(--input); outline: none; overflow-wrap: anywhere; }
.f:focus { border-color: var(--accent); }
.f img { max-width: 100%; max-height: 150px; vertical-align: middle; }
.f.is-drop { outline: 2px dashed var(--accent); }
a { color: var(--accent); }
`

const escape = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const isLocal = (src: string): boolean => Boolean(src) && !/^[a-z][a-z\d+.-]*:/i.test(src)

/** Anki keeps names as they are; a page needs # and % in them encoded */
function toPage(doc: Document, html: string): DocumentFragment {
  const box = doc.createElement('template')
  box.innerHTML = html
  box.content.querySelectorAll('[src]').forEach((el) => {
    const src = el.getAttribute('src') ?? ''
    if (isLocal(src)) el.setAttribute('src', encodeURIComponent(src))
  })
  return box.content
}

function fromPage(field: Element): string {
  // In a page that loads nothing
  const copy = document.implementation.createHTMLDocument('').importNode(field, true)
  copy.querySelectorAll('[src]').forEach((el) => {
    const src = el.getAttribute('src') ?? ''
    if (!isLocal(src)) return
    try {
      el.setAttribute('src', decodeURIComponent(src))
    } catch {
      // Not encoded
    }
  })
  const html = copy.innerHTML.trim()
  return /^(<div>)?(<br>)?(<\/div>)?$/.test(html) ? '' : html
}

const KEEP = new Set('B STRONG I EM U S SUB SUP BR DIV P UL OL LI A IMG TABLE THEAD TBODY TR TD TH CODE PRE RUBY RT RB BLOCKQUOTE H1 H2 H3 H4'.split(' '))

/** Pasted text without the styles of the page that it comes from. `base` is where this workspace's own pictures are. */
function cleaned(html: string, base: string): string {
  const { body } = new DOMParser().parseFromString(html, 'text/html')
  const clean = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = escape(node.textContent ?? '')
      return node.parentElement?.closest('pre') ? text : text.replace(/\s*\n\s*/g, ' ')
    }
    if (!(node instanceof Element) || /^(SCRIPT|STYLE|TITLE|META|LINK)$/.test(node.tagName)) return ''
    const inner = [...node.childNodes].map(clean).join('')
    const tag = node.tagName.toLowerCase()
    if (!KEEP.has(node.tagName)) return inner
    if (tag === 'br') return '<br>'
    if (tag === 'img') {
      const src = node.getAttribute('src') ?? ''
      // Cut or copied from a card: by its name again
      if (src.startsWith(base)) return `<img src="${escape(decodeURIComponent(src.slice(base.length)))}">`
      return /^https:/i.test(src) ? `<img src="${escape(src)}">` : ''
    }
    const href = tag === 'a' ? node.getAttribute('href') ?? '' : ''
    return `<${tag}${/^https?:/i.test(href) ? ` href="${escape(href)}"` : ''}>${inner}</${tag}>`
  }
  return [...body.childNodes].map(clean).join('').trim()
}

/** The fields of a card as rich text, in a frame so that their styles stay inside */
export const CardFields = forwardRef<CardFieldsHandle, { names: string[]; onInput: () => void; onSubmit: () => void; onEscape: () => void }>(function CardFields({ names, onInput, onSubmit, onEscape }, ref) {
  const workspaceId = useAppStore((s) => s.activeWorkspace?.id ?? '')
  const frame = useRef<HTMLIFrameElement>(null)
  const [doc, setDoc] = useState<Document | null>(null)
  const [height, setHeight] = useState(150)
  const wanted = useRef<string[]>([])
  const last = useRef(0)
  const calls = useRef({ onInput, onSubmit, onEscape })
  calls.current = { onInput, onSubmit, onEscape }

  const key = names.join('\u0000')
  const shell = useMemo(() => {
    const root = getComputedStyle(document.documentElement)
    const v = (name: string): string => root.getPropertyValue(name)
    const vars = `--fg:${v('--fg-primary')};--soft:${v('--fg-secondary')};--line:${v('--border-default')};--input:${v('--bg-input')};--accent:${v('--accent')};--ui:${v('--font-ui')};color-scheme:${root.colorScheme}`
    const fields = key.split('\u0000').map((n, i) => `<label>${escape(n)}</label><div class="f" contenteditable="true" role="textbox" aria-multiline="true" aria-label="${escape(n)}" data-i="${i}"></div>`)
    return `<!doctype html><html><head><meta charset="utf-8"><base href="${mediaBase(workspaceId)}"><style>:root{${vars}}${CSS}</style></head><body>${fields.join('')}</body></html>`
  }, [key, workspaceId])

  const fields = (d = doc): HTMLElement[] => [...(d?.querySelectorAll<HTMLElement>('.f') ?? [])]
  const fill = (d: Document): void => fields(d).forEach((f, i) => f.replaceChildren(toPage(d, wanted.current[i] ?? '')))

  const insert = (html: string): void => {
    const field = fields()[last.current]
    if (!doc || !field) return
    if (doc.activeElement !== field) {
      field.focus()
      doc.getSelection()?.selectAllChildren(field)
      doc.getSelection()?.collapseToEnd()
    }
    const box = doc.createElement('div')
    box.append(toPage(doc, html))
    doc.execCommand('insertHTML', false, box.innerHTML)
  }

  const addFiles: CardFieldsHandle['addFiles'] = async (files) => {
    for (const { name, file } of files) {
      const image = IMAGE.test(name)
      if (!image && !SOUND.test(name)) {
        complain(new Error(`"${name}" is not a picture, a sound or a video.`))
        continue
      }
      const res = await window.reves.flashcards.addMedia(name, file)
      if (!res.ok || !res.data) complain(new Error(res.error ?? 'The file could not be added.'))
      else insert(image ? `<img src="${escape(res.data)}">` : `[sound:${escape(res.data)}]`)
    }
  }
  const addRef = useRef(addFiles)
  addRef.current = addFiles
  const insertRef = useRef(insert)
  insertRef.current = insert

  const cloze = (again: boolean): void => {
    const picked = doc?.getSelection()
    if (!doc || !picked?.rangeCount) return
    const numbers = fields().flatMap((f) => [...(f.textContent ?? '').matchAll(/\{\{c(\d+)::/g)].map((m) => Number(m[1])))
    const highest = Math.max(0, ...numbers)
    const box = doc.createElement('div')
    box.append(picked.getRangeAt(0).cloneContents())
    doc.execCommand('insertHTML', false, `{{c${Math.max(1, again ? highest : highest + 1)}::${box.innerHTML}}}`)
  }
  const clozeRef = useRef(cloze)
  clozeRef.current = cloze

  useImperativeHandle(ref, () => ({
    values: () => (doc ? fields().map(fromPage) : wanted.current),
    setValues: (values) => {
      wanted.current = values
      if (doc) {
        fill(doc)
        last.current = 0
        fields()[0]?.focus()
      }
    },
    command: (name) => {
      fields()[last.current]?.focus()
      doc?.execCommand(name)
    },
    cloze,
    addFiles
  }))

  useEffect(() => {
    if (!doc) return undefined
    fill(doc)
    fields()[0]?.focus()
    const measure = new ResizeObserver(() => setHeight(Math.ceil(doc.body.getBoundingClientRect().height) + 2))
    measure.observe(doc.body)
    const fieldOf = (e: Event): HTMLElement | null => (e.target as Element).closest?.<HTMLElement>('.f') ?? null
    const listeners: Record<string, (e: never) => void> = {
      input: () => calls.current.onInput(),
      focusin: (e: FocusEvent) => { last.current = Number(fieldOf(e)?.dataset.i ?? last.current) },
      keydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') calls.current.onEscape()
        else if (e.ctrlKey && e.key === 'Enter') { e.preventDefault(); calls.current.onSubmit() }
        else if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === 'c') { e.preventDefault(); clozeRef.current(e.altKey) }
      },
      paste: (e: ClipboardEvent) => {
        e.preventDefault()
        const data = e.clipboardData!
        const html = cleaned(data.getData('text/html'), mediaBase(workspaceId))
        const files = [...data.files]
        // A copied picture comes both as a file and as a link to its page
        if (files.length && !html.replace(/<img src="https:[^>]*>/gi, '').trim()) {
          const named = files.map((file) => ({ file, name: /^image\.\w+$/.test(file.name) ? `paste-${Date.now()}.${file.name.split('.').pop()}` : file.name }))
          void addRef.current(named)
        } else if (html) insertRef.current(html)
        else doc.execCommand('insertText', false, data.getData('text/plain'))
      },
      dragover: (e: DragEvent) => {
        if (!e.dataTransfer?.types.includes('Files')) return
        e.preventDefault()
        fields(doc).forEach((f) => f.classList.toggle('is-drop', f === fieldOf(e)))
      },
      dragleave: () => fields(doc).forEach((f) => f.classList.remove('is-drop')),
      drop: (e: DragEvent) => {
        fields(doc).forEach((f) => f.classList.remove('is-drop'))
        if (!e.dataTransfer?.files.length) return
        e.preventDefault()
        last.current = Number(fieldOf(e)?.dataset.i ?? last.current)
        void addRef.current([...e.dataTransfer.files].map((file) => ({ file, name: file.name })))
      },
      click: (e: MouseEvent) => (e.target as Element).closest('a') && e.preventDefault()
    }
    Object.entries(listeners).forEach(([name, run]) => doc.addEventListener(name, run as EventListener))
    return () => {
      measure.disconnect()
      Object.entries(listeners).forEach(([name, run]) => doc.removeEventListener(name, run as EventListener))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc])

  return <iframe ref={frame} className="fc-fields" title="Card" sandbox="allow-same-origin" srcDoc={shell} style={{ height }} onLoad={() => setDoc(frame.current?.contentDocument ?? null)} />
})
