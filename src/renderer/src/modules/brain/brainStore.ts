import { create } from 'zustand'

/** The way the brain is cut: from the side, from above or from the front */
export type Plane = 'sagittal' | 'horizontal' | 'coronal'

interface BrainState {
  /** The part whose card is open */
  region: string | null
  transmitter: string | null
  /** The part under the pointer */
  hover: string | null
  plane: Plane
  /** Draw the model with characters. Remembered. */
  ascii: boolean
  /** How much is cut away, 0 to 1 */
  cut: number
  /** Of the outer surface, 0 to 1 */
  opacity: number
  /** Where the camera is, kept while the page is closed */
  camera: { yaw: number; pitch: number; zoom: number }
}

export const START_CAMERA = { yaw: 1.15, pitch: -0.12, zoom: 1 }

export const useBrain = create<BrainState>(() => ({
  region: null,
  transmitter: null,
  hover: null,
  plane: 'sagittal',
  ascii: localStorage.getItem('reves-brain-ascii') === '1',
  cut: 0,
  opacity: 1,
  camera: START_CAMERA
}))
