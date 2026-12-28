/** Media of a workspace's flashcards: reves-file://flashcards/<workspace id>/<file name> */
export const FLASHCARDS_HOST = 'flashcards'

export type Ease = 1 | 2 | 3 | 4

export interface Counts {
  fresh: number
  learning: number
  due: number
}

export interface DeckRow extends Counts {
  id: number
  /** Full name, with "::" between a deck and its subdeck */
  name: string
  collapsed: boolean
  hasChildren: boolean
  /** Cards in this deck and its subdecks */
  total: number
}

export interface DeckOverview {
  decks: DeckRow[]
  all: Counts
  today: { cards: number; ms: number }
}

/** Options shared by every deck that uses the preset */
export interface Preset {
  id: number
  name: string
  newPerDay: number
  reviewsPerDay: number
  /** Minutes */
  learningSteps: number[]
  relearningSteps: number[]
  /** Days */
  graduatingInterval: number
  easyInterval: number
  maximumInterval: number
  minimumInterval: number
  /** 2.5 means an interval grows two and a half times with every Good */
  startingEase: number
  easyBonus: number
  hardInterval: number
  intervalModifier: number
  /** Share of the interval that is kept after forgetting a card, 0 to 1 */
  lapseInterval: number
  leechThreshold: number
  leechSuspend: boolean
  randomNewOrder: boolean
  newCards: 'mixed' | 'after' | 'before'
  burySiblings: boolean
  autoplay: boolean
  replayQuestion: boolean
}

/** Null: the limit of the preset applies */
export interface DeckLimits {
  newPerDay: number | null
  reviewsPerDay: number | null
  newToday: number | null
  reviewsToday: number | null
}

export interface DeckOptions {
  deck: { id: number; name: string; presetId: number }
  limits: DeckLimits
  presets: Array<Preset & { decks: number }>
}

/** What a card plays: file names, in order. Buttons in the text point at them by number. */
export interface CardSide {
  html: string
  sounds: string[]
}

export interface StudyCard {
  id: number
  noteId: number
  deck: string
  css: string
  /** Number of the card type, from 1, which cards can style by */
  ord: number
  question: CardSide
  answer: CardSide
  /** Text to type, for cards that ask for it */
  typed: string | null
  autoplay: boolean
  replayQuestion: boolean
  kind: 'fresh' | 'learning' | 'due'
  /** Next interval for Again, Hard, Good and Easy */
  intervals: [string, string, string, string]
}

export interface StudyState {
  card: StudyCard | null
  counts: Counts
  canUndo: boolean
  /** Seconds until the next learning card, when only those are left for today */
  waiting: number | null
  /** Cards that the daily limits hold back */
  held: { fresh: number; due: number }
}

export interface NoteType {
  id: number
  name: string
  cloze: boolean
  fields: string[]
  cards: string[]
}

export interface NoteDraft {
  id: number | null
  typeId: number
  deckId: number
  fields: string[]
  tags: string[]
}

export interface NotePreview {
  css: string
  cards: Array<{ name: string; ord: number; question: CardSide; answer: CardSide; typed: string | null }>
}

export interface CardRow {
  id: number
  noteId: number
  text: string
  deck: string
  type: string
  due: string
  suspended: boolean
}

export interface ImportResult {
  added: number
  updated: number
  unchanged: number
  cards: number
  media: number
  /** Files the package lists but does not contain, or that could not be saved */
  missing: string[]
  decks: string[]
}

export interface ExportChoice {
  deckId: number | null
  progress: boolean
  media: boolean
}

/** Everything the Flashcards tab can ask for */
export interface FlashcardCalls {
  overview: () => DeckOverview
  createDeck: (name: string) => number
  renameDeck: (id: number, name: string) => void
  deleteDeck: (id: number) => number
  collapseDeck: (id: number, collapsed: boolean) => void
  options: (deckId: number) => DeckOptions
  saveOptions: (deckId: number, presetId: number, presets: Preset[], limits: DeckLimits) => void
  study: (deckId: number | null) => StudyState
  answer: (deckId: number | null, cardId: number, ease: Ease, ms: number) => StudyState
  undo: (deckId: number | null) => StudyState
  bury: (deckId: number | null, cardId: number) => StudyState
  /** `studying`: Undo on the study page can take it back */
  suspend: (cardIds: number[], suspended: boolean, studying: boolean) => void
  noteTypes: () => NoteType[]
  note: (id: number) => NoteDraft
  saveNote: (draft: NoteDraft) => { id: number; cards: number }
  isDuplicate: (draft: NoteDraft) => boolean
  preview: (draft: NoteDraft) => NotePreview
  deleteNotes: (ids: number[]) => void
  moveCards: (cardIds: number[], deckId: number) => void
  browse: (deckId: number | null, query: string, offset: number) => { rows: CardRow[]; total: number }
}

export type FlashcardCall = keyof FlashcardCalls
