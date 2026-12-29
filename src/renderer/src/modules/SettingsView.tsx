import { AtlasSettings } from './atlas/AtlasSettings'
import { useEffect, useState } from 'react'
import {
  Compass,
  Globe2,
  FolderOpen,
  Home,
  Keyboard,
  LayoutTemplate,
  FolderRoot,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Shield,
  Sliders,
  Sparkles,
  Trash2
} from 'lucide-react'
import { ACCENT_PRESETS, SPELLCHECK_LANGUAGES, type ThemeMode, type UiTheme } from '@shared/types'
import { useAppStore } from '@/store/useAppStore'
import { DEFAULT_DATE_FORMAT, DEFAULT_TIME_FORMAT, formatDate } from '@/utils/templateText'
import { SEARCH_ENGINES, type SearchEngine } from '@shared/browser'
import { useBrowser } from './browser/browserStore'
import { loadSites, useSites } from './browser/SiteAccess'
import { GuardSettings } from './browser/WebGuard'
import { PasswordSettings } from './browser/Passwords'
import { HotkeySettings } from './HotkeySettings'

type SettingsSection = 'appearance' | 'workspaces' | 'files' | 'home' | 'templates' | 'atlas' | 'browser' | 'hotkeys' | 'snippets' | 'about'

const FONT_UI_OPTIONS = [
  { label: 'Inter / System Sans', value: "'Inter', 'Segoe UI', system-ui, -apple-system, sans-serif" },
  { label: 'Segoe UI', value: "'Segoe UI', system-ui, sans-serif" },
  { label: 'System Default', value: 'system-ui, -apple-system, sans-serif' },
  { label: 'Georgia Serif', value: "Georgia, 'Times New Roman', serif" }
]

const FONT_MONO_OPTIONS = [
  { label: 'JetBrains Mono / Cascadia', value: "'JetBrains Mono', 'Cascadia Code', Consolas, monospace" },
  { label: 'Cascadia Code', value: "'Cascadia Code', Consolas, monospace" },
  { label: 'Consolas', value: 'Consolas, monospace' },
  { label: 'System Monospace', value: 'ui-monospace, monospace' }
]

const UI_THEMES: Array<{ id: UiTheme; label: string; description: string }> = [
  { id: 'default', label: 'Default', description: 'Clean and quiet, dark or light' },
  { id: 'cyberpunk', label: 'Cyberpunk', description: 'Glowing characters in purple and pink' }
]

let wanted: SettingsSection | null = null
/** Opens Settings at one of its sections */
export function showSettings(section: SettingsSection): void {
  wanted = section
  useAppStore.getState().openModule('settings')
  window.dispatchEvent(new Event('reves-settings-section'))
}

export function SettingsView(): JSX.Element {
  const [section, setSection] = useState<SettingsSection>(() => wanted ?? 'appearance')
  useEffect(() => {
    const go = (): void => {
      if (wanted) setSection(wanted)
      wanted = null
    }
    go()
    window.addEventListener('reves-settings-section', go)
    return () => window.removeEventListener('reves-settings-section', go)
  }, [])

  const settings = useAppStore((s) => s.config.settings)
  const workspaces = useAppStore((s) => s.config.workspaces)
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)
  const snippets = useAppStore((s) => s.snippets)
  const userDataPath = useAppStore((s) => s.userDataPath)
  const appVersion = useAppStore((s) => s.appVersion)

  const updateSettings = useAppStore((s) => s.updateSettings)
  const resetSettings = useAppStore((s) => s.resetSettings)
  const pickAndAddWorkspace = useAppStore((s) => s.pickAndAddWorkspace)
  const openWorkspace = useAppStore((s) => s.openWorkspace)
  const removeWorkspace = useAppStore((s) => s.removeWorkspace)
  const refreshSnippets = useAppStore((s) => s.refreshSnippets)
  const openSnippetsFolder = useAppStore((s) => s.openSnippetsFolder)
  const createSnippet = useAppStore((s) => s.createSnippet)
  const toggleSnippet = useAppStore((s) => s.toggleSnippet)
  const prompt = useAppStore((s) => s.prompt)
  const confirm = useAppStore((s) => s.confirm)
  const notify = useAppStore((s) => s.notify)
  const browser = useBrowser()
  const siteCount = Object.keys(useSites((s) => s.sites)).length

  const signOutEverywhere = async (): Promise<void> => {
    const sure = await confirm({
      title: 'Sign out of every website?',
      message: 'This removes the cookies and everything else websites have stored in Rêves. Your bookmarks and history stay.',
      confirmLabel: 'Sign Out',
      variant: 'warning'
    })
    if (!sure) return
    const res = await window.reves.browser.signOut()
    notify(res.ok ? 'You are signed out of every website in Rêves. Reload pages that are still open.' : (res.error ?? 'Could not sign out.'), res.ok ? 'success' : 'error')
  }

  const [folders, setFolders] = useState<string[]>([])
  const [notePaths, setNotePaths] = useState<string[]>([])
  useEffect(() => {
    if (!['files', 'home', 'templates'].includes(section) || !activeWorkspace) return
    window.reves.index.listNotes().then((res) => setNotePaths((res.data ?? []).map((n) => n.relativePath).sort()))
    window.reves.index.listFolders().then((res) => {
      if (res.ok && res.data) setFolders(res.data)
    })
  }, [section, activeWorkspace])
  const noteFolder = settings.defaultNewNoteFolder

  const navItems: { id: SettingsSection; label: string; icon: JSX.Element }[] = [
    { id: 'appearance', label: 'Appearance', icon: <Palette className="w-3.5 h-3.5" /> },
    { id: 'workspaces', label: 'Workspaces', icon: <FolderRoot className="w-3.5 h-3.5" /> },
    { id: 'files', label: 'Files & Safety', icon: <Shield className="w-3.5 h-3.5" /> },
    { id: 'home', label: 'Home & Daily Notes', icon: <Home className="w-3.5 h-3.5" /> },
    { id: 'templates', label: 'Templates', icon: <LayoutTemplate className="w-3.5 h-3.5" /> },
    { id: 'atlas', label: 'Atlas', icon: <Globe2 className="w-3.5 h-3.5" /> },
    { id: 'browser', label: 'Browser', icon: <Compass className="w-3.5 h-3.5" /> },
    { id: 'hotkeys', label: 'Hotkeys', icon: <Keyboard className="w-3.5 h-3.5" /> },
    { id: 'snippets', label: 'CSS Snippets', icon: <Sparkles className="w-3.5 h-3.5" /> },
    { id: 'about', label: 'About & Reset', icon: <Sliders className="w-3.5 h-3.5" /> }
  ]

  return (
    <div className="h-full flex overflow-hidden bg-bg-surface">
      {/* Settings sub-nav */}
      <aside className="w-48 shrink-0 border-r border-border-subtle bg-bg-rail/40 p-3 flex flex-col gap-0.5">
        <div className="px-2.5 pb-2 text-xs font-semibold text-fg-primary">Settings</div>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSection(item.id)}
            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs text-left transition-colors ${
              section === item.id
                ? 'bg-accent-soft text-accent font-medium'
                : 'text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
            }`}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </aside>

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="max-w-2xl space-y-6">
          {section === 'appearance' && (
            <>
              <Header title="Appearance" description="Customize the look, theme, accent color, and typography of Rêves." />

              <SettingRow label="Theme" description="The overall look. Your pictures and other settings stay the same.">
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Theme">
                  {UI_THEMES.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={(settings.uiTheme ?? 'default') === t.id}
                      onClick={() => updateSettings({ uiTheme: t.id })}
                      className={`w-36 p-2 rounded-md border text-left transition-colors ${
                        (settings.uiTheme ?? 'default') === t.id
                          ? 'border-accent bg-accent-soft'
                          : 'border-border-default hover:border-border-strong'
                      }`}
                    >
                      <span className={`theme-sample theme-sample-${t.id}`} aria-hidden="true" />
                      <span className="block mt-1.5 text-xs font-medium text-fg-primary">{t.label}</span>
                      <span className="block text-2xs text-fg-muted">{t.description}</span>
                    </button>
                  ))}
                </div>
              </SettingRow>

              {settings.uiTheme === 'cyberpunk' ? (
                <p className="text-xs text-fg-muted">
                  Cyberpunk is always dark and has its own colors. Your color mode and accent color return with the Default theme.
                </p>
              ) : (<>
              <SettingRow label="Color mode" description="Choose dark mode (default), light mode, or follow your OS.">
                <div className="flex rounded-md border border-border-default overflow-hidden bg-bg-input">
                  {(['dark', 'light', 'system'] as ThemeMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => updateSettings({ theme: mode })}
                      className={`px-3 py-1.5 text-xs capitalize transition-colors ${
                        settings.theme === mode
                          ? 'bg-accent text-accent-fg font-medium'
                          : 'text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </SettingRow>

              <SettingRow label="Accent Color" description="Applied sparingly to active indicators, focus rings, and links.">
                <div className="flex items-center gap-2 flex-wrap justify-end">
                  {ACCENT_PRESETS.map((preset) => {
                    const active = settings.accentColor.toLowerCase() === preset.value.toLowerCase()
                    return (
                      <button
                        key={preset.value}
                        type="button"
                        title={preset.name}
                        onClick={() => updateSettings({ accentColor: preset.value })}
                        style={{ backgroundColor: preset.value }}
                        className={`w-6 h-6 rounded-full transition-transform ${
                          active ? 'ring-2 ring-offset-2 ring-offset-bg-surface ring-fg-primary scale-110' : 'hover:scale-105'
                        }`}
                      />
                    )
                  })}
                  <input
                    type="color"
                    title="Custom accent color"
                    value={settings.accentColor}
                    onChange={(e) => updateSettings({ accentColor: e.target.value })}
                    className="w-6 h-6 rounded border border-border-default bg-transparent cursor-pointer"
                  />
                </div>
              </SettingRow>
              </>)}

              <SettingRow label="Interface Font" description="Font family used across menus, navigation, and panels.">
                <select
                  value={settings.fontUi}
                  onChange={(e) => updateSettings({ fontUi: e.target.value })}
                  className="px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  {FONT_UI_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Monospace Font" description="Used for source preview, paths, and code blocks.">
                <select
                  value={settings.fontMono}
                  onChange={(e) => updateSettings({ fontMono: e.target.value })}
                  className="px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  {FONT_MONO_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Interface Font Size" description={`Current base size: ${settings.fontSize}px`}>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={11}
                    max={18}
                    step={1}
                    value={settings.fontSize}
                    onChange={(e) => updateSettings({ fontSize: Number(e.target.value) })}
                    className="w-32 accent-[var(--accent)]"
                  />
                  <span className="text-xs font-mono text-fg-secondary w-9 text-right">
                    {settings.fontSize}px
                  </span>
                </div>
              </SettingRow>
            </>
          )}

          {section === 'workspaces' && (
            <>
              <Header
                title="Workspaces"
                description="Manage local folders registered in Rêves. Removing a workspace never deletes your files."
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={pickAndAddWorkspace}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Workspace Folder</span>
                </button>
              </div>

              {workspaces.length === 0 ? (
                <div className="p-6 rounded-lg border border-border-subtle bg-bg-rail/40 text-center text-xs text-fg-muted">
                  No workspaces registered yet. Click &ldquo;Add Workspace Folder&rdquo; to select a local folder.
                </div>
              ) : (
                <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40 overflow-hidden">
                  {workspaces.map((ws) => {
                    const isActive = ws.id === activeWorkspace?.id
                    const isDefault = ws.id === settings.defaultWorkspaceId
                    return (
                      <div key={ws.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-semibold text-fg-primary truncate">
                              {ws.name}
                            </span>
                            {isActive && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-accent-soft text-accent">
                                Active
                              </span>
                            )}
                            {isDefault && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] bg-bg-active text-fg-secondary">
                                Default
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-2xs text-fg-subtle truncate selectable">
                            {ws.path}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {!isDefault && (
                            <button
                              type="button"
                              onClick={() => updateSettings({ defaultWorkspaceId: ws.id })}
                              className="px-2 py-1 rounded text-2xs border border-border-default text-fg-secondary hover:text-fg-primary hover:bg-bg-hover"
                            >
                              Set Default
                            </button>
                          )}
                          {!isActive && (
                            <button
                              type="button"
                              onClick={() => openWorkspace(ws.id)}
                              className="px-2 py-1 rounded text-2xs border border-border-default text-fg-primary hover:border-accent"
                            >
                              Open
                            </button>
                          )}
                          <button
                            type="button"
                            title="Remove from list"
                            onClick={() => removeWorkspace(ws.id)}
                            className="p-1.5 rounded text-fg-muted hover:text-status-danger hover:bg-status-dangerSoft transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}

              <p className="text-2xs text-fg-subtle leading-relaxed">
                Each workspace stores its layout, favorites, recents, and CSS snippets inside a{' '}
                <code className="px-1 py-0.5 rounded bg-bg-elevated text-fg-secondary">.reves/</code>{' '}
                subfolder. Your documents remain plain native files in their original locations.
              </p>
            </>
          )}

          {section === 'files' && (
            <>
              <Header
                title="Files & Safety"
                description="Control file explorer display and confirmation safeguards for destructive actions."
              />

              <SettingRow
                label="Deletion Behavior"
                description="Move deleted files and folders to the Windows Recycle Bin instead of permanently erasing them."
              >
                <select
                  value={settings.deleteMode}
                  onChange={(e) =>
                    updateSettings({ deleteMode: e.target.value as 'trash' | 'permanent' })
                  }
                  className="px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="trash">Move to Recycle Bin (Safe)</option>
                  <option value="permanent">Permanent Delete</option>
                </select>
              </SettingRow>

              <SettingRow
                label="Confirm Before Renaming"
                description="Show a confirmation dialog before renaming files or folders on disk."
              >
                <Toggle
                  checked={settings.confirmOnRename}
                  onChange={(checked) => updateSettings({ confirmOnRename: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Bulk Move Confirmation Threshold"
                description="Ask for confirmation when moving a folder containing at least this many items."
              >
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={settings.bulkMoveConfirmThreshold}
                  onChange={(e) =>
                    updateSettings({
                      bulkMoveConfirmThreshold: Math.max(1, Math.min(100, Number(e.target.value) || 1))
                    })
                  }
                  className="w-20 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary text-right focus:border-accent focus:outline-none"
                />
              </SettingRow>

              <SettingRow
                label="Show Hidden Files & Folders"
                description="Display dotfiles (including .reves and .git) in the file explorer."
              >
                <Toggle
                  checked={settings.showHiddenFiles}
                  onChange={(checked) => updateSettings({ showHiddenFiles: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Default Folder for New Notes"
                description="Where New Note and links to missing notes create files. New Note in a folder's right-click menu still uses that folder."
              >
                <select
                  aria-label="Default folder for new notes"
                  value={noteFolder}
                  onChange={(e) => updateSettings({ defaultNewNoteFolder: e.target.value })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="">Workspace root</option>
                  {noteFolder && !folders.includes(noteFolder) && (
                    <option value={noteFolder}>{noteFolder} (not found)</option>
                  )}
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow
                label="Attachment Folder"
                description="Where images and other files go when you paste, drop, or attach them. Files you already have stay where they are."
              >
                <select
                  aria-label="Attachment folder"
                  // A slash cannot be the name of a folder, so it can stand for the root
                  value={settings.attachmentFolder === '' ? '/' : (settings.attachmentFolder ?? '')}
                  onChange={(e) =>
                    updateSettings({ attachmentFolder: e.target.value === '/' ? '' : e.target.value || null })
                  }
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="">Beside each note</option>
                  <option value="/">Workspace root</option>
                  {settings.attachmentFolder && !folders.includes(settings.attachmentFolder) && (
                    <option value={settings.attachmentFolder}>{settings.attachmentFolder} (not found)</option>
                  )}
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow
                label="Hide .md Extension"
                description="Show notes by name only in the explorer, tabs, and lists."
              >
                <Toggle
                  checked={settings.hideMarkdownExtension}
                  onChange={(checked) => updateSettings({ hideMarkdownExtension: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Show File Extensions"
                description="Display extensions like .pdf and .png in the sidebar tree."
              >
                <Toggle
                  checked={settings.showFileExtensions}
                  onChange={(checked) => updateSettings({ showFileExtensions: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Default Markdown View Mode"
                description="Choose which mode opens by default when clicking a Markdown note."
              >
                <select
                  value={settings.editorDefaultMode}
                  onChange={(e) =>
                    updateSettings({
                      editorDefaultMode: e.target.value as 'live' | 'source' | 'reading'
                    })
                  }
                  className="px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="live">Live Preview</option>
                  <option value="source">Source Mode</option>
                  <option value="reading">Reading Mode</option>
                </select>
              </SettingRow>

              <SettingRow
                label="Auto-Save Notes"
                description="Automatically save changes to disk shortly after you pause typing."
              >
                <Toggle
                  checked={settings.autoSave}
                  onChange={(checked) => updateSettings({ autoSave: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Spellcheck"
                description="Underline misspelled words while editing. Right-click a word for suggestions."
              >
                <Toggle
                  checked={settings.spellcheckEnabled}
                  onChange={(checked) => updateSettings({ spellcheckEnabled: checked })}
                />
              </SettingRow>

              {settings.spellcheckEnabled && (
                <div
                  role="group"
                  aria-label="Spellcheck languages"
                  className="flex flex-wrap gap-1.5 pb-3 border-b border-border-subtle/70"
                >
                  {SPELLCHECK_LANGUAGES.map(({ code, label }) => {
                    const on = settings.spellcheckLanguages.includes(code)
                    return (
                      <button
                        key={code}
                        type="button"
                        aria-pressed={on}
                        // At least one language has to stay on
                        disabled={on && settings.spellcheckLanguages.length === 1}
                        onClick={() =>
                          updateSettings({
                            spellcheckLanguages: on
                              ? settings.spellcheckLanguages.filter((l) => l !== code)
                              : [...settings.spellcheckLanguages, code]
                          })
                        }
                        className={`px-2.5 py-1 rounded-full text-2xs border transition-colors ${
                          on
                            ? 'bg-accent-soft border-accent/40 text-accent'
                            : 'border-border-default text-fg-secondary hover:text-fg-primary'
                        }`}
                      >
                        {label}
                      </button>
                    )
                  })}
                </div>
              )}

              <SettingRow
                label="Show Editor Line Numbers"
                description="Display line numbers in the Markdown editor gutter."
              >
                <Toggle
                  checked={settings.editorLineNumbers}
                  onChange={(checked) => updateSettings({ editorLineNumbers: checked })}
                />
              </SettingRow>
            </>
          )}

          {section === 'home' && (
            <>
              <Header
                title="Home & Daily Notes"
                description="Clock, calendar and where daily notes are kept. Banner, widgets and weather are set on the Home page itself."
              />

              <SettingRow label="24-Hour Clock" description="Off shows 12-hour time with AM and PM.">
                <Toggle
                  checked={settings.clock24h}
                  onChange={(checked) => updateSettings({ clock24h: checked })}
                />
              </SettingRow>

              <SettingRow label="Week Starts on Monday" description="Off starts calendars and habits on Sunday.">
                <Toggle
                  checked={settings.weekStartsMonday}
                  onChange={(checked) => updateSettings({ weekStartsMonday: checked })}
                />
              </SettingRow>

              <SettingRow
                label="Daily Note Folder"
                description="Clicking a date in the calendar creates YYYY-MM-DD here, or opens it if it exists."
              >
                <select
                  aria-label="Daily note folder"
                  value={settings.dailyNoteFolder ?? '\0'}
                  onChange={(e) =>
                    updateSettings({ dailyNoteFolder: e.target.value === '\0' ? null : e.target.value })
                  }
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value={'\0'}>Not set (ask me)</option>
                  <option value="">Workspace root</option>
                  {settings.dailyNoteFolder && !folders.includes(settings.dailyNoteFolder) && (
                    <option value={settings.dailyNoteFolder}>{settings.dailyNoteFolder} (not found)</option>
                  )}
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow
                label="Daily Note Template"
                description="A note copied into each new daily note. {{date}}, {{time}} and {{title}} are filled in."
              >
                <select
                  aria-label="Daily note template"
                  value={settings.dailyNoteTemplate}
                  onChange={(e) => updateSettings({ dailyNoteTemplate: e.target.value })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="">None</option>
                  {settings.dailyNoteTemplate && !notePaths.includes(settings.dailyNoteTemplate) && (
                    <option value={settings.dailyNoteTemplate}>{settings.dailyNoteTemplate} (not found)</option>
                  )}
                  {notePaths.map((n) => (
                    <option key={n} value={n}>
                      {n.replace(/\.md$/i, '')}
                    </option>
                  ))}
                </select>
              </SettingRow>
            </>
          )}

          {section === 'templates' && (
            <>
              <Header
                title="Templates"
                description="Notes you can insert into other notes. Any note in the template folder is a template."
              />

              <SettingRow
                label="Template Folder"
                description="Where your templates are kept. Folders inside it count too."
              >
                <select
                  aria-label="Template folder"
                  value={settings.templateFolder}
                  onChange={(e) => updateSettings({ templateFolder: e.target.value })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  <option value="">Not set</option>
                  {settings.templateFolder && !folders.includes(settings.templateFolder) && (
                    <option value={settings.templateFolder}>{settings.templateFolder} (not found)</option>
                  )}
                  {folders.map((f) => (
                    <option key={f} value={f}>
                      {f}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow
                label="Date Format"
                description={`How {{date}} is written. Now: ${formatDate(new Date(), settings.templateDateFormat || DEFAULT_DATE_FORMAT)}`}
              >
                <input
                  type="text"
                  aria-label="Date Format"
                  value={settings.templateDateFormat}
                  maxLength={80}
                  placeholder={DEFAULT_DATE_FORMAT}
                  spellCheck={false}
                  onChange={(e) => updateSettings({ templateDateFormat: e.target.value })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                />
              </SettingRow>

              <SettingRow
                label="Time Format"
                description={`How {{time}} is written. Now: ${formatDate(new Date(), settings.templateTimeFormat || DEFAULT_TIME_FORMAT)}`}
              >
                <input
                  type="text"
                  aria-label="Time Format"
                  value={settings.templateTimeFormat}
                  maxLength={80}
                  placeholder={DEFAULT_TIME_FORMAT}
                  spellCheck={false}
                  onChange={(e) => updateSettings({ templateTimeFormat: e.target.value })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                />
              </SettingRow>

              <SettingRow
                label="Hotkey"
                description={
                  settings.hotkeys?.['insert-template']
                    ? `${settings.hotkeys['insert-template']} opens your templates while a note is open.`
                    : 'No hotkey opens your templates yet. You can also use the template button above a note.'
                }
              >
                <button
                  type="button"
                  onClick={() => setSection('hotkeys')}
                  className="px-2.5 py-1.5 rounded border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover transition-colors"
                >
                  Open Hotkeys
                </button>
              </SettingRow>

              <p className="text-xs text-fg-muted leading-relaxed">
                Templates can contain <code>{'{{title}}'}</code>, <code>{'{{date}}'}</code> and <code>{'{{time}}'}</code>, or
                their own format, such as <code>{'{{date:dddd, MMMM D}}'}</code>. Properties in a template are added to the
                note's own, and values the note already has are kept.
              </p>
            </>
          )}

          {section === 'atlas' && <AtlasSettings folders={folders} />}

          {section === 'browser' && (
            <>
              <Header title="Browser" description="Websites you open in Rêves. They cannot see your files or notes." />

              <SettingRow label="Search Engine" description="Used by the homepage and the address bar when you type words.">
                <select
                  aria-label="Search engine"
                  value={browser.engine}
                  onChange={(e) => useBrowser.setState({ engine: e.target.value as SearchEngine })}
                  className="w-56 px-2.5 py-1.5 rounded bg-bg-input border border-border-default text-xs text-fg-primary focus:border-accent focus:outline-none"
                >
                  {Object.entries(SEARCH_ENGINES).map(([id, { label }]) => (
                    <option key={id} value={id}>
                      {label}
                    </option>
                  ))}
                </select>
              </SettingRow>

              <SettingRow label="Open Links from Notes in Rêves" description="Off opens them in your normal browser.">
                <Toggle checked={browser.openLinks} onChange={(openLinks) => useBrowser.setState({ openLinks })} />
              </SettingRow>

              <SettingRow label="Keep History" description="Suggests pages you have seen before. Kept only on this computer.">
                <Toggle checked={browser.keepHistory} onChange={(keepHistory) => useBrowser.setState({ keepHistory })} />
              </SettingRow>

              <SettingRow
                label="Clear History"
                description={browser.history.length === 1 ? '1 page is remembered.' : `${browser.history.length} pages are remembered.`}
              >
                <button
                  type="button"
                  disabled={browser.history.length === 0}
                  onClick={() => useBrowser.setState({ history: [] })}
                  className="px-2.5 py-1.5 rounded border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover disabled:opacity-40 transition-colors"
                >
                  Clear
                </button>
              </SettingRow>

              <GuardSettings />

              <SettingRow
                label="Camera and Microphone"
                description={`Websites ask before they use them. ${siteCount === 1 ? 'Your answer for 1 website is' : `Your answers for ${siteCount} websites are`} remembered.`}
              >
                <button
                  type="button"
                  disabled={siteCount === 0}
                  onClick={() => void window.reves.browser.forgetSites().then(loadSites)}
                  className="px-2.5 py-1.5 rounded border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover disabled:opacity-40 transition-colors"
                >
                  Ask again
                </button>
              </SettingRow>

              <SettingRow label="Sign Out Everywhere" description="Websites keep you signed in after you close Rêves. This signs you out of all of them.">
                <button
                  type="button"
                  onClick={() => void signOutEverywhere()}
                  className="px-2.5 py-1.5 rounded border border-border-default text-xs text-status-danger hover:bg-status-dangerSoft transition-colors"
                >
                  Sign out
                </button>
              </SettingRow>

              <PasswordSettings />
            </>
          )}

          {section === 'hotkeys' && (
            <>
              <Header title="Hotkeys" description="Choose the keys that run a command, from anywhere in a note." />
              <HotkeySettings />
            </>
          )}

          {section === 'snippets' && (
            <>
              <Header
                title="CSS Snippets"
                description={`Add custom .css files in ${activeWorkspace ? `${activeWorkspace.name}/.reves/snippets` : 'the global snippets folder'} to restyle Rêves without touching source code.`}
              />

              <SettingRow
                label="Enable Custom CSS Snippets"
                description="Master toggle for applying enabled snippets."
              >
                <Toggle
                  checked={settings.customCssEnabled}
                  onChange={(checked) => updateSettings({ customCssEnabled: checked })}
                />
              </SettingRow>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    const name = await prompt({
                      title: 'New CSS Snippet',
                      placeholder: 'compact-sidebar',
                      confirmLabel: 'Create'
                    })
                    if (name) await createSnippet(name)
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-accent text-accent-fg hover:bg-accent-hover text-xs font-medium transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Snippet</span>
                </button>
                <button
                  type="button"
                  onClick={openSnippetsFolder}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover transition-colors"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>Open Snippets Folder</span>
                </button>
                <button
                  type="button"
                  onClick={refreshSnippets}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border-default text-xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reload</span>
                </button>
              </div>

              {snippets.length === 0 ? (
                <div className="p-6 rounded-lg border border-border-subtle bg-bg-rail/40 text-center text-xs text-fg-muted">
                  No CSS snippets found yet.
                </div>
              ) : (
                <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40">
                  {snippets.map((snippet) => {
                    const enabled = settings.enabledSnippets.includes(snippet.fileName)
                    return (
                      <div key={snippet.fileName} className="px-4 py-3 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-fg-primary">{snippet.name}</div>
                          <div className="text-2xs text-fg-subtle truncate">{snippet.fileName}</div>
                        </div>
                        <Toggle
                          checked={enabled}
                          onChange={() => toggleSnippet(snippet.fileName)}
                        />
                      </div>
                    )
                  })}
                </div>
              )}
            </>
          )}

          {section === 'about' && (
            <>
              <Header
                title="About Rêves"
                description="Local-first personal knowledge, media, document, and atlas workspace."
              />

              <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40 text-xs">
                <div className="px-4 py-3 flex justify-between gap-4">
                  <span className="text-fg-muted">Version</span>
                  <span className="font-mono text-fg-primary">{appVersion} (Phase 1)</span>
                </div>
                <div className="px-4 py-3 flex justify-between gap-4">
                  <span className="text-fg-muted">App Data Path</span>
                  <span className="font-mono text-2xs text-fg-secondary selectable truncate max-w-sm">
                    {userDataPath}
                  </span>
                </div>
                <div className="px-4 py-3 flex justify-between gap-4">
                  <span className="text-fg-muted">Active Workspace</span>
                  <span className="font-mono text-2xs text-fg-secondary selectable truncate max-w-sm">
                    {activeWorkspace?.path ?? 'None'}
                  </span>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={resetSettings}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-status-danger/40 text-status-danger hover:bg-status-dangerSoft text-xs font-medium transition-colors"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Settings to Defaults</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export function Header({ title, description }: { title: string; description: string }): JSX.Element {
  return (
    <div className="border-b border-border-subtle pb-4">
      <h2 className="text-base font-semibold text-fg-primary">{title}</h2>
      <p className="mt-1 text-xs text-fg-muted leading-relaxed">{description}</p>
    </div>
  )
}

export function SettingRow({
  label,
  description,
  children
}: {
  label: string
  description: string
  children: JSX.Element
}): JSX.Element {
  return (
    <div className="flex items-center justify-between gap-6 py-2 border-b border-border-subtle/70">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-fg-primary">{label}</div>
        <div className="mt-0.5 text-2xs text-fg-muted leading-relaxed">{description}</div>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function Toggle({
  checked,
  onChange,
  label,
  disabled
}: {
  checked: boolean
  onChange: (val: boolean) => void
  label?: string
  disabled?: boolean
}): JSX.Element {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative w-9 h-5 rounded-full transition-colors disabled:opacity-40 ${
        checked ? 'bg-accent' : 'bg-bg-active border border-border-default'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-4' : 'translate-x-0'
        }`}
      />
    </button>
  )
}
