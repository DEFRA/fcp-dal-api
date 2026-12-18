import { describe, expect, test } from 'vitest'
import { getEntraIssuer, getEntraWellKnownUrl } from '../../../app/auth/entra.js'

describe('Entra access token versions', () => {
  const tenantId = '11111111-2222-4333-8444-555555555555'

  describe('getEntraIssuer', () => {
    test.each([
      ['1.0', 'https://sts.windows.net/11111111-2222-4333-8444-555555555555/'],
      ['2.0', 'https://login.microsoftonline.com/11111111-2222-4333-8444-555555555555/v2.0']
    ])('returns the tenant-specific issuer for version %s', (version, issuer) => {
      expect(getEntraIssuer(tenantId, version)).toBe(issuer)
    })

    test.each([undefined, null, '', '3.0', 1, 2])('rejects an unsupported version: %s', (version) => {
      expect(() => getEntraIssuer(tenantId, version)).toThrow(RangeError)
    })
  })

  describe('getEntraWellKnownUrl', () => {
    test.each([
      [
        '1.0',
        'https://login.microsoftonline.com/11111111-2222-4333-8444-555555555555/.well-known/openid-configuration'
      ],
      [
        '2.0',
        'https://login.microsoftonline.com/11111111-2222-4333-8444-555555555555/v2.0/.well-known/openid-configuration'
      ]
    ])('returns the tenant-specific discovery URL for version %s', (version, url) => {
      expect(getEntraWellKnownUrl(tenantId, version)).toBe(url)
    })

    test.each([undefined, null, '', '3.0', 1, 2])('rejects an unsupported version: %s', (version) => {
      expect(() => getEntraWellKnownUrl(tenantId, version)).toThrow(RangeError)
    })
  })
})
