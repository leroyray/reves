/** A web page tells the app which words were just highlighted on it */
export const WORD_CHANNEL = 'reves-dictionary:from-page'

export interface PickedWord {
  text: string
  /** The language the page says it is in, such as "fr-CA". Often empty. */
  lang: string
  /** Where the words are, in the page's own pixels */
  x: number
  y: number
  width: number
  height: number
}

/** Short enough to be a word or an expression, not a sentence */
export const isLookable = (text: string): boolean => {
  const words = text.trim()
  return words.length <= 60 && !/[\r\n\t]/.test(words) && /\p{L}/u.test(words) && words.split(/\s+/).length <= 4
}
