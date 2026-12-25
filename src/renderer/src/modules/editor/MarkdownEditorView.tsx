import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorState, Compartment } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  placeholder as cmPlaceholder
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { searchKeymap, openSearchPanel } from '@codemirror/search'
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete'
import MarkdownIt from 'markdown-it'
import { parse as parseYaml } from 'yaml'
import {
  Bold,
  CheckSquare,
  Code,
  Edit3,
  ExternalLink,
  Eye,
  FileCode2,
  FolderOpen,
  Heading1,
  Heading2,
  Heading3,
  Italic,
  Link2,
  List,
  ListOrdered,
  Minus,
  Network,
  Paperclip,
  Pin,
  PinOff,
  Quote,
  Save,
  Search,
  Strikethrough,
  Table2
} from 'lucide-react'
import type { BacklinkEntry, EditorViewMode, NoteMeta } from '@shared/types'
import { isSamePath } from '@shared/utils'
import { useAppStore } from '@/store/useAppStore'
import { createLivePreviewExtension } from './livePreviewExtension'

const mdRenderer = new MarkdownIt({
  html: false,
  linkify: true,
  typographer: true,
  breaks: true
})

const editorHighlightStyle = HighlightStyle.define([
  { tag: tags.heading, color: 'var(--fg-primary)', fontWeight: '700' },
  { tag: tags.strong, fontWeight: '700', color: 'var(--fg-primary)' },
  { tag: tags.emphasis, fontStyle: 'italic' },
  { tag: tags.strikethrough, textDecoration: 'line-through', color: 'var(--fg-muted)' },
  { tag: tags.link, color: 'var(--accent)', textDecoration: 'underline' },
  { tag: tags.url, color: 'var(--accent)' },
  { tag: tags.monospace, fontFamily: 'var(--font-mono)', color: 'var(--fg-secondary)' },
  { tag: tags.quote, color: 'var(--fg-muted)', fontStyle: 'italic' },
  { tag: tags.meta, color: 'var(--fg-subtle)' },
  { tag: tags.comment, color: 'var(--fg-subtle)' }
])

function extractFrontmatterForView(content: string): {
  frontmatter: Record<string, unknown> | null
  body: string
} {
  const match = content.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/)
  if (!match) return { frontmatter: null, body: content }
  try {
    const parsed = parseYaml(match[1])
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { frontmatter: parsed as Record<string, unknown>, body: content.slice(match[0].length) }
    }
  } catch {
    // Ignore malformed frontmatter
  }
  return { frontmatter: null, body: content }
}

interface MarkdownEditorViewProps {
  filePath: string
}

export function MarkdownEditorView({ filePath }: MarkdownEditorViewProps): JSX.Element {
  const settings = useAppStore((s) => s.config.settings)
  const pinnedPaths = useAppStore((s) => s.metadata.pinnedPaths)
  const indexRevision = useAppStore((s) => s.indexRevision)
  const activeWorkspace = useAppStore((s) => s.activeWorkspace)

  const openOrCreateNoteByLink = useAppStore((s) => s.openOrCreateNoteByLink)
  const openFileTab = useAppStore((s) => s.openFileTab)
  const openExternal = useAppStore((s) => s.openExternal)
  const revealInExplorer = useAppStore((s) => s.revealInExplorer)
  const togglePinPath = useAppStore((s) => s.togglePinPath)
  const notify = useAppStore((s) => s.notify)

  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [mode, setMode] = useState<EditorViewMode>(settings.editorDefaultMode)
  const [showBacklinks, setShowBacklinks] = useState(true)
  const [backlinks, setBacklinks] = useState<BacklinkEntry[]>([])
  const [vaultNotes, setVaultNotes] = useState<NoteMeta[]>([])

  const editorHostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const modeCompartmentRef = useRef(new Compartment())
  const lineNumCompartmentRef = useRef(new Compartment())
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestContentRef = useRef('')
  const savedContentRef = useRef('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isDirty = content !== savedContent
  const isPinned = pinnedPaths.some((p) => isSamePath(p, filePath))
  const fileName = filePath.replace(/\\/g, '/').split('/').pop() ?? filePath

  const saveFile = useCallback(
    async (textToSave?: string) => {
      const targetText = textToSave ?? latestContentRef.current
      if (targetText === savedContentRef.current) return
      setSaving(true)
      const res = await window.reves.fs.writeFileText(filePath, targetText, true)
      setSaving(false)
      if (!res.ok) {
        notify(res.error ?? 'Failed to save note.', 'error')
        return
      }
      savedContentRef.current = targetText
      setSavedContent(targetText)
      setLastSavedAt(Date.now())
    },
    [filePath, notify]
  )

  // Load initial file content
  useEffect(() => {
    let cancelled = false
    setLoading(true)
    window.reves.fs.readFileText(filePath).then((res) => {
      if (cancelled) return
      if (res.ok && typeof res.data === 'string') {
        latestContentRef.current = res.data
        savedContentRef.current = res.data
        setContent(res.data)
        setSavedContent(res.data)
      } else {
        notify(res.error ?? 'Could not read note.', 'error')
      }
      setLoading(false)
    })
    return () => {
      cancelled = true
      if (autoSaveTimerRef.current) {
        clearTimeout(autoSaveTimerRef.current)
      }
      // Flush unsaved changes if autoSave is enabled
      if (
        useAppStore.getState().config.settings.autoSave &&
        latestContentRef.current !== savedContentRef.current
      ) {
        window.reves.fs.writeFileText(filePath, latestContentRef.current, true).catch(() => {})
      }
    }
  }, [filePath, notify])

  // Load backlinks and vault notes for autocomplete
  useEffect(() => {
    window.reves.index.getBacklinks(filePath).then((res) => {
      if (res.ok && res.data) setBacklinks(res.data)
    })
    window.reves.index.listNotes().then((res) => {
      if (res.ok && res.data) setVaultNotes(res.data)
    })
  }, [filePath, indexRevision])

  const vaultNotesRef = useRef<NoteMeta[]>([])
  vaultNotesRef.current = vaultNotes

  // Mount CodeMirror 6 when in edit modes
  useEffect(() => {
    if (loading || mode === 'reading' || !editorHostRef.current) return

    const wikiCompletion = (context: CompletionContext): CompletionResult | null => {
      const before = context.matchBefore(/\[\[[^\]\n]*/)
      if (!before) return null
      const typed = before.text.slice(2).toLowerCase()
      const options = vaultNotesRef.current
        .filter((n) => n.stem.toLowerCase().includes(typed) || n.relativePath.toLowerCase().includes(typed))
        .slice(0, 20)
        .map((n) => ({
          label: n.stem,
          detail: n.folder ? n.folder : undefined,
          apply: `${n.stem}]]`
        }))
      return {
        from: before.from + 2,
        options
      }
    }

    const wrapSelection = (view: EditorView, before: string, after = before): boolean => {
      const { from, to } = view.state.selection.main
      const selected = view.state.doc.sliceString(from, to)
      view.dispatch({
        changes: { from, to, insert: `${before}${selected}${after}` },
        selection: {
          anchor: from + before.length,
          head: from + before.length + selected.length
        }
      })
      return true
    }

    const state = EditorState.create({
      doc: latestContentRef.current,
      extensions: [
        history(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        cmPlaceholder('Start writing in Markdown... Type [[ to link a note'),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(editorHighlightStyle),
        autocompletion({ override: [wikiCompletion] }),
        lineNumCompartmentRef.current.of(settings.editorLineNumbers ? lineNumbers() : []),
        modeCompartmentRef.current.of(
          mode === 'live'
            ? createLivePreviewExtension((target) => {
                openOrCreateNoteByLink(target, filePath)
              })
            : []
        ),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              saveFile()
              return true
            }
          },
          {
            key: 'Mod-b',
            run: (v) => wrapSelection(v, '**')
          },
          {
            key: 'Mod-i',
            run: (v) => wrapSelection(v, '*')
          },
          {
            key: 'Mod-k',
            run: (v) => wrapSelection(v, '[', '](url)')
          },
          {
            key: 'Mod-e',
            run: () => {
              setMode((m) => (m === 'live' ? 'source' : m === 'source' ? 'reading' : 'live'))
              return true
            }
          },
          indentWithTab,
          ...defaultKeymap,
          ...historyKeymap,
          ...searchKeymap
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            const next = update.state.doc.toString()
            latestContentRef.current = next
            setContent(next)
            if (useAppStore.getState().config.settings.autoSave) {
              if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
              autoSaveTimerRef.current = setTimeout(() => {
                saveFile(next)
              }, useAppStore.getState().config.settings.autoSaveDelayMs)
            }
          }
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: editorHostRef.current
    })
    viewRef.current = view

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [loading, mode, filePath, saveFile, openOrCreateNoteByLink])

  // Reconfigure live preview vs source without destroying editor
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        lineNumCompartmentRef.current.reconfigure(settings.editorLineNumbers ? lineNumbers() : [])
      ]
    })
  }, [settings.editorLineNumbers])

  const insertSnippet = (before: string, after = '', placeholderText = ''): void => {
    const view = viewRef.current
    if (!view) return
    view.focus()
    const { from, to } = view.state.selection.main
    const selected = view.state.doc.sliceString(from, to) || placeholderText
    view.dispatch({
      changes: { from, to, insert: `${before}${selected}${after}` },
      selection: {
        anchor: from + before.length,
        head: from + before.length + selected.length
      }
    })
  }

  const insertLinePrefix = (prefix: string): void => {
    const view = viewRef.current
    if (!view) return
    view.focus()
    const line = view.state.doc.lineAt(view.state.selection.main.from)
    view.dispatch({
      changes: { from: line.from, to: line.from, insert: prefix }
    })
  }

  const handleAttachFiles = async (files: FileList | null): Promise<void> => {
    if (!files || files.length === 0) return
    for (const file of Array.from(files)) {
      const buf = new Uint8Array(await file.arrayBuffer())
      const res = await window.reves.index.attachFile(filePath, file.name, buf)
      if (res.ok && res.data) {
        insertSnippet(`![[${res.data}]]\n`, '', '')
        notify(`Attached "${file.name}"`, 'success')
      } else {
        notify(res.error ?? `Failed to attach "${file.name}".`, 'error')
      }
    }
  }

  // Stats
  const stats = useMemo(() => {
    const trimmed = content.trim()
    const words = trimmed ? trimmed.split(/\s+/).length : 0
    const mins = Math.max(1, Math.ceil(words / 200))
    return { words, chars: content.length, mins }
  }, [content])

  // Rendered HTML + frontmatter for Reading mode
  const readingData = useMemo(() => {
    if (mode !== 'reading') return null
    const { frontmatter, body } = extractFrontmatterForView(content)
    // Pre-process [[wiki-links]] and ![[embeds]] into safe markdown/placeholder tokens
    const transformed = body.replace(
      /(!?)\[\[([^\]|#]+)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g,
      (_full, embed: string, target: string, _heading: string | undefined, alias: string | undefined) => {
        const clean = target.trim()
        const label = (alias ?? clean).trim()
        if (embed === '!') {
          const lower = clean.toLowerCase()
          if (/\.(png|jpe?g|gif|webp|svg|bmp)$/i.test(lower)) {
            return `![${label}](reves-embed-img:${encodeURIComponent(clean)})`
          }
          if (/\.pdf$/i.test(lower)) {
            return `[PDF Embed: ${label}](reves-embed-pdf:${encodeURIComponent(clean)})`
          }
        }
        return `[${label}](reves-wiki:${encodeURIComponent(clean)})`
      }
    )

    const rawHtml = mdRenderer.render(transformed)
    return { frontmatter, html: rawHtml }
  }, [mode, content])

  const handleReadingClick = async (e: React.MouseEvent<HTMLDivElement>): Promise<void> => {
    const anchor = (e.target as HTMLElement).closest('a')
    if (!anchor) return
    const href = anchor.getAttribute('href') ?? ''
    if (href.startsWith('reves-wiki:')) {
      e.preventDefault()
      const target = decodeURIComponent(href.slice('reves-wiki:'.length))
      await openOrCreateNoteByLink(target, filePath)
    } else if (href.startsWith('reves-embed-pdf:')) {
      e.preventDefault()
      const target = decodeURIComponent(href.slice('reves-embed-pdf:'.length))
      const res = await window.reves.index.resolveLink(target, filePath)
      if (res.ok && res.data) {
        openFileTab(res.data)
      } else {
        notify(`Could not locate "${target}"`, 'error')
      }
    }
  }

  // Resolve local images inside reading mode after render
  const readingContainerRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (mode !== 'reading' || !readingContainerRef.current) return
    const imgs = readingContainerRef.current.querySelectorAll('img')
    imgs.forEach(async (img) => {
      const src = img.getAttribute('src') ?? ''
      if (src.startsWith('reves-embed-img:')) {
        const target = decodeURIComponent(src.slice('reves-embed-img:'.length))
        const res = await window.reves.index.resolveLink(target, filePath)
        if (res.ok && res.data) {
          img.src = `reves-file://local?path=${encodeURIComponent(res.data)}`
        }
      } else if (src && !src.startsWith('http') && !src.startsWith('reves-file:') && !src.startsWith('data:')) {
        const res = await window.reves.index.resolveLink(src, filePath)
        if (res.ok && res.data) {
          img.src = `reves-file://local?path=${encodeURIComponent(res.data)}`
        } else if (activeWorkspace) {
          const fallback = `${activeWorkspace.path}/${src}`
          img.src = `reves-file://local?path=${encodeURIComponent(fallback)}`
        }
      }
    })
  }, [mode, readingData?.html, filePath, activeWorkspace])

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-fg-muted">
        Loading note...
      </div>
    )
  }

  return (
    <div
      className="h-full flex flex-col overflow-hidden bg-bg-surface"
      onDragOver={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
          handleAttachFiles(e.dataTransfer.files)
        }
      }}
    >
      {/* Top Note Header */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-border-subtle bg-bg-surface">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-fg-primary truncate">{fileName}</span>
          {saving ? (
            <span className="text-[10px] text-fg-muted">Saving...</span>
          ) : isDirty ? (
            <span className="w-2 h-2 rounded-full bg-status-warning" title="Unsaved changes" />
          ) : lastSavedAt ? (
            <span className="text-[10px] text-fg-subtle">Saved</span>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* View Mode Switcher */}
          <div className="flex rounded-md border border-border-subtle bg-bg-input p-0.5">
            {(
              [
                { id: 'live', label: 'Live', icon: <Edit3 className="w-3 h-3" /> },
                { id: 'source', label: 'Source', icon: <FileCode2 className="w-3 h-3" /> },
                { id: 'reading', label: 'Read', icon: <Eye className="w-3 h-3" /> }
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setMode(item.id)}
                className={`flex items-center gap-1 px-2 py-1 rounded text-2xs transition-colors ${
                  mode === item.id
                    ? 'bg-bg-elevated text-fg-primary font-medium shadow-sm'
                    : 'text-fg-muted hover:text-fg-primary'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => saveFile()}
            disabled={!isDirty || saving}
            title="Save (Ctrl+S)"
            className="px-2 py-1 rounded text-2xs text-fg-secondary hover:text-fg-primary hover:bg-bg-hover disabled:opacity-40 flex items-center gap-1 transition-colors"
          >
            <Save className="w-3 h-3" />
            <span>Save</span>
          </button>

          <button
            type="button"
            onClick={() => setShowBacklinks((b) => !b)}
            title="Toggle Backlinks Panel"
            className={`px-2 py-1 rounded text-2xs flex items-center gap-1 transition-colors ${
              showBacklinks
                ? 'bg-accent-soft text-accent'
                : 'text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
            }`}
          >
            <Network className="w-3 h-3" />
            <span>Backlinks ({backlinks.length})</span>
          </button>

          <button
            type="button"
            onClick={() => togglePinPath(filePath)}
            title={isPinned ? 'Unpin Favorite' : 'Pin Favorite'}
            className="p-1 rounded text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            {isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => revealInExplorer(filePath)}
            title="Reveal in Explorer"
            className="p-1 rounded text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <FolderOpen className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => openExternal(filePath)}
            title="Open Externally"
            className="p-1 rounded text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Formatting Toolbar (edit modes) */}
      {mode !== 'reading' && (
        <div className="shrink-0 flex items-center gap-0.5 px-3 py-1 border-b border-border-subtle bg-bg-rail/40 overflow-x-auto">
          <ToolbarBtn title="Bold (Ctrl+B)" onClick={() => insertSnippet('**', '**', 'bold')}>
            <Bold className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Italic (Ctrl+I)" onClick={() => insertSnippet('*', '*', 'italic')}>
            <Italic className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="Strikethrough"
            onClick={() => insertSnippet('~~', '~~', 'text')}
          >
            <Strikethrough className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <Sep />
          <ToolbarBtn title="Heading 1" onClick={() => insertLinePrefix('# ')}>
            <Heading1 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Heading 2" onClick={() => insertLinePrefix('## ')}>
            <Heading2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Heading 3" onClick={() => insertLinePrefix('### ')}>
            <Heading3 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <Sep />
          <ToolbarBtn title="Inline Code" onClick={() => insertSnippet('`', '`', 'code')}>
            <Code className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Internal Wiki-Link" onClick={() => insertSnippet('[[', ']]', 'Note Name')}>
            <Network className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="External Link (Ctrl+K)" onClick={() => insertSnippet('[', '](https://)', 'label')}>
            <Link2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <Sep />
          <ToolbarBtn title="Bullet List" onClick={() => insertLinePrefix('- ')}>
            <List className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Numbered List" onClick={() => insertLinePrefix('1. ')}>
            <ListOrdered className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Task Checkbox" onClick={() => insertLinePrefix('- [ ] ')}>
            <CheckSquare className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Blockquote" onClick={() => insertLinePrefix('> ')}>
            <Quote className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="Insert Table"
            onClick={() =>
              insertSnippet(
                '\n| Column 1 | Column 2 |\n| --- | --- |\n| Value 1 | Value 2 |\n',
                '',
                ''
              )
            }
          >
            <Table2 className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn title="Horizontal Rule" onClick={() => insertSnippet('\n---\n', '', '')}>
            <Minus className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <Sep />
          <ToolbarBtn title="Attach Image or File" onClick={() => fileInputRef.current?.click()}>
            <Paperclip className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            title="Search & Replace (Ctrl+F / Ctrl+H)"
            onClick={() => viewRef.current && openSearchPanel(viewRef.current)}
          >
            <Search className="w-3.5 h-3.5" />
          </ToolbarBtn>
          <input
            ref={fileInputRef}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              handleAttachFiles(e.target.files)
              e.target.value = ''
            }}
          />
        </div>
      )}

      {/* Main Editor + Backlinks split */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0 overflow-y-auto">
          {mode === 'reading' && readingData ? (
            <div className="max-w-3xl mx-auto px-8 py-7 selectable">
              {readingData.frontmatter && Object.keys(readingData.frontmatter).length > 0 && (
                <div className="mb-6 rounded-lg border border-border-subtle bg-bg-elevated/60 p-3.5">
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-fg-subtle mb-2">
                    Properties
                  </div>
                  <div className="grid grid-cols-[120px_1fr] gap-y-1.5 gap-x-3 text-xs">
                    {Object.entries(readingData.frontmatter).map(([k, v]) => (
                      <div key={k} className="contents">
                        <span className="text-fg-muted font-medium truncate">{k}</span>
                        <span className="text-fg-primary break-words">
                          {Array.isArray(v) ? v.join(', ') : String(v)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div
                ref={readingContainerRef}
                onClick={handleReadingClick}
                className="reves-markdown-reading"
                dangerouslySetInnerHTML={{ __html: readingData.html }}
              />
            </div>
          ) : (
            <div className="h-full max-w-4xl mx-auto px-6 py-5">
              <div ref={editorHostRef} className="reves-cm-host h-full" />
            </div>
          )}
        </div>

        {/* Backlinks Panel */}
        {showBacklinks && (
          <aside className="w-64 shrink-0 border-l border-border-subtle bg-bg-rail/30 flex flex-col overflow-hidden">
            <div className="px-3 py-2 border-b border-border-subtle flex items-center justify-between">
              <span className="text-2xs font-semibold uppercase tracking-wider text-fg-muted">
                Backlinks ({backlinks.length})
              </span>
            </div>
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
              {backlinks.length === 0 ? (
                <div className="px-2 py-6 text-center text-2xs text-fg-subtle">
                  No other notes link to this note yet.
                </div>
              ) : (
                backlinks.map((bl, idx) => (
                  <button
                    key={`${bl.sourcePath}-${bl.line}-${idx}`}
                    type="button"
                    onClick={() => openFileTab(bl.sourcePath)}
                    className="w-full text-left p-2 rounded-md bg-bg-elevated/60 hover:bg-bg-hover border border-border-subtle transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-accent truncate">
                        {bl.sourceName}
                      </span>
                      <span className="text-[10px] text-fg-subtle shrink-0">L{bl.line}</span>
                    </div>
                    <p className="mt-1 text-2xs text-fg-muted line-clamp-2 break-words">
                      {bl.snippet}
                    </p>
                  </button>
                ))
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Status Bar */}
      <footer className="shrink-0 h-6 px-4 border-t border-border-subtle bg-bg-rail/40 flex items-center justify-between text-[11px] text-fg-subtle">
        <div className="flex items-center gap-3">
          <span>{stats.words} words</span>
          <span>{stats.chars} chars</span>
          <span>~{stats.mins} min read</span>
        </div>
        <div className="flex items-center gap-3">
          <span>Mode: {mode === 'live' ? 'Live Preview' : mode === 'source' ? 'Source' : 'Reading'}</span>
          {mode !== 'reading' && <span>Ctrl+Click [[link]] to open</span>}
        </div>
      </footer>
    </div>
  )
}

function ToolbarBtn({
  title,
  onClick,
  children
}: {
  title: string
  onClick: () => void
  children: JSX.Element
}): JSX.Element {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      className="w-7 h-6 rounded flex items-center justify-center text-fg-muted hover:text-fg-primary hover:bg-bg-hover shrink-0 transition-colors"
    >
      {children}
    </button>
  )
}

function Sep(): JSX.Element {
  return <div className="w-[1px] h-4 bg-border-subtle mx-1 shrink-0" />
}
