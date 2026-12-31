/**
 * Runs in every website, in a world of its own that the website cannot reach. It notices login
 * fields and fills them. It never holds a saved password, except the one the user just picked.
 */
import { ipcRenderer } from 'electron'
import './wordPicker'
import { MAIN_TO_PAGE, PAGE_TO_MAIN, type LoginMenuKey, type PageMessage, type PageOrder } from '@shared/passwords'

const tell = (message: PageMessage): void => ipcRenderer.send(PAGE_TO_MAIN, message)

/* ---- Finding login fields ---- */

type Scope = HTMLFormElement | Document | ShadowRoot
const LOGIN_NAME = /user|login|identifier|account/i
const LOGIN_PAGE = /log-?in|sign-?in|auth|account|session/i

const scopeOf = (input: HTMLInputElement): Scope => input.form ?? (input.getRootNode() as Document | ShadowRoot)
const inputsIn = (scope: Scope): HTMLInputElement[] => [...scope.querySelectorAll('input')].filter((i) => scopeOf(i) === scope)
const isShown = (el: HTMLElement): boolean => {
  const { width, height } = el.getBoundingClientRect()
  return width > 1 && height > 1 && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
}
const canType = (input: HTMLInputElement): boolean => !input.disabled && !input.readOnly && isShown(input)

/** Fields that were a password once stay one, also while the website shows what was typed */
const passwords = new WeakSet<HTMLInputElement>()
const isPassword = (input: HTMLInputElement): boolean => {
  if (input.type === 'password' && !/one-time-code|cc-/.test(input.autocomplete)) passwords.add(input)
  return passwords.has(input)
}
const isNew = (input: HTMLInputElement): boolean => input.autocomplete.includes('new-password')
const isName = (input: HTMLInputElement): boolean => ['text', 'email', 'tel'].includes(input.type) && !isPassword(input)

/** The field for the name: the one marked as such, or the last one before the password */
function nameField(scope: Scope): HTMLInputElement | null {
  const inputs = inputsIn(scope)
  const marked = inputs.find((i) => isName(i) && i.autocomplete.includes('username'))
  if (marked) return marked
  const at = inputs.findIndex(isPassword)
  if (at >= 0) return inputs.slice(0, at).filter((i) => isName(i) && isShown(i)).pop() ?? null
  // Many websites ask for the name first and for the password on the next page
  const shown = inputs.filter((i) => isName(i) && isShown(i))
  if (shown.length !== 1) return null
  const [only] = shown
  return LOGIN_NAME.test(`${only.name} ${only.id}`) || (only.type === 'email' && LOGIN_PAGE.test(location.pathname + location.hostname)) ? only : null
}

/** Whether saved logins belong here. A new password being chosen is not a login. */
function isLoginField(input: HTMLInputElement): boolean {
  if (!canType(input)) return false
  const scope = scopeOf(input)
  if (isPassword(input)) return !isNew(input)
  if (nameField(scope) !== input) return false
  const asked = inputsIn(scope).filter((i) => isPassword(i) && isShown(i))
  return asked.length === 0 || asked.some((i) => !isNew(i))
}

function shownPassword(root: Document | ShadowRoot = document): boolean {
  return [...root.querySelectorAll('input')].some((i) => isPassword(i) && isShown(i))
}

/* ---- The menu, which the app draws over the page ---- */

let field: HTMLInputElement | null = null
/** Still known after the menu closes, for when a login was picked */
let lastField: HTMLInputElement | null = null
let open = false
let moved = false

function ask(input: HTMLInputElement): void {
  const { left, top, width, height } = input.getBoundingClientRect()
  const { offsetLeft = 0, offsetTop = 0, scale = 1 } = window.visualViewport ?? {}
  field = lastField = input
  moved = false
  tell({ type: 'field', field: { x: (left - offsetLeft) * scale, y: (top - offsetTop) * scale, width: width * scale, height: height * scale } })
}
function close(): void {
  if (field) tell({ type: 'close' })
  field = null
  open = false
}

const targetOf = (event: Event): HTMLInputElement | null => {
  const target = event.composedPath()[0]
  return target instanceof HTMLInputElement ? target : null
}

let tabbedAt = 0
window.addEventListener('pointerdown', (e) => e.isTrusted && targetOf(e) !== field && close(), true)
window.addEventListener(
  'click',
  (e) => {
    const input = e.isTrusted ? targetOf(e) : null
    if (input && isLoginField(input)) ask(input)
  },
  true
)
window.addEventListener(
  'focusin',
  (e) => {
    const input = targetOf(e)
    if (input !== field) close()
    if (input && Date.now() - tabbedAt < 300 && isLoginField(input)) ask(input)
  },
  true
)
window.addEventListener('input', (e) => e.isTrusted && close(), true)
window.addEventListener('scroll', close, true)
window.addEventListener('resize', close)
window.addEventListener('blur', () => {
  // The app closes its own menu: this may be the click that picks from it
  field = null
  open = false
})
window.addEventListener(
  'keydown',
  (e) => {
    if (!e.isTrusted || e.isComposing) return
    if (e.key === 'Tab') tabbedAt = Date.now()
    const input = targetOf(e)
    if (!open) {
      if (e.key === 'ArrowDown' && input && isLoginField(input)) ask(input)
      return
    }
    const key: LoginMenuKey | null = e.key === 'ArrowDown' ? 'next' : e.key === 'ArrowUp' ? 'previous' : e.key === 'Enter' && moved ? 'pick' : null
    if (key) {
      moved = true
      tell({ type: 'key', key })
    } else if (e.key === 'Escape') close()
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
  },
  true
)

/** Typed the way a person would, so that the website notices */
function type(input: HTMLInputElement, value: string): void {
  input.focus()
  input.value = value
  input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertReplacementText', data: value }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

ipcRenderer.on(MAIN_TO_PAGE, (_event, order: PageOrder) => {
  if (order.type === 'open') {
    open = order.open && field !== null
    return
  }
  close()
  if (order.site !== location.origin || !lastField?.isConnected) return
  const scope = scopeOf(lastField)
  const password = isPassword(lastField) ? lastField : inputsIn(scope).find((i) => isPassword(i) && !isNew(i) && canType(i))
  const name = isPassword(lastField) ? nameField(scope) : lastField
  if (name && canType(name) && order.user) type(name, order.user)
  if (password && canType(password)) type(password, order.password)
})

/* ---- Noticing that a login was used ---- */

let sent = ''
let watching = 0

/** The password that counts, when there are several: the new one */
function chosen(filled: HTMLInputElement[]): string {
  const fresh = filled.find(isNew)
  if (fresh) return fresh.value
  const values = filled.map((i) => i.value)
  return values.find((v, i) => values.indexOf(v) !== i) ?? values[values.length - 1] ?? ''
}

function used(scope: Scope): void {
  const inputs = inputsIn(scope)
  const filled = inputs.filter((i) => isPassword(i) && i.value)
  const name = nameField(scope)
  const user = (name ?? inputs.find((i) => i.type === 'hidden' && i.autocomplete.includes('username')))?.value.trim() ?? ''
  const password = chosen(filled)
  if (!password && !(user && name)) return
  const key = JSON.stringify([user, password])
  if (key === sent) return
  sent = key
  setTimeout(() => (sent = ''), 1500) // One click on a button also sends the form
  const changed = filled.length > 1 || filled.some(isNew)
  tell({ type: 'used', user, password, changed })
  if (password) watch()
}

/** Websites that never load a new page: the login worked when the password field is gone */
function watch(): void {
  clearInterval(watching)
  let left = 30
  watching = window.setInterval(() => {
    const asking = shownPassword()
    if (!asking || --left <= 0) clearInterval(watching)
    if (!asking) tell({ type: 'settled', asking })
  }, 500)
}

window.addEventListener('submit', (e) => e.isTrusted && e.target instanceof HTMLFormElement && used(e.target), true)
window.addEventListener(
  'keydown',
  (e) => {
    const input = e.isTrusted && e.key === 'Enter' ? targetOf(e) : null
    if (input && (isPassword(input) || nameField(scopeOf(input)) === input)) used(scopeOf(input))
  },
  true
)
window.addEventListener(
  'click',
  (e) => {
    if (!e.isTrusted) return
    const button = e.composedPath().find((el): el is HTMLElement => el instanceof HTMLElement && el.matches('button, input[type=submit], input[type=button], input[type=image], [role=button]'))
    if (!button) return
    const form = button.closest('form')
    // Such as the button that shows the password
    if (form && button instanceof HTMLButtonElement && button.type !== 'submit') return
    const scope = form ?? (button.getRootNode() as Document | ShadowRoot)
    if (form || inputsIn(scope).some((i) => isPassword(i) && i.value)) used(scope)
  },
  true
)

window.addEventListener('load', () => setTimeout(() => tell({ type: 'settled', asking: shownPassword() }), 700))
