/** A saved login as the app's window sees it. The password itself stays in the main process. */
export interface Login {
  id: string
  /** The exact website, such as https://example.com */
  site: string
  user: string
}

export interface Passwords {
  on: boolean
  logins: Login[]
  /** Websites that never offer to save */
  never: string[]
  /** The saved passwords could not be read, so this is a new, empty list */
  damaged: boolean
}

/** A login that was just used and can be saved */
export interface LoginOffer {
  id: number
  site: string
  user: string
  kind: 'new' | 'update'
}

/** Saved logins for the field the user is in */
export interface LoginMenu {
  /** Where the field is, in the page's own area */
  field: { x: number; y: number; width: number; height: number }
  logins: Login[]
}

export type LoginMenuKey = 'next' | 'previous' | 'pick'

/* Between the main process and the script in web pages. Only these two may use the values below:
   a value shared with the app's own preload would become a separate file, which a sandbox cannot load. */

export const PAGE_TO_MAIN = 'reves-login:from-page'
export const MAIN_TO_PAGE = 'reves-login:to-page'

/** What a page tells the main process */
export type PageMessage =
  | { type: 'field'; field: LoginMenu['field'] }
  | { type: 'close' }
  | { type: 'key'; key: LoginMenuKey }
  /** Sent off by the user. Without a password when a website asks for the name first. */
  | { type: 'used'; user: string; password: string; changed: boolean }
  /** Whether the page still asks for a password */
  | { type: 'settled'; asking: boolean }

/** What the main process tells a page */
export type PageOrder = { type: 'open'; open: boolean } | { type: 'fill'; site: string; user: string; password: string }
