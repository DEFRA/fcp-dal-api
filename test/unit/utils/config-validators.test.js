import { describe, expect, test } from 'vitest'
import {
  normaliseUuid,
  parseHealthProbes,
  validateAudiences,
  validateHealthProbes,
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

describe('validateHealthProbes', () => {
  const probe = (overrides = {}) => ({
    name: 'rp-update-person',
    gateway: 'internal',
    method: 'PUT',
    path: 'person/0',
    body: {},
    acceptStatuses: [400, 422],
    ...overrides
  })

  test.each([
    [[]],
    [['mongo', 'jwks', 'defra-id', 'rp-internal', 'rp-external', 'hitachi']],
    [['mongo', probe()]],
    [[probe({ gateway: 'external', method: 'GET', body: undefined, acceptStatuses: [403] })]],
    [[probe({ method: 'OPTIONS', body: undefined, acceptStatuses: [200, 204] })]],
    [[probe({ gateway: 'hitachi', path: 'api/services/x?y=1', expectBodyContains: 'Result' })]]
  ])('accepts valid probes: %j', (value) => {
    expect(() => validateHealthProbes(value)).not.toThrow()
  })

  test.each([
    ['not an array', 'mongo', 'Must be a JSON array of health probes'],
    ['an unknown built-in', ['redis'], 'is not a built-in probe'],
    ['a non-object entry', [42], 'must be a built-in probe name or a probe object'],
    ['an array entry', [[]], 'must be a built-in probe name or a probe object'],
    ['a missing name', [probe({ name: undefined })], 'must have a name'],
    ['a built-in name', [probe({ name: 'mongo' })], "must have a name that isn't a built-in"],
    ['duplicate names', [probe(), probe()], 'is used more than once'],
    ['duplicate built-ins', ['mongo', 'mongo'], 'is used more than once'],
    ['an unknown gateway', [probe({ gateway: 'kits' })], 'gateway must be one of'],
    ['DELETE', [probe({ method: 'DELETE' })], 'method must be one of'],
    ['a missing path', [probe({ path: undefined })], 'path must be'],
    ['an empty path', [probe({ path: '' })], 'path must be'],
    ['no statuses', [probe({ acceptStatuses: [] })], 'acceptStatuses must be'],
    ['a non-integer status', [probe({ acceptStatuses: ['400'] })], 'acceptStatuses must be'],
    ['a non-string body text', [probe({ expectBodyContains: 1 })], 'expectBodyContains must be']
  ])('rejects %s', (_description, value, message) => {
    expect(() => validateHealthProbes(value)).toThrow(message)
  })
})

describe('parseHealthProbes', () => {
  test('parses a JSON array', () => {
    expect(parseHealthProbes('["mongo",{"name":"x"}]')).toEqual(['mongo', { name: 'x' }])
  })

  test('returns invalid JSON unchanged so validation rejects it', () => {
    expect(parseHealthProbes('mongo,jwks')).toBe('mongo,jwks')
    expect(() => validateHealthProbes(parseHealthProbes('mongo,jwks'))).toThrow(
      'Must be a JSON array of health probes'
    )
  })
})
