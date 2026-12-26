import { useEffect, useState } from 'react'

/** Re-renders on every full second, or every full minute. */
export function useNow(unit: 'second' | 'minute' = 'second'): Date {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const step = unit === 'second' ? 1000 : 60_000
    let timer: ReturnType<typeof setTimeout>
    const tick = (): void => {
      setNow(new Date())
      timer = setTimeout(tick, step - (Date.now() % step) + 5)
    }
    timer = setTimeout(tick, step - (Date.now() % step) + 5)
    return () => clearTimeout(timer)
  }, [unit])
  return now
}

export function formatTime(
  date: Date,
  clock24h: boolean,
  options: { seconds?: boolean; timeZone?: string } = {}
): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: clock24h ? '2-digit' : 'numeric',
    minute: '2-digit',
    second: options.seconds ? '2-digit' : undefined,
    hourCycle: clock24h ? 'h23' : 'h12',
    timeZone: options.timeZone
  }).format(date)
}

/** Local calendar day as YYYY-MM-DD (toISOString would use UTC and be a day off at night). */
export function dayKey(date: Date): string {
  const pad = (n: number): string => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}

export function startOfWeek(date: Date, mondayFirst: boolean): Date {
  return addDays(date, -((date.getDay() - (mondayFirst ? 1 : 0) + 7) % 7))
}

export function weekdayNames(mondayFirst: boolean, style: 'short' | 'narrow' = 'short'): string[] {
  const first = startOfWeek(new Date(2024, 0, 3), mondayFirst)
  return Array.from({ length: 7 }, (_, i) =>
    addDays(first, i).toLocaleDateString('en-US', { weekday: style })
  )
}

export function greeting(date: Date): { name: string; line: string } {
  const h = date.getHours()
  if (h < 5) return { name: 'Late night', line: 'Rest is part of the work.' }
  if (h < 12) return { name: 'Morning', line: 'Start small. Start now.' }
  if (h < 17) return { name: 'Afternoon', line: 'Keep going, one thing at a time.' }
  if (h < 21) return { name: 'Evening', line: 'Slow down. Take stock.' }
  return { name: 'Night', line: 'Wind down. Reflect.' }
}
