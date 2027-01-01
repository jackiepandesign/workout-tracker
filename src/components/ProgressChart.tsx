import { clockLabel, measureLabel, plural } from '../domain/labels'
import type { Measure } from '../domain/stats'
import type { Unit } from '../types'

// More dots than this would run into one another on a narrow phone; then only the latest is marked.
const MAX_DOTS = 16

const TITLES: Record<Measure, string> = {
  weight: 'Top weight per workout',
  reps: 'Most reps per workout',
  time: 'Longest time per workout',
}

const round = (value: number) => Math.round(value * 100) / 100

/** Round values that enclose min and max, a few equal steps apart, never below zero. */
function axisTicks(min: number, max: number, smallest: number): number[] {
  // All values equal: one step either side puts the line in the middle.
  if (min === max) return [...new Set([Math.max(0, min - smallest), min, min + smallest])]

  const raw = Math.max((max - min) / 3, smallest)
  const scale = 10 ** Math.floor(Math.log10(raw))
  // Reps are whole numbers, so no step of 2.5.
  const nice = [1, 2, 2.5, 5, 10].filter((n) => smallest > 1 || Number.isInteger(n * scale))
  const step = nice.find((n) => n * scale >= raw)! * scale
  return stepsAround(min, max, step)
}

// Seconds that read well as m:ss. The last is a third of the longest time, 60:00.
const TIME_STEPS = [5, 10, 15, 20, 30, 60, 120, 300, 600, 900, 1200]

/** Like axisTicks, for seconds. */
function timeTicks(min: number, max: number): number[] {
  // All values equal: the range is widened a little, so that the line is not on the edge.
  if (min === max) return stepsAround(min - 1, max + 1, 15)
  return stepsAround(min, max, TIME_STEPS.find((n) => n >= (max - min) / 3) ?? 1200)
}

/** The multiples of step from the last at or below min to the first at or above max. */
function stepsAround(min: number, max: number, step: number): number[] {
  const first = Math.floor(min / step)
  const count = Math.ceil(max / step) - first + 1
  return Array.from({ length: count }, (_, i) => round((first + i) * step))
}

/** One value per workout, oldest first, spaced by date. Sized by CSS, so its text never scales down. */
export default function ProgressChart({
  points,
  measure,
  unit,
}: {
  points: { date: number; value: number }[]
  measure: Measure
  unit: Unit
}) {
  if (points.length === 0) return null

  const values = points.map((p) => p.value)
  const min = Math.min(...values)
  const max = Math.max(...values)
  const ticks =
    measure === 'time' ? timeTicks(min, max) : axisTicks(min, max, measure === 'reps' ? 1 : unit === 'kg' ? 2.5 : 5)
  const bottom = ticks[0]
  const height = ticks[ticks.length - 1] - bottom

  const start = points[0].date
  const end = points[points.length - 1].date
  // Percentages of the plot, from its top left.
  const y = (value: number) => round(100 - ((value - bottom) / height) * 100)
  const spots = points.map((p) => ({
    x: end === start ? 50 : round(((p.date - start) / (end - start)) * 100),
    y: y(p.value),
  }))
  const latest = spots[spots.length - 1]

  const sameYear = new Date(start).getFullYear() === new Date(end).getFullYear()
  const day = (date: number) =>
    new Date(date).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: sameYear ? undefined : 'numeric',
    })
  // Over more than one year, two full dates do not fit on a narrow phone.
  const axisDate = (date: number) =>
    sameYear ? day(date) : new Date(date).toLocaleDateString(undefined, { month: 'short', year: 'numeric' })
  const dates = [...new Set([axisDate(start), axisDate(end)])]

  const text = (value: number) => measureLabel(value, measure, unit)
  const title = TITLES[measure]
  const description =
    points.length === 1
      ? `${title}: 1 workout on ${day(start)}, ${text(values[0])}.`
      : `${title}: ${plural(points.length, 'workout', 'workouts')} from ${day(start)} to ${day(end)}. ` +
        `First ${text(values[0])}, latest ${text(values[values.length - 1])}, ` +
        `lowest ${text(min)}, highest ${text(max)}.`

  return (
    <div className="chart" role="img" aria-label={description}>
      <div className="chart-plot">
        {ticks.map((tick) => (
          <span key={tick} className="chart-tick" style={{ top: `${y(tick)}%` }}>
            {measure === 'time' ? clockLabel(tick) : tick}
          </span>
        ))}
        {/* Stretched to the plot; the strokes keep their width. */}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none">
          {ticks.map((tick) => (
            <line key={tick} x1="0" x2="100" y1={y(tick)} y2={y(tick)} />
          ))}
          {spots.length > 1 && (
            <polygon points={[`${spots[0].x},100`, ...spots.map((s) => `${s.x},${s.y}`), `${latest.x},100`].join(' ')} />
          )}
          {spots.length > 1 && <polyline points={spots.map((s) => `${s.x},${s.y}`).join(' ')} />}
        </svg>
        {/* Not stretched, so that the dots stay round. */}
        <svg>
          {(spots.length <= MAX_DOTS ? spots : [latest]).map((s, i) => (
            <circle key={i} cx={`${s.x}%`} cy={`${s.y}%`} r="5" />
          ))}
        </svg>
        <span className="chart-latest" style={{ left: `${latest.x}%`, top: `${latest.y}%` }}>
          {text(values[values.length - 1])}
        </span>
      </div>
      <div className="chart-dates">
        {dates.map((date) => (
          <span key={date}>{date}</span>
        ))}
      </div>
    </div>
  )
}
