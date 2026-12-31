import { useLayoutEffect, useRef, useState } from 'react'
import { Check, ChevronLeft, ChevronRight, Pencil, Plus } from 'lucide-react'
import { newId, type Habit } from '@shared/dashboard'
import { ACCENT_PRESETS } from '@shared/types'
import { useAppStore } from '@/store/useAppStore'
import { habitColor, useAccent, useCyber } from '@/theme/cyber'
import { useDashboardStore } from '../dashboardStore'
import { addDays, dayKey, startOfWeek, useNow, weekdayNames } from '../time'
import { Field, IconButton, Modal } from '../ui'

/** Days in a row up to today. Today does not break a streak until it is over. */
export function streakOf(done: Set<string>, today: Date): number {
  let day = done.has(dayKey(today)) ? today : addDays(today, -1)
  let count = 0
  while (done.has(dayKey(day))) {
    count++
    day = addDays(day, -1)
  }
  return count
}

const longDate = (d: Date): string =>
  d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })

/** Height of the Less/More line with its margin */
const LEGEND = 24

interface HeatSize { cellW: number; cellH: number; gap: number; compact: boolean }

/** Squares that fit a whole year into the width, flatter when the widget is short. Compact leaves out the weekday names and shortens the months. */
function fitHeatmap(width: number, height: number, weeks: number): HeatSize {
  const withNames = (width - 27) / weeks
  const compact = withNames < 6
  const pitch = Math.max(3, compact ? width / weeks : withNames)
  const gap = pitch >= 14 ? 3 : pitch >= 9 ? 2 : 1
  const cellW = Math.floor((pitch - gap) * 100) / 100
  const cellH = Math.min(cellW, Math.max(8, Math.floor(((height - 13) / 7 - gap) * 100) / 100))
  return { cellW, cellH, gap, compact }
}

function Heatmap({ habits, color, today, mondayFirst, onPick }: {
  habits: Habit[]
  color: string
  today: Date
  mondayFirst: boolean
  onPick: (day: Date) => void
}): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const year = today.getFullYear()
  const first = startOfWeek(new Date(year, 0, 1), mondayFirst)
  const last = startOfWeek(new Date(year, 11, 31), mondayFirst)
  // Rounded, because a clock change makes one of the weeks an hour longer or shorter
  const weeks = Math.round((last.getTime() - first.getTime()) / (7 * 86_400_000)) + 1
  const [size, setSize] = useState<HeatSize>({ cellW: 12, cellH: 12, gap: 3, compact: false })
  useLayoutEffect(() => {
    const heat = ref.current
    const body = heat?.closest<HTMLElement>('.hm-widget-body')
    if (!heat || !body) return
    const measure = (): void => {
      const above = heat.getBoundingClientRect().top - body.getBoundingClientRect().top + body.scrollTop
      const below = parseFloat(getComputedStyle(body).paddingBottom) + LEGEND
      const next = fitHeatmap(heat.clientWidth, body.clientHeight - above - below, weeks)
      setSize((old) => (JSON.stringify(old) === JSON.stringify(next) ? old : next))
    }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(body)
    // Its height changes when habits are added or removed, which moves the heatmap
    if (heat.parentElement) watch.observe(heat.parentElement)
    return () => watch.disconnect()
  }, [weeks])

  const counts = new Map<string, number>()
  habits.forEach((h) => new Set(h.done).forEach((d) => counts.set(d, (counts.get(d) ?? 0) + 1)))
  const names = weekdayNames(mondayFirst)

  return (
    <div ref={ref} className="hm-heat" style={{ '--habit': color } as React.CSSProperties}>
      <div className="hm-heat-grid" style={{ '--cell-w': `${size.cellW}px`, '--cell-h': `${size.cellH}px`, '--gap': `${size.gap}px` } as React.CSSProperties}>
        {!size.compact && (
          <div className="hm-heat-days" aria-hidden="true">
            <i />
            {names.map((n, i) => <i key={n}>{i % 2 === 0 ? n : ''}</i>)}
          </div>
        )}
        {Array.from({ length: weeks }, (_, w) => {
          const days = Array.from({ length: 7 }, (_, d) => addDays(first, w * 7 + d))
          const month = days.find((d) => d.getDate() === 1 && d.getFullYear() === year)
          const label = month?.toLocaleDateString('en-US', { month: size.compact ? 'narrow' : 'short' }) ?? ''
          return (
            <div key={w} className="hm-heat-week">
              <i aria-hidden="true">{label}</i>
              {days.map((day, d) => {
                if (day.getFullYear() !== year) return <span key={d} className="is-outside" />
                if (day > today) return <span key={d} className="is-future" />
                const n = counts.get(dayKey(day)) ?? 0
                const level = n === 0 ? 0 : Math.max(1, Math.ceil((n / Math.max(1, habits.length)) * 4))
                const text = habits.length === 1 ? (n ? 'done' : 'not done') : `${n} of ${habits.length} habits`
                return (
                  <span key={d} data-level={level} data-day={dayKey(day)} title={`${longDate(day)}: ${text}`} onClick={() => onPick(day)} />
                )
              })}
            </div>
          )
        })}
      </div>
      <div className="hm-legend" aria-hidden="true">
        Less {[0, 1, 2, 3, 4].map((l) => <span key={l} data-level={l} />)} More
      </div>
    </div>
  )
}

export function HabitsWidget(): JSX.Element {
  const habits = useDashboardStore((s) => s.data?.habits) ?? []
  const update = useDashboardStore((s) => s.update)
  const mondayFirst = useAppStore((s) => s.config.settings.weekStartsMonday)
  const accent = useAccent()
  const cyber = useCyber()
  const confirm = useAppStore((s) => s.confirm)
  const now = useNow('minute')
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const [weekOf, setWeekOf] = useState<Date | null>(null)
  const [shown, setShown] = useState<string>('all')
  const [editing, setEditing] = useState<Habit | null>(null)

  const start = startOfWeek(weekOf ?? today, mondayFirst)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const isThisWeek = dayKey(start) === dayKey(startOfWeek(today, mondayFirst))
  const names = weekdayNames(mondayFirst)
  const focus = habits.find((h) => h.id === shown)

  const setHabits = (change: (list: Habit[]) => Habit[]): void => update((d) => ({ ...d, habits: change(d.habits) }))
  const toggle = (id: string, day: string): void =>
    setHabits((list) => list.map((h) =>
      h.id !== id ? h : { ...h, done: h.done.includes(day) ? h.done.filter((d) => d !== day) : [...h.done, day].sort() }
    ))
  const add = (): void =>
    setEditing({ id: newId('habit'), name: '', color: ACCENT_PRESETS[habits.length % ACCENT_PRESETS.length].value, createdAt: dayKey(today), done: [] })
  const exists = editing && habits.some((h) => h.id === editing.id)

  return (
    <div className="hm-habits">
      <div className="hm-habit-tools">
        <IconButton label="Previous week" onClick={() => setWeekOf(addDays(start, -7))}><ChevronLeft /></IconButton>
        <button type="button" className="hm-link" onClick={() => setWeekOf(null)} disabled={isThisWeek}>
          {isThisWeek ? 'This week' : `Week of ${start.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`}
        </button>
        <IconButton label="Next week" onClick={() => !isThisWeek && setWeekOf(addDays(start, 7))}><ChevronRight /></IconButton>
        <button type="button" className="hm-link hm-push" onClick={add}><Plus /> add</button>
      </div>

      {habits.length === 0 ? (
        <div className="hm-empty"><p>Add a habit to start your heatmap.</p>
          <button type="button" className="hm-btn hm-btn-main" onClick={add}>Add a habit</button></div>
      ) : (
        <>
          <table>
            <thead>
              <tr><th scope="col">Habit</th>
                {days.map((d, i) => <th key={i} scope="col" className={dayKey(d) === dayKey(today) ? 'is-today' : ''}>{names[i]}<br />{d.getDate()}</th>)}
                <th scope="col">Week</th><th scope="col">Streak</th></tr>
            </thead>
            <tbody>
              {habits.map((h) => {
                const done = new Set(h.done)
                const past = days.filter((d) => d <= today)
                const rate = past.length ? Math.round((past.filter((d) => done.has(dayKey(d))).length / past.length) * 100) : 0
                const streak = streakOf(done, today)
                return (
                  <tr key={h.id} style={{ '--habit': habitColor(h.color, cyber) } as React.CSSProperties}>
                    <th scope="row"><i className="hm-dot" /><span>{h.name}</span>
                      <IconButton label={`Edit ${h.name}`} onClick={() => setEditing(h)}><Pencil /></IconButton></th>
                    {days.map((d) => {
                      const key = dayKey(d)
                      return (
                        <td key={key}>
                          <button type="button" role="checkbox" aria-checked={done.has(key)} aria-label={`${h.name}, ${longDate(d)}`}
                            disabled={d > today} className="hm-tick" onClick={() => toggle(h.id, key)}>
                            {done.has(key) && <Check />}
                          </button>
                        </td>
                      )
                    })}
                    <td>{rate}%</td>
                    <td>{streak ? `${streak} day${streak === 1 ? '' : 's'}` : '–'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="hm-kinds hm-heat-pick">
            <button type="button" aria-pressed={!focus} onClick={() => setShown('all')}>All habits</button>
            {habits.map((h) => <button key={h.id} type="button" aria-pressed={focus?.id === h.id} onClick={() => setShown(h.id)}>{h.name}</button>)}
          </div>
          <Heatmap habits={focus ? [focus] : habits} color={focus ? habitColor(focus.color, cyber) : accent} today={today} mondayFirst={mondayFirst} onPick={setWeekOf} />
        </>
      )}

      {editing && (
        <Modal title={exists ? 'Edit habit' : 'New habit'} onClose={() => setEditing(null)}>
          <form onSubmit={(e) => {
            e.preventDefault()
            const name = editing.name.trim()
            if (!name) return
            setHabits((list) => exists
              ? list.map((h) => (h.id === editing.id ? { ...h, name, color: editing.color } : h))
              : [...list, { ...editing, name }])
            setEditing(null)
          }}>
            <Field label="Name">
              <input className="hm-input" value={editing.name} placeholder="Read 20 minutes" onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
            </Field>
            <div className="hm-swatches" role="group" aria-label="Color">
              {ACCENT_PRESETS.map((c) => (
                <button key={c.value} type="button" aria-label={c.name} title={c.name} aria-pressed={editing.color === c.value}
                  style={{ background: habitColor(c.value, cyber) }} onClick={() => setEditing({ ...editing, color: c.value })} />
              ))}
            </div>
            <div className="hm-actions">
              {exists && (
                <button type="button" className="hm-btn hm-btn-danger hm-push-right" onClick={async () => {
                  const target = editing
                  setEditing(null)
                  if (await confirm({
                    title: `Delete "${target.name}"?`,
                    message: `This removes the habit and its ${target.done.length} completed day${target.done.length === 1 ? '' : 's'}. It cannot be undone.`,
                    confirmLabel: 'Delete habit', variant: 'danger'
                  })) setHabits((list) => list.filter((h) => h.id !== target.id))
                }}>Delete</button>
              )}
              <button type="button" className="hm-btn" onClick={() => setEditing(null)}>Cancel</button>
              <button type="submit" className="hm-btn hm-btn-main" disabled={!editing.name.trim()}>Save</button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
