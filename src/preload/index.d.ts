import type { RevesAPI } from './index'

declare global {
  interface Window {
    reves: RevesAPI
  }
}

export {}
