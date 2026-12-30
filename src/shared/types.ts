export type ModuleId =
  | 'home'
  | 'notes'
  | 'graph'
  | 'media'
  | 'radio'
  | 'atlas'
  | 'browser'
  | 'flashcards'
  | 'brain'
  | 'settings'

export type ThemeMode = 'dark' | 'light' | 'system'
/** The overall look. Cyberpunk is always dark and has its own colours. */
export type UiTheme = 'default' | 'cyberpunk'
/** `auto` follows the theme: Space in Cyberpunk, Simple in Default */
export type GraphStyle = 'auto' | 'simple' | 'space' | 'ascii'
export type GraphNodeSize = 'file' | 'links' | 'uniform'

export type SortField = 'name' | 'modified' | 'size' | 'type'
export type SortOrder = 'asc' | 'desc'

export type DeleteMode = 'trash' | 'permanent'

export type NoteSidebar = 'properties' | 'backlinks' | 'closed'
export type EditorViewMode = 'live' | 'source' | 'reading'

export interface NoteMeta {
  path: string
  relativePath: string
  name: string
  stem: string
  folder: string
  tags: string[]
  frontmatter: Record<string, unknown>
  outgoingLinks: string[]
  headings: string[]
  wordCount: number
  size: number
  modifiedAt: number
}

/** One row of data available to .base views (notes and every other vault file). */
export interface VaultFile {
  path: string
  relativePath: string
  name: string
  stem: string
  folder: string
  ext: string
  size: number
  createdAt: number
  modifiedAt: number
  tags: string[]
  links: string[]
  properties: Record<string, unknown>
}

export interface BacklinkEntry {
  sourcePath: string
  sourceName: string
  sourceRelativePath: string
  line: number
  snippet: string
}

export interface VaultSearchHit {
  path: string
  relativePath: string
  name: string
  stem: string
  folder: string
  tags: string[]
  score: number
  snippet: string
}

export type SearchKind = 'note' | 'image' | 'pdf' | 'base' | 'other'

/** A file found by the vault search, ranked by how often the words appear in it. */
export interface MentionHit {
  path: string
  relativePath: string
  name: string
  ext: string
  folder: string
  kind: SearchKind
  mentions: number
  snippet: string
  modifiedAt: number
}

export interface MentionResults {
  hits: MentionHit[]
  total: number
  /** PDFs whose text has not been read yet */
  pendingPdfs: number
}

export interface VaultStats {
  notes: number
  openTasks: number
  doneTasks: number
}

export interface GraphNode {
  id: string
  label: string
  path?: string
  folder: string
  extension: string
  tags: string[]
  resolved: boolean
  degree: number
  size: number
}

export interface GraphEdge {
  source: string
  target: string
}

export interface GraphData {
  nodes: GraphNode[]
  edges: GraphEdge[]
  folders: string[]
  tags: string[]
  extensions: string[]
}

export interface Workspace {
  id: string
  name: string
  path: string
  createdAt: number
  lastOpenedAt: number
}

export interface FileNode {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  extension: string
  size: number
  modifiedAt: number
  children?: FileNode[]
}

export interface SearchResult {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  extension: string
  modifiedAt: number
}

export interface FileInfo {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  extension: string
  size: number
  createdAt: number
  modifiedAt: number
}

export interface TabItem {
  id: string
  kind: 'module' | 'file' | 'hub' | 'web'
  title: string
  moduleId?: ModuleId
  hubId?: string
  filePath?: string
  /** Address of a web page, or empty for a new one */
  url?: string
  pinned?: boolean
}

export interface LeafPane {
  type: 'leaf'
  id: string
  tabs: TabItem[]
  activeTabId: string | null
}

export interface SplitPane {
  type: 'split'
  id: string
  direction: 'horizontal' | 'vertical'
  children: LayoutNode[]
}

export type LayoutNode = LeafPane | SplitPane

export interface WorkspaceMetadata {
  pinnedPaths: string[]
  favoritePaths: string[]
  recentPaths: string[]
  expandedFolders: string[]
  layout: LayoutNode
  activePaneId: string
  updatedAt: number
}

export interface AppSettings {
  uiTheme: UiTheme
  theme: ThemeMode
  accentColor: string
  fontUi: string
  fontMono: string
  fontSize: number
  showHiddenFiles: boolean
  showFileExtensions: boolean
  hideMarkdownExtension: boolean
  deleteMode: DeleteMode
  defaultWorkspaceId: string | null
  defaultNewNoteFolder: string
  /** Folder for pasted, dropped and attached files, relative to the workspace. Null keeps them beside each note. */
  attachmentFolder: string | null
  sidebarOpen: boolean
  sidebarWidth: number
  sortBy: SortField
  sortOrder: SortOrder
  customCssEnabled: boolean
  enabledSnippets: string[]
  confirmOnRename: boolean
  bulkMoveConfirmThreshold: number
  editorDefaultMode: EditorViewMode
  /** What is open to the right of a note */
  noteSidebar: NoteSidebar
  autoSave: boolean
  autoSaveDelayMs: number
  editorLineNumbers: boolean
  spellcheckEnabled: boolean
  spellcheckLanguages: string[]
  clock24h: boolean
  /** Folder for daily notes, relative to the workspace. Null until the user picks one. */
  dailyNoteFolder: string | null
  /** Note used as the starting text of a daily note, relative to the workspace. */
  dailyNoteTemplate: string
  /** Folder whose notes are templates, relative to the workspace. Empty until the user picks one. */
  templateFolder: string
  /** Folder for notes about countries, relative to the workspace. Made when it is first needed. */
  atlasFolder: string
  /** How {{date}} and {{time}} are written in templates. Empty uses the standard format. */
  templateDateFormat: string
  templateTimeFormat: string
  /** Hotkeys the user has set, by command, such as "Alt+T" */
  hotkeys: Record<string, string>
  weekStartsMonday: boolean
  graphStyle: GraphStyle
  graphNodeSize: GraphNodeSize
  /** Random notes shine for a moment, in the Space and ASCII styles */
  graphGlitter: boolean
  /** Order of the module icons in the left rail. Empty uses the built-in order. */
  railOrder: string[]
}

export interface AppConfig {
  workspaces: Workspace[]
  activeWorkspaceId: string | null
  settings: AppSettings
}

export interface CssSnippet {
  name: string
  fileName: string
  path: string
  content: string
}

export interface FsChangeEvent {
  event: 'add' | 'addDir' | 'change' | 'unlink' | 'unlinkDir'
  path: string
  workspacePath: string
}

export interface OperationResult<T = void> {
  ok: boolean
  data?: T
  error?: string
  cancelled?: boolean
}

export interface InitialAppState {
  config: AppConfig
  activeWorkspace: Workspace | null
  metadata: WorkspaceMetadata | null
  snippets: CssSnippet[]
  userDataPath: string
  appVersion: string
  platform: NodeJS.Platform
}

export interface ModuleDefinition {
  id: ModuleId
  label: string
  description: string
  phase: number
  shortcut?: string
}

export const MODULES: ModuleDefinition[] = [
  {
    id: 'home',
    label: 'Home',
    description: 'Central dashboard with search, calendar, clock, and weather.',
    phase: 3,
    shortcut: 'Ctrl+1'
  },
  {
    id: 'notes',
    label: 'Notes',
    description: 'Markdown editor with live preview, wiki-links, frontmatter, and backlinks.',
    phase: 2,
    shortcut: 'Ctrl+2'
  },
  {
    id: 'graph',
    label: 'Graph View',
    description: 'Interactive 2D & optional 3D graph visualizing connections between notes.',
    phase: 2,
    shortcut: 'Ctrl+3'
  },
  {
    id: 'media',
    label: 'Music',
    description: 'Plays the audio embedded in your notes, listed by your bases.',
    phase: 5,
    shortcut: 'Ctrl+4'
  },
  {
    id: 'radio',
    label: 'Radio',
    description: 'Internet radio from around the world, as a list or on a globe.',
    phase: 5,
    shortcut: 'Ctrl+5'
  },
  {
    id: 'atlas',
    label: 'Atlas',
    description: 'A 3D globe with countries, weather, live feeds and your own notes.',
    phase: 6,
    shortcut: 'Ctrl+6'
  },
  {
    id: 'browser',
    label: 'Browser',
    description: 'Websites in tabs, with a note beside them.',
    phase: 5,
    shortcut: 'Ctrl+7'
  },
  {
    id: 'flashcards',
    label: 'Flashcards',
    description: 'Decks of cards, shown again just before you would forget them.',
    phase: 5,
    shortcut: 'Ctrl+8'
  },
  {
    id: 'brain',
    label: 'Brain Atlas',
    description: 'A 3D brain to explore, with sourced explanations of its parts and neurotransmitters.',
    phase: 6,
    shortcut: 'Ctrl+9'
  },
  {
    id: 'settings',
    label: 'Settings',
    description: 'Customize appearance, workspaces, safety rules, and CSS snippets.',
    phase: 1,
    shortcut: 'Ctrl+,'
  }
]

export const SPELLCHECK_LANGUAGES = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'fr', label: 'French' },
  { code: 'es', label: 'Spanish' },
  { code: 'de', label: 'German' },
  { code: 'it', label: 'Italian' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'pt-PT', label: 'Portuguese (Portugal)' },
  { code: 'nl', label: 'Dutch' },
  { code: 'pl', label: 'Polish' },
  { code: 'sv', label: 'Swedish' },
  { code: 'ru', label: 'Russian' }
]

export const ACCENT_PRESETS = [
  { name: 'Indigo', value: '#7c8cf5' },
  { name: 'Slate Blue', value: '#5b8def' },
  { name: 'Violet', value: '#9b7cf5' },
  { name: 'Teal', value: '#3ea89e' },
  { name: 'Sage', value: '#5ea878' },
  { name: 'Amber', value: '#d49a47' },
  { name: 'Rose', value: '#d66f80' },
  { name: 'Graphite', value: '#8d96a5' }
]

export const DEFAULT_SETTINGS: AppSettings = {
  uiTheme: 'default',
  theme: 'dark',
  accentColor: '#7c8cf5',
  fontUi: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif",
  fontMono: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace",
  fontSize: 13,
  showHiddenFiles: false,
  showFileExtensions: true,
  hideMarkdownExtension: true,
  deleteMode: 'trash',
  defaultWorkspaceId: null,
  defaultNewNoteFolder: '',
  attachmentFolder: null,
  sidebarOpen: true,
  sidebarWidth: 268,
  sortBy: 'name',
  sortOrder: 'asc',
  customCssEnabled: true,
  enabledSnippets: [],
  confirmOnRename: true,
  bulkMoveConfirmThreshold: 5,
  editorDefaultMode: 'reading',
  noteSidebar: 'properties',
  autoSave: true,
  autoSaveDelayMs: 900,
  editorLineNumbers: false,
  spellcheckEnabled: true,
  spellcheckLanguages: ['en-US', 'fr'],
  clock24h: true,
  dailyNoteFolder: null,
  dailyNoteTemplate: '',
  templateFolder: '',
  atlasFolder: 'Atlas',
  templateDateFormat: '',
  templateTimeFormat: '',
  hotkeys: {},
  weekStartsMonday: true,
  graphStyle: 'auto',
  graphNodeSize: 'file',
  graphGlitter: true,
  railOrder: []
}

export function createDefaultLayout(): LayoutNode {
  return {
    type: 'leaf',
    id: 'pane-root',
    tabs: [
      {
        id: 'tab-home',
        kind: 'module',
        title: 'Home',
        moduleId: 'home'
      }
    ],
    activeTabId: 'tab-home'
  }
}

export function createDefaultMetadata(): WorkspaceMetadata {
  return {
    pinnedPaths: [],
    favoritePaths: [],
    recentPaths: [],
    expandedFolders: [],
    layout: createDefaultLayout(),
    activePaneId: 'pane-root',
    updatedAt: Date.now()
  }
}
