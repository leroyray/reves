import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { EditorState, Compartment, type Extension } from '@codemirror/state'
import {
  EditorView,
  keymap,
  lineNumbers,
  highlightActiveLine,
  placeholder as cmPlaceholder
} from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentWithTab, isolateHistory, undo } from '@codemirror/commands'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { languages } from '@codemirror/language-data'
import { syntaxHighlighting, HighlightStyle } from '@codemirror/language'
import { tags } from '@lezer/highlight'
import { searchKeymap, openSearchPanel } from '@codemirror/search'
import { startCompletion } from '@codemirror/autocomplete'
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
  LayoutTemplate,
  Link2,
  List,
  ListOrdered,
  Minus,
  Network,
  PanelRight,
  Paperclip,
  Pin,
  PinOff,
  Quote,
  Save,
  Search,
  Star,
  Strikethrough,
  Table2
} from 'lucide-react'
import type { BacklinkEntry, EditorViewMode, NoteSidebar as SidebarTab, VaultFile } from '@shared/types'
import { displayFileName, isSamePath } from '@shared/utils'
import { attachFiles, IMAGE_DRAG, pastedFiles } from './imageDrag'
import { NoteProperties } from './NoteProperties'
import { NoteSidebar } from './NoteSidebar'
import { editProperties, hasBrokenProperties, type PropertyEdit } from './properties'
import { linkCompletion } from './linkCompletion'
import { lineOf, onJump, sameHeading } from './noteAnchors'
import { useAppStore } from '@/store/useAppStore'
import { registerEditor, type InsertKind } from '@/utils/activeEditor'
import { planTemplateInsert } from '@/utils/templateText'
import { registerFlusher } from '@/utils/flushRegistry'
import { ImageLightbox, type LightboxImage } from '@/components/ImageLightbox'
import { runCommand } from './templates'
import { parseBannerSource, splitFrontmatter } from './embedUtils'
import { createLivePreviewExtension } from './livePreviewExtension'
import { NoteBanner, ReadingView } from './ReadingView'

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

// CodeMirror turns the browser spellchecker off unless told otherwise
const spellcheckAttrs = (enabled: boolean): Extension =>
  EditorView.contentAttributes.of({ spellcheck: String(enabled) })

interface MarkdownEditorViewProps {
  filePath: string
  /** Only the text, ready for writing. Used beside a web page. */
  compact?: boolean
}

export function MarkdownEditorView({ filePath, compact = false }: MarkdownEditorViewProps): JSX.Element {
  const settings = useAppStore((s) => s.config.settings)
  const pinnedPaths = useAppStore((s) => s.metadata.pinnedPaths)
  const favoritePaths = useAppStore((s) => s.metadata.favoritePaths)
  const indexRevision = useAppStore((s) => s.indexRevision)

  const openOrCreateNoteByLink = useAppStore((s) => s.openOrCreateNoteByLink)
  const openExternal = useAppStore((s) => s.openExternal)
  const revealInExplorer = useAppStore((s) => s.revealInExplorer)
  const togglePinPath = useAppStore((s) => s.togglePinPath)
  const toggleFavoritePath = useAppStore((s) => s.toggleFavoritePath)
  const confirm = useAppStore((s) => s.confirm)
  const notify = useAppStore((s) => s.notify)

  const [content, setContent] = useState('')
  const [savedContent, setSavedContent] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null)
  const [mode, setMode] = useState<EditorViewMode>(() =>
    // A note that was just created is empty, so start it in the editor
    useAppStore.getState().takeFreshNote(filePath) || compact ? 'live' : settings.editorDefaultMode
  )
  const updateSettings = useAppStore((s) => s.updateSettings)
  const sidebar: SidebarTab = compact ? 'closed' : settings.noteSidebar
  const setSidebar = useCallback((tab: SidebarTab) => void updateSettings({ noteSidebar: tab }), [updateSettings])
  const [backlinks, setBacklinks] = useState<BacklinkEntry[]>([])
  const [lightbox, setLightbox] = useState<LightboxImage | null>(null)

  const editorHostRef = useRef<HTMLDivElement>(null)
  const viewRef = useRef<EditorView | null>(null)
  const rootRef = useRef<HTMLDivElement>(null)
  /** Waits for the editor when something is added while reading */
  const pendingInsertRef = useRef<{ text: string; kind: InsertKind } | null>(null)
  const modeCompartmentRef = useRef(new Compartment())
  const lineNumCompartmentRef = useRef(new Compartment())
  const spellcheckCompartmentRef = useRef(new Compartment())
  const autoSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const latestContentRef = useRef('')
  const savedContentRef = useRef('')
  const fileInputRef = useRef<HTMLInputElement>(null)

  const isDirty = content !== savedContent
  const isFavorite = favoritePaths.some((p) => isSamePath(p, filePath))
  const isPinned = pinnedPaths.some((p) => isSamePath(p, filePath))
  const fileName = filePath.replace(/\\/g, '/').split('/').pop() ?? filePath

  const writeQueueRef = useRef<Promise<void>>(Promise.resolve())
  const recentWritesRef = useRef<string[]>([])

  const openImage = useCallback((src: string, alt: string) => setLightbox({ src, alt }), [])
  const closeImage = useCallback(() => setLightbox(null), [])

  const saveFile = useCallback(
    async (textToSave?: string) => {
      const targetText = textToSave ?? latestContentRef.current
      // Writes run one after another so an older version can never land last
      const run = async (): Promise<void> => {
        if (targetText === savedContentRef.current) return
        setSaving(true)
        recentWritesRef.current = [...recentWritesRef.current.slice(-4), targetText]
        const res = await window.reves.fs.writeFileText(filePath, targetText, true)
        setSaving(false)
        if (!res.ok) {
          notify(res.error ?? 'Failed to save note.', 'error')
          return
        }
        savedContentRef.current = targetText
        setSavedContent(targetText)
        setLastSavedAt(Date.now())
      }
      writeQueueRef.current = writeQueueRef.current.then(run, run)
      await writeQueueRef.current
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

  // Save when the window loses focus or closes, not only after the typing pause
  useEffect(() => {
    const flush = async (): Promise<void> => {
      // A property that is still being typed counts too
      const field = document.activeElement
      if (field instanceof HTMLElement && field.closest('.np') && rootRef.current?.contains(field)) field.blur()
      if (useAppStore.getState().config.settings.autoSave) await saveFile()
    }
    const onBlur = (): void => {
      if (useAppStore.getState().config.settings.autoSave) void saveFile()
    }
    window.addEventListener('blur', onBlur)
    const unregister = registerFlusher(flush)
    return () => {
      window.removeEventListener('blur', onBlur)
      unregister()
    }
  }, [saveFile])

  // Follow changes made to this note outside the editor (link updates, other apps, sync)
  useEffect(() => {
    let asking = false
    return window.reves.fs.onChange(async (event) => {
      if (asking || event.event === 'unlink' || !isSamePath(event.path, filePath)) return
      const res = await window.reves.fs.readFileText(filePath)
      if (!res.ok || typeof res.data !== 'string') return
      const disk = res.data
      if (disk === savedContentRef.current || recentWritesRef.current.includes(disk)) return
      if (latestContentRef.current !== savedContentRef.current) {
        if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
        asking = true
        const reload = await confirm({
          title: 'Note changed on disk',
          message: 'Another program changed this note while you had unsaved edits.',
          confirmLabel: 'Load Disk Version',
          cancelLabel: 'Keep My Edits',
          variant: 'warning'
        })
        asking = false
        if (!reload) {
          savedContentRef.current = disk
          setSavedContent(disk)
          await saveFile()
          return
        }
      }
      savedContentRef.current = disk
      latestContentRef.current = disk
      setSavedContent(disk)
      setContent(disk)
      const view = viewRef.current
      if (view) {
        const text = disk.replace(/\r\n/g, '\n')
        view.dispatch({
          changes: { from: 0, to: view.state.doc.length, insert: text },
          selection: { anchor: Math.min(view.state.selection.main.anchor, text.length) },
          filter: false
        })
      }
    })
  }, [filePath, confirm, saveFile])

  // Load backlinks and vault files for autocomplete
  useEffect(() => {
    window.reves.index.getBacklinks(filePath).then((res) => {
      if (res.ok && res.data) setBacklinks(res.data)
    })
    window.reves.index.listFiles().then((res) => {
      if (!res.ok || !res.data) return
      vaultFilesRef.current = res.data
      setVaultFiles(res.data)
    })
  }, [filePath, indexRevision])

  const vaultFilesRef = useRef<VaultFile[]>([])
  const [vaultFiles, setVaultFiles] = useState<VaultFile[]>([])

  /** Takes over new text, from the editor or the properties, and saves it after a pause */
  const noteChanged = useCallback(
    (next: string) => {
      latestContentRef.current = next
      setContent(next)
      const { autoSave, autoSaveDelayMs } = useAppStore.getState().config.settings
      if (!autoSave) return
      if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current)
      autoSaveTimerRef.current = setTimeout(() => void saveFile(next), autoSaveDelayMs)
    },
    [saveFile]
  )

  /** Earlier texts of the note, for undoing property changes while reading */
  const readingUndoRef = useRef<Array<{ before: string; after: string }>>([])
  useEffect(() => {
    readingUndoRef.current = []
  }, [filePath, mode])

  const editProperty = useCallback(
    (edit: PropertyEdit) => {
      const view = viewRef.current
      const before = latestContentRef.current
      const change = editProperties(view ? view.state.doc.toString() : before.replace(/\r\n/g, '\n'), edit)
      if (!change) {
        notify("This note's properties could not be read, so nothing was changed. You can fix them in Source.", 'error')
        return
      }
      if (change.to === 0 && !change.insert) return
      if (view) {
        const changes = view.state.changes({ from: 0, to: change.to, insert: change.insert })
        view.dispatch({
          changes,
          // The cursor stays in the text, after the properties
          selection: view.state.selection.map(changes, 1),
          annotations: isolateHistory.of('full'),
          // Live guards the hidden properties against typing
          filter: false
        })
        return
      }
      const text = change.insert + before.replace(/\r\n/g, '\n').slice(change.to)
      const after = before.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text
      readingUndoRef.current.push({ before, after })
      noteChanged(after)
    },
    [noteChanged, notify]
  )

  const undoProperty = useCallback(() => {
    if (viewRef.current) {
      undo(viewRef.current)
      return
    }
    const last = readingUndoRef.current.pop()
    // Not when another program changed the note since
    if (last && last.after === latestContentRef.current) noteChanged(last.before)
  }, [noteChanged])

  const insertIntoView = useCallback((view: EditorView, text: string, kind: InsertKind) => {
    const doc = view.state.doc.toString()
    if (kind === 'end') {
      const gap = doc.trim() === '' || doc.endsWith('\n\n') ? '' : doc.endsWith('\n') ? '\n' : '\n\n'
      const at = doc.length + gap.length + text.length
      view.dispatch({
        changes: { from: doc.length, insert: gap + text },
        selection: { anchor: at },
        effects: EditorView.scrollIntoView(at),
        userEvent: 'input'
      })
      return
    }
    const { from, to } = view.state.selection.main
    const { changes, cursor } =
      kind === 'template'
        ? planTemplateInsert(doc, text, from, to)
        : { changes: [{ from, to, insert: text }], cursor: from + text.length }
    view.dispatch({
      changes,
      selection: { anchor: cursor },
      scrollIntoView: true,
      userEvent: 'input',
      // Live hides the properties and guards them against edits, but a template may add to them
      filter: kind !== 'template'
    })
    // After a closing dialog has given the focus back
    setTimeout(() => view.focus())
  }, [])

  // Let hotkeys and the template list reach this note
  useEffect(
    () =>
      registerEditor({
        filePath,
        root: () => rootRef.current,
        insert: (text, kind) => {
          if (viewRef.current) {
            insertIntoView(viewRef.current, text, kind)
            return
          }
          const waiting = pendingInsertRef.current
          pendingInsertRef.current = waiting && kind === 'end' ? { text: `${waiting.text}\n${text}`, kind: waiting.kind } : { text, kind }
          setMode('live')
        }
      }),
    [filePath, insertIntoView]
  )

  // Mount CodeMirror 6 when in edit modes
  useEffect(() => {
    if (loading || mode === 'reading' || !editorHostRef.current) return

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

    const usesCrlf = latestContentRef.current.includes('\r\n')
    const doc = latestContentRef.current.replace(/\r\n/g, '\n')
    const state = EditorState.create({
      doc,
      // Start in the text, not in the hidden properties
      selection: { anchor: mode === 'live' ? splitFrontmatter(doc).bodyStart : 0 },
      extensions: [
        history(),
        highlightActiveLine(),
        EditorView.lineWrapping,
        spellcheckCompartmentRef.current.of(spellcheckAttrs(settings.spellcheckEnabled)),
        cmPlaceholder('Start writing in Markdown... Type [[ to link a note'),
        markdown({ base: markdownLanguage, codeLanguages: languages }),
        syntaxHighlighting(editorHighlightStyle),
        EditorView.domEventHandlers({
          paste: (e, v) => {
            const files = pastedFiles(e.clipboardData)
            if (files.length === 0) return false
            e.preventDefault()
            void insertFilesRef.current(v, files, true)
            return true
          },
          // A picture of this note that is dropped back into the text stays where it was
          drop: (e) => e.dataTransfer?.types.includes(IMAGE_DRAG) ?? false
        }),
        linkCompletion({ notePath: filePath, files: () => vaultFilesRef.current }),
        lineNumCompartmentRef.current.of(settings.editorLineNumbers ? lineNumbers() : []),
        modeCompartmentRef.current.of(
          mode === 'live'
            ? createLivePreviewExtension({
                notePath: filePath,
                onOpenWikiLink: (target) => openOrCreateNoteByLink(target, filePath),
                onOpenImageLightbox: openImage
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
            // Keep Windows line endings in files that already use them
            const text = update.state.doc.toString()
            const next = usesCrlf ? text.replace(/\n/g, '\r\n') : text
            noteChanged(next)
          }
        })
      ]
    })

    const view = new EditorView({
      state,
      parent: editorHostRef.current
    })
    viewRef.current = view

    const pending = pendingInsertRef.current
    if (pending) {
      pendingInsertRef.current = null
      // There was no cursor while reading, so it goes at the end
      view.dispatch({ selection: { anchor: view.state.doc.length } })
      insertIntoView(view, pending.text, pending.kind)
    }

    return () => {
      view.destroy()
      viewRef.current = null
    }
  }, [loading, mode, filePath, saveFile, noteChanged, openOrCreateNoteByLink, openImage, insertIntoView])

  // Links to a heading or a paragraph
  useEffect(() => {
    if (loading) return
    return onJump(filePath, (anchor) => {
      const view = viewRef.current
      let target: Element | null | undefined
      if (view) {
        const line = lineOf(view.state.doc.toString(), anchor)
        if (line === null) return
        const at = view.state.doc.line(line + 1).from
        view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin: 60 }) })
        view.focus()
        return
      }
      const page = rootRef.current?.querySelector('.reves-markdown-reading')
      const wanted = anchor.split('#').pop()!.trim()
      if (wanted.startsWith('^')) {
        const mark = [...(page?.querySelectorAll<HTMLElement>('[data-block]') ?? [])].find((m) => m.dataset.block === wanted.slice(1).toLowerCase())
        target = mark?.closest('li, p, blockquote') ?? mark
        // A mark on a line of its own belongs to what is above it
        if (target?.textContent?.trim() === '') target = target.previousElementSibling ?? target
      } else {
        target = [...(page?.querySelectorAll('h1,h2,h3,h4,h5,h6') ?? [])].find((h) => sameHeading(h.textContent ?? '', wanted))
      }
      if (!target) return
      target.scrollIntoView({ block: 'start' })
      target.classList.add('reves-jump')
      setTimeout(() => {
        // Pictures above it may have loaded and moved it
        target.scrollIntoView({ block: 'start' })
      }, 350)
      setTimeout(() => target.classList.remove('reves-jump'), 2000)
    })
  }, [filePath, loading, mode])

  // Apply editor settings without recreating the editor
  useEffect(() => {
    const view = viewRef.current
    if (!view) return
    view.dispatch({
      effects: [
        lineNumCompartmentRef.current.reconfigure(settings.editorLineNumbers ? lineNumbers() : []),
        spellcheckCompartmentRef.current.reconfigure(spellcheckAttrs(settings.spellcheckEnabled))
      ]
    })
  }, [settings.editorLineNumbers, settings.spellcheckEnabled])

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

  /** Selected text becomes the search */
  const insertLinkBrackets = (): void => {
    const view = viewRef.current
    if (!view) return
    insertSnippet('[[', ']]')
    view.dispatch({ selection: { anchor: view.state.selection.main.to } })
    startCompletion(view)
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

  const handleAttachFiles = async (files: FileList | null, at?: { x: number; y: number }): Promise<void> => {
    if (!files || files.length === 0) return
    const view = viewRef.current
    if (!view) {
      notify('Switch to Live or Source to add files to the text.', 'info')
      return
    }
    // Where they were dropped, or else at the cursor
    const pos = at ? view.posAtCoords(at) : null
    if (pos !== null) view.dispatch({ selection: { anchor: pos } })
    await insertFiles(view, Array.from(files), false)
  }

  /** Saves the files beside the note and shows them at the cursor */
  const insertFiles = async (view: EditorView, files: File[], pasted: boolean): Promise<void> => {
    try {
      const embeds = (await attachFiles(filePath, files, pasted)).map((target) => `![[${target}]]`).join('\n')
      // The note was closed or switched to reading in the meantime
      if (viewRef.current !== view) {
        notify('Saved beside the note, but not added to it, as the editor was closed.', 'error')
        return
      }
      const { from, to } = view.state.selection.main
      const line = view.state.doc.lineAt(from)
      // On a line of its own it shows as a picture right away; within a sentence it stays there
      const isAlone = !line.text.slice(0, from - line.from).trim() && !view.state.sliceDoc(to, view.state.doc.lineAt(to).to).trim()
      const insert = isAlone || files.length > 1 ? `${embeds}\n` : embeds
      view.dispatch({
        changes: { from, to, insert },
        selection: { anchor: from + insert.length },
        scrollIntoView: true,
        annotations: isolateHistory.of('full'),
        userEvent: 'input.paste'
      })
      view.focus()
    } catch (error) {
      notify((error as Error).message, 'error')
    }
  }
  const insertFilesRef = useRef(insertFiles)
  insertFilesRef.current = insertFiles

  // Stats
  const stats = useMemo(() => {
    const trimmed = content.trim()
    const words = trimmed ? trimmed.split(/\s+/).length : 0
    const mins = Math.max(1, Math.ceil(words / 200))
    return { words, chars: content.length, mins }
  }, [content])

  const note = useMemo(() => splitFrontmatter(content), [content])
  const isBroken = useMemo(() => note.frontmatter === null && hasBrokenProperties(content), [note, content])
  const banner = parseBannerSource(note.frontmatter?.banner)

  if (loading) {
    return (
      <div className="h-full flex items-center justify-center text-xs text-fg-muted">
        Loading note...
      </div>
    )
  }

  const templateKeys = settings.hotkeys?.['insert-template']

  return (
    <div
      ref={rootRef}
      className="h-full flex flex-col overflow-hidden bg-bg-surface"
      onDragOver={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
        }
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          e.preventDefault()
          void handleAttachFiles(e.dataTransfer.files, { x: e.clientX, y: e.clientY })
        }
      }}
    >
      {/* Top Note Header */}
      {!compact && (
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-2 border-b border-border-subtle bg-bg-surface">
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-xs font-semibold text-fg-primary truncate">
              {displayFileName(fileName, settings.hideMarkdownExtension)}
            </span>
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
              onClick={() => setSidebar(sidebar === 'closed' ? 'properties' : 'closed')}
              // Opens for a picture that is being dragged to a property
              onDragEnter={() => sidebar !== 'properties' && setSidebar('properties')}
              title={sidebar === 'closed' ? 'Show Properties and Backlinks' : 'Hide the Panel'}
              aria-pressed={sidebar !== 'closed'}
              className={`px-2 py-1 rounded text-2xs flex items-center gap-1 transition-colors ${
                sidebar !== 'closed'
                  ? 'bg-accent-soft text-accent'
                  : 'text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
              }`}
            >
              <PanelRight className="w-3 h-3" />
              <span>Properties</span>
            </button>

            <button
              type="button"
              onClick={() => toggleFavoritePath(filePath)}
              title={isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
              className="p-1 rounded text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
            >
              <Star
                className={`w-3.5 h-3.5 ${isFavorite ? 'text-[#d49a47] fill-[#d49a47]' : ''}`}
              />
            </button>
            <button
              type="button"
              onClick={() => togglePinPath(filePath)}
              title={isPinned ? 'Unpin from Top of Folder' : 'Pin to Top of Folder'}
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
      )}

      {/* Formatting Toolbar (edit modes) */}
      {mode !== 'reading' && !compact && (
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
          <ToolbarBtn title="Internal Wiki-Link" onClick={insertLinkBrackets}>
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
          <ToolbarBtn title={`Insert Template${templateKeys ? ` (${templateKeys})` : ''}`} onClick={() => runCommand('insert-template')}>
            <LayoutTemplate className="w-3.5 h-3.5" />
          </ToolbarBtn>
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

      {/* Note and its panel */}
      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 min-w-0 overflow-y-auto">
          {banner && mode !== 'source' && (
            <NoteBanner source={banner} notePath={filePath} onOpenImage={openImage} />
          )}
          {mode === 'reading' ? (
            <ReadingView
              body={note.body}
              frontmatter={note.frontmatter}
              notePath={filePath}
              onOpenImage={openImage}
            />
          ) : (
            <div className="min-h-full max-w-4xl mx-auto px-6 py-5">
              <div ref={editorHostRef} className="reves-cm-host" />
            </div>
          )}
        </div>

        {/* Properties and Backlinks */}
        {sidebar !== 'closed' && (
          <NoteSidebar
            tab={sidebar}
            onTab={setSidebar}
            backlinks={backlinks}
            propertyCount={Object.keys(note.frontmatter ?? {}).length}
          >
            <NoteProperties
              key={filePath}
              properties={note.frontmatter}
              isBroken={isBroken}
              notePath={filePath}
              files={vaultFiles}
              onEdit={editProperty}
              onUndo={undoProperty}
              onShowSource={() => setMode('source')}
            />
          </NoteSidebar>
        )}
      </div>

      {/* Status Bar */}
      <footer className="shrink-0 h-6 px-4 border-t border-border-subtle bg-bg-rail/40 flex items-center justify-between text-[11px] text-fg-subtle">
        <div className="flex items-center gap-3">
          <span>{stats.words} words</span>
          <span>{stats.chars} chars</span>
          <span>~{stats.mins} min read</span>
        </div>
        {!compact && (
          <div className="flex items-center gap-3">
            <span>Mode: {mode === 'live' ? 'Live Preview' : mode === 'source' ? 'Source' : 'Reading'}</span>
            {mode !== 'reading' && <span>Ctrl+Click [[link]] to open</span>}
          </div>
        )}
      </footer>

      {lightbox && <ImageLightbox image={lightbox} onClose={closeImage} />}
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
