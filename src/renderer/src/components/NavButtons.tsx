import { ArrowLeft, ArrowRight } from 'lucide-react'
import { navigate, useNavHistory } from '@/store/navHistory'

const BUTTON =
  'w-7 h-7 rounded flex items-center justify-center text-fg-muted enabled:hover:text-fg-primary enabled:hover:bg-bg-hover disabled:opacity-35 transition-colors'

/** Back and forward through everything that was open, in any tab or split */
export function NavButtons(): JSX.Element {
  const canBack = useNavHistory((s) => s.back.length > 0)
  const canForward = useNavHistory((s) => s.forward.length > 0)
  return (
    <div data-nav className="flex items-center shrink-0 pr-1 mr-0.5 border-r border-border-subtle">
      <button type="button" onClick={() => void navigate('back')} disabled={!canBack} aria-label="Back" title="Back (Alt+Left)" className={BUTTON}>
        <ArrowLeft className="w-4 h-4" />
      </button>
      <button type="button" onClick={() => void navigate('forward')} disabled={!canForward} aria-label="Forward" title="Forward (Alt+Right)" className={BUTTON}>
        <ArrowRight className="w-4 h-4" />
      </button>
    </div>
  )
}
