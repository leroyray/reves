import { noise } from '@/theme/cyber'

/** How long one shine lasts, in seconds */
const SHINE = 1.3
/** Share of the turns in which a note shines */
const CHANCE = 0.16

/** How brightly the note with this number shines right now, 0 to 1. Mostly 0: each note takes its own random turns. */
export function glitter(index: number, time: number): number {
  const wait = 3 + 4 * noise(index, 1, 21)
  const turns = time / wait + noise(index, 2, 21)
  const turn = Math.floor(turns)
  // Kept small, as the noise loses its randomness for large numbers
  if (noise(index, turn % 997, 22) > CHANCE) return 0
  const at = ((turns - turn) * wait) / SHINE
  return at < 1 ? Math.sin(Math.PI * at) ** 2 : 0
}
