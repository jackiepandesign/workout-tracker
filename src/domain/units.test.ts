import { convert, parseAmount, parseSeconds, step } from './units'

describe('convert', () => {
  it('rounds converted weights to the nearest 0.5', () => {
    expect(convert(135, 'lb', 'kg')).toBe(61)
    expect(convert(100, 'kg', 'lb')).toBe(220.5)
  })

  it('returns the input unchanged for the same unit', () => {
    expect(convert(132.3, 'lb', 'lb')).toBe(132.3)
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
