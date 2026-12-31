import { create } from 'zustand'
import { useAppStore } from '@/store/useAppStore'
import { cleanWord, type Language } from './wiktionary'

const SAVED = 'reves-dictionary'
interface Saved {
  lang: Language
  recent: Array<{ word: string; lang: Language }>
}

function saved(): Saved {
  try {
    const data = JSON.parse(localStorage.getItem(SAVED) ?? '') as Saved
    if ((data.lang === 'en' || data.lang === 'fr') && Array.isArray(data.recent)) return data
  } catch {
    // Nothing saved yet
  }
  return { lang: 'en', recent: [] }
}

interface Dictionary extends Saved {
  /** Whether the sidebar shows the dictionary instead of the files */
  open: boolean
  /** The word being shown, or empty */
  word: string
  search: (word: string, lang?: Language) => void
}

export const useDictionary = create<Dictionary>((set, get) => ({
  ...saved(),
  open: false,
  word: '',
  search: (text, lang = get().lang) => {
    const word = cleanWord(text, lang)
    const others = get().recent.filter((r) => r.word !== word || r.lang !== lang)
    set({ word, lang, recent: word ? [{ word, lang }, ...others].slice(0, 12) : others })
    localStorage.setItem(SAVED, JSON.stringify({ lang, recent: get().recent }))
  }
}))

/** Shows the dictionary in the sidebar, with a word if one is given */
export function openDictionary(word?: string, lang?: Language): void {
  if (word !== undefined) useDictionary.getState().search(word, lang)
  useDictionary.setState({ open: true })
  const { config, updateSettings } = useAppStore.getState()
  if (!config.settings.sidebarOpen) void updateSettings({ sidebarOpen: true })
}
