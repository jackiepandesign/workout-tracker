import { compareWeights, convert, parseAmount, parseSeconds, step } from './units'

describe('convert', () => {
  it('rounds converted weights to the nearest 0.5', () => {
    expect(convert(135, 'lb', 'kg')).toBe(61)
    expect(convert(100, 'kg', 'lb')).toBe(220.5)
  })

  it('returns the input unchanged for the same unit', () => {
    expect(convert(132.3, 'lb', 'lb')).toBe(132.3)
  })
})

describe('compareWeights', () => {
  const lb = (weight: number) => ({ weight, unit: 'lb' as const })
  const kg = (weight: number) => ({ weight, unit: 'kg' as const })

  it('takes a weight and its conversion as equal, either way', () => {
    expect(compareWeights(kg(20.5), lb(45))).toBe(0)
    for (let weight = 0; weight <= 600; weight += 0.5) {
      expect(compareWeights(lb(weight), kg(convert(weight, 'lb', 'kg')))).toBe(0)
      expect(compareWeights(lb(convert(weight, 'kg', 'lb')), kg(weight))).toBe(0)
    }
  })

  it('still sees a step of 2.5 lb or 1 kg after a conversion', () => {
    for (let weight = 2.5; weight <= 600; weight += 2.5) {
      const converted = convert(weight, 'lb', 'kg')
      expect(compareWeights(lb(weight + 2.5), kg(converted))).toBeGreaterThan(0)
      expect(compareWeights(kg(converted + 1), lb(weight))).toBeGreaterThan(0)
      expect(compareWeights(kg(converted), lb(weight + 2.5))).toBeLessThan(0)
    }
  })

  it('is exact within one unit', () => {
    expect(compareWeights(lb(45.1), lb(45))).toBeGreaterThan(0)
    expect(compareWeights(kg(20.5), kg(20.6))).toBeLessThan(0)
    expect(compareWeights(kg(20.5), kg(20.5))).toBe(0)
  })
})

describe('parseAmount', () => {
  it('accepts a decimal point or comma', () => {
    expect(parseAmount('62.5')).toBe(62.5)
    expect(parseAmount('62,5')).toBe(62.5)
    expect(parseAmount(' 8 ')).toBe(8)
    expect(parseAmount('0')).toBe(0)
  })

  it('returns null for blank, invalid or negative text', () => {
    for (const bad of ['', '  ', 'abc', '-5', '1.2.3', 'Infinity', '0x10', '9'.repeat(400)]) {
      expect(parseAmount(bad)).toBeNull()
    }
  })
})

describe('parseSeconds', () => {
  it('accepts seconds, or minutes and seconds with any separator a phone keypad has', () => {
    expect(['90', '1:30', '1.30', '1,30', ' 01:30 '].map(parseSeconds)).toEqual([90, 90, 90, 90, 90])
    expect(parseSeconds('0:47')).toBe(47)
    expect(parseSeconds('60:00')).toBe(3600)
  })

  it('returns null for anything else', () => {
    for (const bad of ['', '  ', 'abc', '-5', '1:75', '1:5', '1.5', '1:', ':30', '1:00:00', '1e3']) {
      expect(parseSeconds(bad)).toBeNull()
    }
  })
})

describe('step', () => {
  it('adds the delta and floors at zero', () => {
    expect(step(135, 5)).toBe(140)
    expect(step(2, -5)).toBe(0)
  })

  it('does not leave floating point noise', () => {
    expect(step(0.1, 0.2)).toBe(0.3)
  })
})
