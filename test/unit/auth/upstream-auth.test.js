import { describe, expect, test } from 'vitest'
import { upstreamAuth } from '../../../app/auth/upstream-auth.js'

describe('upstreamAuth', () => {
  const email = 'user@example.com'
  const serviceAccount = 'client-service-account@example.com'
  const token = 'the-defra-id-token'
  // KITS_DAL_SERVICE_ACCOUNT_EMAIL in .env.test
  const dalServiceAccount = 'service-account@example.com'

  test.each([
    {
      name: 'an internal user',
      authContext: { internalAuthHeader: email },
      expected: { gatewayRoute: 'internal', authType: 'internal', email }
    },
    {
      name: 'a client service account',
      authContext: { serviceAccount },
      expected: {
        gatewayRoute: 'internal',
        authType: 'client-service-account',
        email: serviceAccount
      }
    },
    {
      name: 'an external user',
      authContext: { externalAuthHeader: token },
      expected: { gatewayRoute: 'external', authType: 'external', authorization: token }
    },
    {
      name: 'no end user',
      authContext: {},
      expected: { authType: 'no-auth' }
    }
  ])('calls upstream as $name', ({ authContext, expected }) => {
    expect(upstreamAuth(authContext)).toEqual(expected)
  })

  test.each([
    { name: 'an external user', authContext: { externalAuthHeader: token } },
    { name: 'an internal user', authContext: { internalAuthHeader: email } },
    { name: 'a client service account', authContext: { serviceAccount } },
    { name: 'no end user', authContext: {} }
  ])(
    'calls upstream as the DAL service account for $name when useDalServiceAccount is set',
    ({ authContext }) => {
      expect(upstreamAuth(authContext, { useDalServiceAccount: true })).toEqual({
        gatewayRoute: 'internal',
        authType: 'dal-service-account',
        email: dalServiceAccount
      })
    }
  )
})
