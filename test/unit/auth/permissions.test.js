import { buildSchema } from 'graphql'
import { describe, expect, test } from 'vitest'
import {
  getRootTypeNames,
  isConsumerPermitted,
  isServiceAccountPermitted,
  isUserTypePermitted
} from '../../../app/auth/permissions.js'

describe('isConsumerPermitted', () => {
  test.each([
    ['a listed consumer', 'SFD', ['SFD', 'CV'], true],
    ['an unlisted consumer', 'GRANTS', ['SFD', 'CV'], false],
    ['any authorised consumer for ALL_CONSUMERS', 'GRANTS', ['ALL_CONSUMERS'], true],
    ['ADMIN, even when not listed', 'ADMIN', ['SFD'], true],
    ['no consumer', undefined, ['SFD'], false],
    ['no consumer, even for ALL_CONSUMERS', undefined, ['ALL_CONSUMERS'], false]
  ])('%s', (_, authName, allowedConsumers, expected) => {
    expect(isConsumerPermitted(authName, allowedConsumers)).toBe(expected)
  })
})

describe('isUserTypePermitted', () => {
  test.each([
    ['any caller when unrestricted', undefined, undefined, true],
    ['any caller for an empty list', undefined, [], true],
    ['any caller for ALL', undefined, ['ALL'], true],
    ['a listed user type', 'INTERNAL', ['INTERNAL'], true],
    ['an unlisted user type', 'EXTERNAL', ['INTERNAL'], false],
    ['no end user when restricted', undefined, ['INTERNAL'], false]
  ])('%s', (_, userType, allowedUserTypes, expected) => {
    expect(isUserTypePermitted(userType, allowedUserTypes)).toBe(expected)
  })
})

describe('isServiceAccountPermitted', () => {
  test.each([
    ['a query field', 'SFD', false, true],
    ['a mutation field', 'SFD', true, false],
    ['a mutation field for ADMIN', 'ADMIN', true, true],
    ['a mutation field with no consumer', undefined, true, false]
  ])('%s', (_, authName, isMutationField, expected) => {
    expect(isServiceAccountPermitted(authName, isMutationField)).toBe(expected)
  })
})

describe('getRootTypeNames', () => {
  test('returns the defined root types, including renamed ones', () => {
    const schema = buildSchema(`
      schema {
        query: RootQuery
        mutation: RootMutation
      }
      type RootQuery {
        a: String
      }
      type RootMutation {
        b: String
      }
    `)

    expect(getRootTypeNames(schema)).toEqual(new Set(['RootQuery', 'RootMutation']))
  })

  test('leaves out root types the schema does not define', () => {
    expect(getRootTypeNames(buildSchema('type Query { a: String }'))).toEqual(new Set(['Query']))
  })
})
