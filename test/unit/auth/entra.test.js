import { describe, expect, it } from 'vitest'
import { getEntraIssuer, getEntraWellKnownUrl } from '../../../app/auth/entra.js'

describe('Entra v1.0', () => {
  const tenantId = '11111111-2222-4333-8444-555555555555'

  describe('getEntraIssuer', () => {
    it('returns the tenant-specific v1 issuer', () => {
      expect(getEntraIssuer(tenantId)).toBe(
        'https://sts.windows.net/11111111-2222-4333-8444-555555555555/'
      )
    })
  })

  describe('getEntraWellKnownUrl', () => {
    it('returns the tenant-specific v1 discovery URL', () => {
      expect(getEntraWellKnownUrl(tenantId)).toBe(
        'https://login.microsoftonline.com/11111111-2222-4333-8444-555555555555/.well-known/openid-configuration'
      )
    })
  })
})
