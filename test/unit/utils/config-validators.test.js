import { describe, expect, test } from 'vitest'
import {
  normaliseUuid,
  validateAudiences,
  validateHttpUrl,
  validateUuid
} from '../../../app/utils/config-validators.js'

describe('validateUuid', () => {
  test.each([
    '11111111-2222-4333-8444-555555555555',
    'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee',
    'AAAAAAAA-BBBB-4CCC-8DDD-EEEEEEEEEEEE',
    'AaAaAaAa-BbBb-4cCc-8dDd-EeEeEeEeEeEe'
  ])('validates and normalises a UUID: %s', (value) => {
    expect(() => validateUuid(value)).not.toThrow()
    expect(normaliseUuid(value)).toBe(value.toLowerCase())
  })

  test.each([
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
  test.each([
    'https://example.com',
    'https://example.com/jwks',
    'http://mock-jwks-endpoint',
    'http://localhost:3000/jwks',
    'https://example.com/discovery/keys?appid=test'
  ])('accepts a valid HTTP or HTTPS URL: %s', (value) => {
    expect(() => validateHttpUrl(value)).not.toThrow()
  })

  test.each([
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

describe('validateAudiences', () => {
  test.each([
    [['api://dal']],
    [['api://dal', 'api://other']],
    [['11111111-2222-4333-8444-555555555555']],
    [['API://DAL']]
  ])('accepts valid audiences: %j', (value) => {
    expect(() => validateAudiences(value)).not.toThrow()
  })

  test.each([
    [null],
    [undefined],
    [123],
    [{}],
    ['api://dal'],
    [[]],
    [['']],
    [[' ']],
    [[',']],
    [['api://dal,']],
    [[',api://dal']],
    [['api://dal', '', 'api://other']],
    [['api://invalid audience']],
    [[' api://dal']],
    [['api://dal ']],
    [['api://dal', null]],
    [['api://dal', 123]],
    [['api://dal', {}]]
  ])('rejects invalid audience configuration: %j', (value) => {
    expect(() => validateAudiences(value)).toThrow('Must be a comma-separated list of audiences')
  })
})
