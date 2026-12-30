export type CommandId = 'insert-template' | 'insert-date' | 'insert-time' | 'browser-notes'

/** Commands that can be given a hotkey in Settings. None has one until the user sets it. */
export const COMMANDS: Array<{ id: CommandId; label: string; description: string }> = [
  { id: 'insert-template', label: 'Insert template', description: 'Opens your templates, to add one to the note you are in.' },
  { id: 'insert-date', label: 'Insert current date', description: 'Uses the date format from the Templates page.' },
  { id: 'insert-time', label: 'Insert current time', description: 'Uses the time format from the Templates page.' },
  { id: 'browser-notes', label: 'Notes beside a web page', description: 'Shows or hides the note next to the page you are reading.' }
]

/** Shortcuts that are always there */
export const BUILT_IN: Array<{ keys: string[]; label: string }> = [
  { keys: ['Ctrl+S'], label: 'Save note' },
  { keys: ['Ctrl+E'], label: 'Switch between Live, Source and Read while editing' },
  { keys: ['Ctrl+B'], label: 'Bold in a note, otherwise show or hide the sidebar' },
  { keys: ['Ctrl+I'], label: 'Italic' },
  { keys: ['Ctrl+K'], label: 'Add a link' },
  { keys: ['Ctrl+F'], label: 'Search and replace in a note' },
  { keys: ['Ctrl+W'], label: 'Close tab' },
  { keys: ['Ctrl+,'], label: 'Open Settings' },
  { keys: ['Alt+Left', 'Alt+Right'], label: 'Back and forward' },
  { keys: ['Ctrl+1', 'Ctrl+2', 'Ctrl+3', 'Ctrl+4', 'Ctrl+5', 'Ctrl+6', 'Ctrl+7', 'Ctrl+8', 'Ctrl+9'], label: 'Open a page from the left bar' },
  { keys: ['Ctrl+T'], label: 'New web page, while browsing' },
  { keys: ['Ctrl+L'], label: 'Go to the address bar, while browsing' },
  { keys: ['Ctrl+H'], label: 'History, while browsing' }
]

/** Used by Windows, the window itself or text editing, so they cannot be given away */
const RESERVED =
  'Ctrl+A Ctrl+C Ctrl+V Ctrl+Shift+V Ctrl+X Ctrl+Y Ctrl+Z Ctrl+Shift+Z Ctrl+R Ctrl+Shift+R Ctrl+Shift+I Ctrl+M Ctrl+Q Ctrl+0 Ctrl+- Ctrl+= Ctrl++ Ctrl+Shift++ Ctrl+Enter Ctrl+Left Ctrl+Right Ctrl+Up Ctrl+Down Ctrl+Home Ctrl+End Ctrl+Backspace Ctrl+Delete Ctrl+Shift+Left Ctrl+Shift+Right Alt+Up Alt+Down Alt+F4 Alt+Tab Alt+Space Ctrl+Space Ctrl+Alt+Delete F11'.split(' ')

const NAMES: Record<string, string> = {
  ' ': 'Space', ArrowLeft: 'Left', ArrowRight: 'Right', ArrowUp: 'Up', ArrowDown: 'Down'
}

/** The combination as text, such as "Ctrl+Shift+T". Null while only modifiers are held. */
export function hotkeyOf(e: KeyboardEvent): string | null {
  // AltGr types characters on many keyboards, and reports itself as Ctrl+Alt
  if (e.isComposing || e.getModifierState('AltGraph')) return null
  if (['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(e.key)) return null
  let key: string
  const digit = e.code.match(/^Digit(\d)$/)
  if (/^[a-z]$/i.test(e.key)) key = e.key.toUpperCase()
  else if (digit) key = digit[1]
  else if (/^Key[A-Z]$/.test(e.code)) key = e.code[3]
  else if (e.key === 'Dead' || e.key === 'Unidentified') return null
  else key = NAMES[e.key] ?? e.key
  return [e.ctrlKey && 'Ctrl', e.metaKey && 'Win', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+')
}

/** Why a combination cannot be used for a command, or null if it can */
export function hotkeyProblem(keys: string, id: CommandId, current: Record<string, string>): string | null {
  const parts = keys.split('+')
  if (parts.includes('Win')) return 'Windows keeps combinations with the Windows key for itself.'
  if (!parts.includes('Ctrl') && !parts.includes('Alt') && !/^(Shift\+)?F\d+$/.test(keys)) {
    return 'Add Ctrl or Alt, or use a function key, so that typing still works.'
  }
  const builtIn = BUILT_IN.find((b) => b.keys.includes(keys))
  if (builtIn) return `${keys} is already used: ${builtIn.label}.`
  if (RESERVED.includes(keys)) return `${keys} is already used by Windows or for editing text.`
  const other = COMMANDS.find((c) => c.id !== id && current[c.id] === keys)
  return other ? `${keys} is already used: ${other.label}.` : null
}

/** While a hotkey is being recorded, pressing one must not run it */
export const recorder = { active: false }

export function listenForHotkeys(
  getHotkeys: () => Record<string, string>,
  isBlocked: () => boolean,
  run: (id: CommandId) => void
): () => void {
  const onKey = (e: KeyboardEvent): void => {
    if (recorder.active) return
    const keys = hotkeyOf(e)
    if (!keys) return
    const hotkeys = getHotkeys()
    const command = COMMANDS.find((c) => hotkeys[c.id] === keys)
    if (!command) return
    e.preventDefault()
    e.stopPropagation()
    if (!e.repeat && !isBlocked()) run(command.id)
  }
  // Capturing, so this also works while typing in a note
  window.addEventListener('keydown', onKey, true)
  return () => window.removeEventListener('keydown', onKey, true)
}
