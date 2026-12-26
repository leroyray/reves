import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'
import { BUILT_IN, COMMANDS, hotkeyOf, hotkeyProblem, recorder, type CommandId } from '@/utils/hotkeys'

function Keys({ keys }: { keys: string }): JSX.Element {
  return (
    <kbd className="px-1.5 py-0.5 rounded bg-bg-elevated border border-border-default font-mono text-2xs text-fg-primary whitespace-nowrap">
      {keys.replace(/\+(?=.)/g, ' + ')}
    </kbd>
  )
}

export function HotkeySettings(): JSX.Element {
  const hotkeys = useAppStore((s) => s.config.settings.hotkeys) ?? {}
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [recording, setRecording] = useState<CommandId | null>(null)
  const [problem, setProblem] = useState<{ id: CommandId; text: string } | null>(null)

  const save = (id: CommandId, keys: string | null): void => {
    const next = { ...hotkeys }
    if (keys) next[id] = keys
    else delete next[id]
    setProblem(null)
    void updateSettings({ hotkeys: next })
  }

  useEffect(() => {
    if (!recording) return
    recorder.active = true
    const stop = (): void => setRecording(null)
    const onKey = (e: KeyboardEvent): void => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return stop()
      const keys = hotkeyOf(e)
      if (!keys) return
      const text = hotkeyProblem(keys, recording, hotkeys)
      if (text) {
        setProblem({ id: recording, text })
        return
      }
      save(recording, keys)
      stop()
    }
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('mousedown', stop, true)
    window.addEventListener('blur', stop)
    return () => {
      recorder.active = false
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('mousedown', stop, true)
      window.removeEventListener('blur', stop)
    }
  }, [recording, hotkeys])

  return (
    <>
      <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40">
        {COMMANDS.map(({ id, label, description }) => {
          const keys = hotkeys[id]
          const isRecording = recording === id
          return (
            <div key={id} className="px-4 py-3">
              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-fg-primary">{label}</div>
                  <div className="mt-0.5 text-2xs text-fg-muted">{description}</div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {keys && !isRecording && <Keys keys={keys} />}
                  <button
                    type="button"
                    aria-label={isRecording ? `Press the keys for ${label}` : `${keys ? 'Change' : 'Set'} hotkey for ${label}`}
                    onClick={() => {
                      setProblem(null)
                      setRecording(id)
                    }}
                    className={`px-2.5 py-1.5 rounded text-2xs border transition-colors ${
                      isRecording
                        ? 'border-accent bg-accent-soft text-accent'
                        : 'border-border-default text-fg-secondary hover:text-fg-primary hover:bg-bg-hover'
                    }`}
                  >
                    {isRecording ? 'Press keys… (Esc to cancel)' : keys ? 'Change' : 'Set hotkey'}
                  </button>
                  {keys && !isRecording && (
                    <button
                      type="button"
                      aria-label={`Remove hotkey for ${label}`}
                      title="Remove hotkey"
                      onClick={() => save(id, null)}
                      className="p-1.5 rounded text-fg-muted hover:text-fg-primary hover:bg-bg-hover transition-colors"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>
              {problem?.id === id && (
                <p role="alert" className="mt-1.5 text-2xs text-status-danger">{problem.text}</p>
              )}
            </div>
          )
        })}
      </div>

      <div>
        <h3 className="mb-2 text-xs font-semibold text-fg-primary">Built-in shortcuts</h3>
        <div className="rounded-lg border border-border-subtle divide-y divide-border-subtle bg-bg-rail/40">
          {BUILT_IN.map(({ keys, label }) => (
            <div key={label} className="px-4 py-2 flex items-center justify-between gap-4">
              <span className="text-xs text-fg-secondary">{label}</span>
              <span className="flex items-center gap-1.5 text-2xs text-fg-muted">
                <Keys keys={keys[0]} />
                {keys.length > 1 && (<>{keys.length > 2 ? 'to' : 'and'} <Keys keys={keys[keys.length - 1]} /></>)}
              </span>
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
