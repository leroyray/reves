import React from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'

interface Props {
  children: React.ReactNode
  fallbackTitle?: string
}

interface State {
  hasError: boolean
  message: string
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message ?? 'An unexpected rendering error occurred.'
    }
  }

  componentDidCatch(error: Error): void {
    console.error('[Rêves ErrorBoundary]', error)
  }

  render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="h-full flex flex-col items-center justify-center p-8 text-center bg-bg-surface">
          <div className="w-10 h-10 rounded-lg bg-status-dangerSoft text-status-danger flex items-center justify-center mb-3">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h3 className="text-sm font-semibold text-fg-primary">
            {this.props.fallbackTitle ?? 'Something went wrong rendering this view'}
          </h3>
          <p className="mt-1.5 text-2xs text-fg-muted max-w-md font-mono break-words">
            {this.state.message}
          </p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            className="mt-4 flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-bg-elevated border border-border-default hover:border-accent text-xs text-fg-primary transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Retry</span>
          </button>
        </div>
      )
    }
    return this.props.children
  }
}
