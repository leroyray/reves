import { create } from 'zustand'
import type { PdfPlace } from './pdfPane'

interface OpenPdf {
  path: string
  title: string
  place: PdfPlace
  /** Given the place where reading stopped, so the page it was opened from can follow */
  onClose: (place: PdfPlace) => void
}

interface Prefs {
  /** One unbroken column of pages instead of page by page */
  continuous: boolean
  dark: boolean
  side: 'pages' | 'outline' | null
}

const KEY = 'reves.pdfReader'

function readPrefs(): Prefs {
  const defaults: Prefs = { continuous: true, dark: false, side: 'pages' }
  try {
    return { ...defaults, ...(JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>) }
  } catch {
    return defaults
  }
}

export const usePdfReader = create<{ open: OpenPdf | null; prefs: Prefs }>(() => ({ open: null, prefs: readPrefs() }))

const applyDark = (): void => {
  document.documentElement.toggleAttribute('data-pdf-dark', usePdfReader.getState().prefs.dark)
}
applyDark()

export function setPdfPrefs(part: Partial<Prefs>): void {
  const prefs = { ...usePdfReader.getState().prefs, ...part }
  usePdfReader.setState({ prefs })
  localStorage.setItem(KEY, JSON.stringify(prefs))
  applyDark()
}

/** Fills the screen with the reader. If the screen cannot be taken over, it fills the window. */
export function openPdfFullscreen(open: OpenPdf): void {
  usePdfReader.setState({ open })
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
}

/** Where each PDF was left, until the app closes */
const places = new Map<string, PdfPlace>()
export const lastPlace = (key: string): PdfPlace | undefined => places.get(key)
export const rememberPlace = (key: string, place: PdfPlace): void => {
  places.set(key, place)
}
