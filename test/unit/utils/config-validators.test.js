import { describe, expect, it } from 'vitest'
import {
  normaliseUuid,
  parseAudiences,
  validateHttpUrl,
  validateUuid
} from '../../../app/utils/config-validators.js'

describe('validateUuid', () => {
  it.each([
    '11111111-2222-4333-8444-555555555555',
    'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
    'AaAaAaAa-BbBb-4cCc-8dDd-EeEeEeEeEeEe'
  ])('validates and normalises a UUID: %s', (value) => {
    expect(validateUuid(value)).toBe(value.toLowerCase())
    expect(normaliseUuid(value)).toBe(value.toLowerCase())
  })

  it.each([
    null,
    undefined,
    123,
    {},
    '',
    'common',
    'organizations',
    'not-a-uuid',
    'gggggggg-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    '11111111222243338444555555555555',
    '11111111-2222-4333-8444-555555555555 '
  ])('rejects an invalid UUID: %s', (value) => {
    expect(() => validateUuid(value)).toThrow('Must be a valid UUID')
    expect(normaliseUuid(value)).toBeNull()
  })
})

describe('validateHttpUrl', () => {
  it.each([
    'https://example.com',
    'https://example.com/jwks',
    'http://mock-jwks-endpoint',
    'http://localhost:3000/jwks',
    'https://example.com/discovery/keys?appid=test'
  ])('accepts a valid HTTP or HTTPS URL: %s', (value) => {
    expect(validateHttpUrl(value)).toEqual(new URL(value))
  })

  it.each([
    null,
    undefined,
    123,
    {},
    '',
    'not-a-url',
    '/discovery/keys',
    'file:///tmp/jwks.json',
    'ftp://example.com/jwks',
    'javascript:void(0)'
  ])('rejects an invalid HTTP or HTTPS URL: %s', (value) => {
    expect(() => validateHttpUrl(value)).toThrow('Must be a valid HTTP or HTTPS URL')
  })
})

describe('parseAudiences', () => {
  it.each([
    ['api://dal', ['api://dal']],
    ['api://dal,api://other', ['api://dal', 'api://other']],
    [' api://dal, api://other ', ['api://dal', 'api://other']],
    ['11111111-2222-4333-8444-555555555555', ['11111111-2222-4333-8444-555555555555']]
  ])('parses valid audience configuration: %s', (value, expected) => {
    expect(parseAudiences(value)).toEqual(expected)
  })

  it.each([
    [null],
    [undefined],
    [123],
    [{}],
    [[]],
    [''],
    [' '],
    [','],
    ['api://dal,'],
    [',api://dal'],
    ['api://dal,,api://other'],
    ['api://dal, ,api://other'],
    ['api://invalid audience']
  ])('rejects invalid audience configuration: %j', (value) => {
    expect(() => parseAudiences(value)).toThrow('Must be a comma-separated list of audiences')
  })
})
