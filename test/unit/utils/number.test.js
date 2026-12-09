import { describe, expect, it } from 'vitest'
import { convertSquareMetersToHectares } from '../../../app/utils/numbers.js'

describe('#convertSquareMetersToHectares', () => {
  it('should convert square meters to hectares', () => {
    expect(convertSquareMetersToHectares(10_000)).toBe(1)
    expect(convertSquareMetersToHectares(5_000)).toBe(0.5)
    expect(convertSquareMetersToHectares(10_000.1)).toBe(1) // should round down sensibly
    expect(convertSquareMetersToHectares(10_000.9)).toBe(1.0001) //should round up sensibly
    expect(convertSquareMetersToHectares('10000')).toBe(1) // string input
  })

  it('should return 0 if the original value was 0', () => {
    expect(convertSquareMetersToHectares(0)).toBe(0)
  })

  it('should handle invalid inputs gracefully', () => {
    expect(convertSquareMetersToHectares(null)).toBe(null) // null input
    expect(convertSquareMetersToHectares(undefined)).toBe(null) // undefined input
    expect(convertSquareMetersToHectares('invalid')).toBe(null) // non-numeric string
  })
})
