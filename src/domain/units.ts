import type { Unit } from '../types'

export const LB_PER_KG = 2.2046226218
export const WEIGHT_STEP: Record<Unit, number> = { lb: 5, kg: 2.5 }
export const SECONDS_STEP = 5

/** In pounds and unrounded, so that weights in different units compare by what they really are. */
export const realWeight = ({ weight, unit }: { weight: number; unit: Unit }) =>
  unit === 'kg' ? weight * LB_PER_KG : weight

export function convert(weight: number, from: Unit, to: Unit): number {
  if (from === to) return weight
  const converted = from === 'kg' ? weight * LB_PER_KG : weight / LB_PER_KG
  return Math.round(converted * 2) / 2
}

// Typed input: digits with an optional decimal point or comma.
export function parseAmount(text: string): number | null {
  const normalized = text.trim().replace(',', '.')
  if (!/^(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return null
  const value = Number(normalized)
  return Number.isFinite(value) ? value : null
}

/** Typed duration: seconds, or minutes and seconds as "1:30". Phone keypads with digits lack a colon, so "1.30" too. */
export function parseSeconds(text: string): number | null {
  const [, minutes = '0', seconds] = /^(?:(\d+)[:.,](?=[0-5]\d$))?(\d+)$/.exec(text.trim()) ?? []
  return seconds === undefined ? null : Number(minutes) * 60 + Number(seconds)
}

export function step(value: number, delta: number): number {
  // Rounded to two decimals so repeated steps never show 0.30000000000000004.
  return Math.max(0, Math.round((value + delta) * 100) / 100)
}
