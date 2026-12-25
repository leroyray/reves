import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react'
import { useAppStore } from '@/store/useAppStore'

export function ConfirmDialog(): JSX.Element | null {
  const req = useAppStore((s) => s.confirmRequest)
  const resolveConfirm = useAppStore((s) => s.resolveConfirm)

  useEffect(() => {
    if (!req) return
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') resolveConfirm(false)
      if (e.key === 'Enter') resolveConfirm(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [req, resolveConfirm])

  if (!req) return null

  const isDanger = req.variant === 'danger'
  const isWarning = req.variant === 'warning'

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-md rounded-lg bg-bg-elevated border border-border-default shadow-2xl shadow-black/50 p-5 animate-fade-in">
        <div className="flex items-start gap-3">
          {(isDanger || isWarning) && (
            <div
              className={`w-8 h-8 rounded-md shrink-0 flex items-center justify-center ${
                isDanger
                  ? 'bg-status-dangerSoft text-status-danger'
                  : 'bg-status-warning/15 text-status-warning'
              }`}
            >
              <AlertTriangle className="w-4 h-4" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <h2 className="text-sm font-semibold text-fg-primary">{req.title}</h2>
            <p className="mt-1.5 text-xs text-fg-secondary leading-relaxed">{req.message}</p>
            {req.detail && (
              <pre className="mt-2.5 p-2.5 rounded bg-bg-input border border-border-subtle text-2xs text-fg-muted font-mono whitespace-pre-wrap break-all selectable">
                {req.detail}
              </pre>
            )}
          </div>
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => resolveConfirm(false)}
            className="px-3 py-1.5 rounded text-xs font-medium text-fg-secondary hover:text-fg-primary hover:bg-bg-hover border border-border-default transition-colors"
          >
            {req.cancelLabel ?? 'Cancel'}
          </button>
          <button
            type="button"
            onClick={() => resolveConfirm(true)}
            className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
              isDanger
                ? 'bg-status-danger text-white hover:opacity-90'
                : 'bg-accent text-accent-fg hover:bg-accent-hover'
            }`}
          >
            {req.confirmLabel ?? 'Confirm'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function PromptDialog(): JSX.Element | null {
  const req = useAppStore((s) => s.promptRequest)
  const resolvePrompt = useAppStore((s) => s.resolvePrompt)
  const [value, setValue] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (!req) return
    setValue(req.initialValue ?? '')
    requestAnimationFrame(() => {
      const el = inputRef.current
      if (!el) return
      el.focus()
      // Select stem before extension if renaming a file
      const dot = (req.initialValue ?? '').lastIndexOf('.')
      if (dot > 0) {
        el.setSelectionRange(0, dot)
      } else {
        el.select()
      }
    })
  }, [req])

  if (!req) return null

  const submit = (): void => {
    resolvePrompt(value.trim() ? value : null)
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-sm rounded-lg bg-bg-elevated border border-border-default shadow-2xl shadow-black/50 p-5 animate-fade-in">
        <h2 className="text-sm font-semibold text-fg-primary">{req.title}</h2>
        {req.message && <p className="mt-1 text-xs text-fg-muted">{req.message}</p>}
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') resolvePrompt(null)
            if (e.key === 'Enter') submit()
          }}
          placeholder={req.placeholder}
          className="mt-3 w-full px-2.5 py-2 rounded bg-bg-input border border-border-default focus:border-accent focus:outline-none text-xs text-fg-primary placeholder:text-fg-subtle"
        />
        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => resolvePrompt(null)}
            className="px-3 py-1.5 rounded text-xs font-medium text-fg-secondary hover:text-fg-primary hover:bg-bg-hover border border-border-default transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={!value.trim()}
            className="px-3 py-1.5 rounded text-xs font-medium bg-accent text-accent-fg hover:bg-accent-hover disabled:opacity-40 transition-colors"
          >
            {req.confirmLabel ?? 'Save'}
          </button>
        </div>
      </div>
    </div>
  )
}

export function ToastHost(): JSX.Element | null {
  const toasts = useAppStore((s) => s.toasts)
  const dismissToast = useAppStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div className="fixed bottom-4 right-4 z-[110] flex flex-col gap-2 max-w-sm">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className="flex items-center gap-2.5 px-3 py-2 rounded-md bg-bg-elevated border border-border-default shadow-lg shadow-black/40 text-xs text-fg-primary animate-fade-in"
        >
          {toast.type === 'success' && (
            <CheckCircle2 className="w-3.5 h-3.5 text-status-success shrink-0" />
          )}
          {toast.type === 'error' && (
            <XCircle className="w-3.5 h-3.5 text-status-danger shrink-0" />
          )}
          {toast.type === 'info' && <Info className="w-3.5 h-3.5 text-accent shrink-0" />}
          <span className="flex-1 min-w-0 break-words">{toast.message}</span>
          <button
            type="button"
            onClick={() => dismissToast(toast.id)}
            className="text-fg-muted hover:text-fg-primary shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      ))}
    </div>
  )
}
