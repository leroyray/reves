import type { Ease, Preset } from '@shared/flashcards'

/** Anki's SM-2 scheduling. Days are counted from the day the collection was made. */

export const TYPE = { fresh: 0, learning: 1, review: 2, relearning: 3 } as const
export const QUEUE = { userBuried: -3, buried: -2, suspended: -1, fresh: 0, learning: 1, review: 2, dayLearning: 3 } as const

export interface Scheduling {
  type: number
  queue: number
  /** Position for new cards, a day for reviews, or seconds since 1970 while learning */
  due: number
  ivl: number
  /** Ease in thousandths */
  factor: number
  reps: number
  lapses: number
  /** Steps left */
  left: number
}

export interface Clock {
  now: number // Seconds
  today: number
  /** When the next day starts, in seconds */
  cutoff: number
  /** Which day a moment falls on */
  dayOf: (seconds: number) => number
}

export interface Outcome {
  card: Scheduling
  /** Seconds while learning, days for reviews */
  wait: { seconds: number } | { days: number }
  isLeech: boolean
}

const ROLLOVER_HOUR = 4
const DAY = 86400

/** The number of a calendar day, unaffected by daylight saving */
function dateNumber(seconds: number): number {
  const d = new Date(seconds * 1000)
  d.setHours(d.getHours() - ROLLOVER_HOUR)
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
}

export function clockFor(created: number, nowMs = Date.now()): Clock {
  const first = dateNumber(created)
  const next = new Date(nowMs)
  next.setHours(next.getHours() - ROLLOVER_HOUR)
  next.setDate(next.getDate() + 1)
  next.setHours(ROLLOVER_HOUR, 0, 0, 0)
  const now = Math.floor(nowMs / 1000)
  return { now, today: dateNumber(now) - first, cutoff: Math.floor(next.getTime() / 1000), dayOf: (s) => dateNumber(s) - first }
}

/** 0 to 1, the same each time for one card and review, so that a button does what it says */
function chance(seed: number): number {
  let h = Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d)
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39)
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32
}

/** Spreads reviews out a little, so that cards learned together do not stay together */
function fuzzed(interval: number, min: number, max: number, seed: number): number {
  const clamp = (n: number): number => Math.max(Math.min(n, max), Math.min(min, max))
  if (interval < 2.5) return clamp(Math.round(interval))
  const share = (from: number, to: number, by: number): number => Math.max(0, Math.min(interval, to) - from) * by
  const delta = 1 + share(2.5, 7, 0.15) + share(7, 20, 0.1) + share(20, Infinity, 0.05)
  const low = clamp(Math.max(2, Math.round(interval - delta)))
  const high = clamp(Math.round(interval + delta))
  return low + Math.floor(chance(seed) * (high - low + 1))
}

export function answerCard(card: Scheduling, ease: Ease, preset: Preset, clock: Clock, seed: number): Outcome {
  const base = { ...card, reps: card.reps + 1 }
  const max = Math.max(1, preset.maximumInterval)

  const review = (days: number, extra: Partial<Scheduling> = {}): Outcome => ({
    card: { ...base, type: TYPE.review, queue: QUEUE.review, due: clock.today + days, ivl: days, left: 0, ...extra },
    wait: { days },
    isLeech: false
  })
  const step = (minutes: number, left: number, extra: Partial<Scheduling> = {}): Outcome => {
    const seconds = Math.round(minutes * 60)
    const at = clock.now + seconds
    const sameDay = at < clock.cutoff
    const type = card.type === TYPE.review || card.type === TYPE.relearning ? TYPE.relearning : TYPE.learning
    return {
      card: { ...base, type, queue: sameDay ? QUEUE.learning : QUEUE.dayLearning, due: sameDay ? at : Math.max(clock.today + 1, clock.dayOf(at)), left, ...extra },
      wait: { seconds },
      isLeech: false
    }
  }
  /** Again, Hard and Good within the steps. Null when the steps are done. */
  const alongSteps = (steps: number[]): Outcome | null => {
    if (!steps.length || ease === 4) return null
    const left = card.type === TYPE.fresh ? steps.length : Math.min(Math.max(card.left % 1000, 1), steps.length)
    const at = steps.length - left
    if (ease === 1) return step(steps[0], steps.length)
    if (ease === 2) {
      if (at > 0) return step(steps[at], left)
      return step(steps.length > 1 ? (steps[0] + steps[1]) / 2 : Math.min(steps[0] * 1.5, steps[0] + 1440), left)
    }
    return at + 1 < steps.length ? step(steps[at + 1], left - 1) : null
  }

  if (card.type === TYPE.fresh || card.type === TYPE.learning) {
    const next = alongSteps(preset.learningSteps)
    if (next) return next
    const days = ease === 4 ? preset.easyInterval : preset.graduatingInterval
    return review(fuzzed(days, 1, max, seed), { factor: Math.round(preset.startingEase * 1000) })
  }

  const factor = card.factor >= 1300 ? card.factor : Math.round(preset.startingEase * 1000)

  if (card.type === TYPE.relearning) {
    const next = alongSteps(preset.relearningSteps)
    if (next) return next
    const days = Math.max(1, card.ivl)
    return review(Math.min(ease === 4 ? days + 1 : days, max), { factor })
  }

  if (ease === 1) {
    const lapses = card.lapses + 1
    const days = Math.min(max, Math.max(preset.minimumInterval, 1, Math.round(card.ivl * preset.lapseInterval)))
    const lapsed = { lapses, factor: Math.max(1300, factor - 200), ivl: days }
    const next = preset.relearningSteps.length ? step(preset.relearningSteps[0], preset.relearningSteps.length, lapsed) : review(days, lapsed)
    const { leechThreshold: limit } = preset
    // A leech is reported at the threshold, and again each time half as many lapses are added
    next.isLeech = limit > 0 && lapses >= limit && (lapses - limit) % Math.max(1, Math.ceil(limit / 2)) === 0
    return next
  }

  const ivl = Math.max(1, card.ivl)
  const late = Math.max(0, clock.today - card.due)
  const grow = (days: number, above: number): number => fuzzed(days * preset.intervalModifier, above + 1, max, seed)
  const hard = grow(ivl * preset.hardInterval, preset.hardInterval > 1 ? ivl : 0)
  if (ease === 2) return review(hard, { factor: Math.max(1300, factor - 150) })
  const good = grow((ivl + late / 2) * (factor / 1000), preset.hardInterval > 1 ? hard : ivl)
  if (ease === 3) return review(good, { factor })
  return review(grow((ivl + late) * (factor / 1000) * preset.easyBonus, good), { factor: factor + 150 })
}

export function describeWait(wait: Outcome['wait']): string {
  const unit = (n: number, name: string): string => {
    const shown = Math.round(n * 10) / 10
    return `${shown} ${name}${shown === 1 || name === 'min' ? '' : 's'}`
  }
  if ('seconds' in wait) {
    const { seconds } = wait
    if (seconds < 60) return '< 1 min'
    if (seconds < 3600) return unit(Math.round(seconds / 60), 'min')
    return seconds < DAY ? unit(seconds / 3600, 'hour') : unit(seconds / DAY, 'day')
  }
  if (wait.days < 30) return unit(wait.days, 'day')
  return wait.days < 365 ? unit(wait.days / 30, 'month') : unit(wait.days / 365, 'year')
}
