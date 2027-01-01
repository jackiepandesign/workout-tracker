import type { Advice } from '../domain/coach'
import { clockLabel } from '../domain/labels'
import { ignoreDoubleTap } from './doubleTap'

/** What to aim for, such as "125", "15 reps" or "1:05", and why. Without a reason it is what was done last time. */
function wording(advice: Advice, longest: number): { aim: string; reason?: string } {
  switch (advice.kind) {
    case 'heavier':
      return { aim: String(advice.weight), reason: `You hit ${advice.reps}+ on every set` }
    case 'reps':
      return {
        aim: `${advice.reps} reps`,
        reason: advice.weight > 0 ? 'More reps first, then more weight' : 'You hit your target on every set',
      }
    case 'hold':
      return { aim: String(advice.reps) }
    case 'time':
      return advice.seconds > longest
        ? { aim: clockLabel(advice.seconds), reason: `You held ${clockLabel(longest)} on every set` }
        : { aim: clockLabel(advice.seconds) }
  }
}

/** The suggestion for an exercise. It changes nothing by itself. */
export default function AdviceLine({
  advice,
  longest,
  using,
  onUse,
}: {
  advice: Advice
  /** The longest time of the last session, in seconds. */
  longest: number
  /** The sets already follow it. */
  using: boolean
  /** Missing when there is no set to change. */
  onUse?: () => void
}) {
  const { aim, reason } = wording(advice, longest)
  if (!reason) return <p className="advice advice-aim">Aim for {aim} on every set</p>
  return (
    <div className="advice">
      <div className="advice-text">
        <p className="advice-aim">
          {using ? 'Using' : 'Try'} {aim}
        </p>
        <p className="muted">{reason}</p>
      </div>
      {!using && onUse && (
        <button
          type="button"
          className="btn advice-use"
          onClick={(event) => {
            ignoreDoubleTap(event)
            onUse()
          }}
        >
          Use {aim}
        </button>
      )}
    </div>
  )
}
