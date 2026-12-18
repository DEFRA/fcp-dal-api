import { describe, expect, test } from 'vitest'
import { Kind } from 'graphql'
import {
  SwiftCode,
  UkAccountNumber,
  UkSortCode
} from '../../../../app/graphql/resolvers/scalars.js'

const stringLiteral = (value) => ({ kind: Kind.STRING, value })
const intLiteral = (value) => ({ kind: Kind.INT, value: `${value}` })

describe('UkAccountNumber scalar', () => {
  test.each(['12345678', '00000000'])('accepts %s', (value) => {
    expect(UkAccountNumber.parseValue(value)).toBe(value)
    expect(UkAccountNumber.parseLiteral(stringLiteral(value))).toBe(value)
  })

  const invalid = ['1234567', '123456789', 'abcdefgh', '1234 5678', '', null, 12345678] // sfd-id-check: allow

  test.each(invalid)('rejects %s', (value) => {
    expect(() => UkAccountNumber.parseValue(value)).toThrow(
      'UkAccountNumber must be exactly 8 digits'
    )
  })

  test('rejects non-string literals', () => {
    expect(() => UkAccountNumber.parseLiteral(intLiteral(12345678))).toThrow()
  })

  test('serializes the value through unchanged', () => {
    expect(UkAccountNumber.serialize('12345678')).toBe('12345678')
  })
})

describe('UkSortCode scalar', () => {
  test('accepts a 6-digit string', () => {
    expect(UkSortCode.parseValue('123456')).toBe('123456')
    expect(UkSortCode.parseLiteral(stringLiteral('123456'))).toBe('123456')
  })

  test.each(['12345', '1234567', '12-34-56', 'abcdef'])('rejects %s', (value) => {
    expect(() => UkSortCode.parseValue(value)).toThrow('UkSortCode must be exactly 6 digits')
    expect(() => UkSortCode.parseLiteral(stringLiteral(value))).toThrow(
      'UkSortCode must be exactly 6 digits'
    )
  })

  test('rejects non-string literals', () => {
    expect(() => UkSortCode.parseLiteral(intLiteral(123456))).toThrow(
      'UkSortCode must be exactly 6 digits'
    )
  })

  test('serializes the value through unchanged', () => {
    expect(UkSortCode.serialize('123456')).toBe('123456')
  })
})

describe('SwiftCode scalar', () => {
  test.each(['BARCGB22', 'BARCGB22XXX'])('accepts %s', (value) => {
    expect(SwiftCode.parseValue(value)).toBe(value)
    expect(SwiftCode.parseLiteral(stringLiteral(value))).toBe(value)
  })

  test.each(['BARCGB2', 'BARCGB22XX', 'barcgb22', 'BARCGB22X', ''])('rejects %s', (value) => {
    expect(() => SwiftCode.parseValue(value)).toThrow(
      'SwiftCode must be 8 or 11 uppercase alphanumeric characters'
    )
    expect(() => SwiftCode.parseLiteral(stringLiteral(value))).toThrow(
      'SwiftCode must be 8 or 11 uppercase alphanumeric characters'
    )
  })

  test('rejects non-string literals', () => {
    expect(() => SwiftCode.parseLiteral(intLiteral(12345678))).toThrow(
      'SwiftCode must be 8 or 11 uppercase alphanumeric characters'
    )
  })

  test('serializes the value through unchanged', () => {
    expect(SwiftCode.serialize('BARCGB22XXX')).toBe('BARCGB22XXX')
  })
})
