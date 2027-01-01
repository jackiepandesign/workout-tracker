import { useEffect, useState } from 'react'

const LASTS_MS = 700

/** A number that runs up to its value once. At once with reduced motion, and always whole for screen readers. */
export default function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() =>
    window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches ? 0 : value,
  )

  useEffect(() => {
    if (!window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches) return setShown(value)
    const start = performance.now()
    let frame = requestAnimationFrame(function run(now) {
      const part = Math.min(1, Math.max(0, (now - start) / LASTS_MS))
      setShown(Math.round(value * (1 - (1 - part) ** 3)))
      if (part < 1) frame = requestAnimationFrame(run)
    })
    return () => cancelAnimationFrame(frame)
  }, [value])

  return (
    <>
      <span aria-hidden="true">{shown.toLocaleString()}</span>
      <span className="visually-hidden">{value.toLocaleString()}</span>
    </>
  )
}
