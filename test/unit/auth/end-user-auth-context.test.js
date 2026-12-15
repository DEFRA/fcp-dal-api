import { describe, expect, test } from 'vitest'
import { endUserAuthContext } from '../../../app/auth/end-user-auth-context.js'
import { Unauthorized } from '../../../app/errors/graphql.js'

describe('endUserAuthContext', () => {
  const email = 'user@example.com'
  const serviceAccount = 'service@example.com'
  const token = 'token123'

  test.each([
    {
      name: 'email',
      headers: { email },
      expected: {
        internalAuthHeader: email,
        externalAuthHeader: undefined,
        serviceAccount: undefined
      }
    },
    {
      name: 'service-account',
      headers: { 'service-account': serviceAccount },
      expected: {
        internalAuthHeader: undefined,
        externalAuthHeader: undefined,
        serviceAccount
      }
    },
    {
      name: 'x-forwarded-authorization',
      headers: { 'x-forwarded-authorization': token },
      expected: {
        internalAuthHeader: undefined,
        externalAuthHeader: token,
        serviceAccount: undefined
      }
    },
    {
      name: 'no end-user headers',
      headers: {},
      expected: {
        internalAuthHeader: undefined,
        externalAuthHeader: undefined,
        serviceAccount: undefined
      }
    }
  ])('returns the end-user auth context for $name', ({ headers, expected }) => {
    expect(endUserAuthContext({ headers })).toEqual(expected)
  })

  test.each([
    {
      name: 'email + service-account',
      headers: { email, 'service-account': serviceAccount }
    },
    {
      name: 'email + x-forwarded-authorization',
      headers: { email, 'x-forwarded-authorization': token }
    },
    {
      name: 'service-account + x-forwarded-authorization',
      headers: { 'service-account': serviceAccount, 'x-forwarded-authorization': token }
    },
    {
      name: 'all three',
      headers: { email, 'service-account': serviceAccount, 'x-forwarded-authorization': token }
    }
  ])('throws Unauthorized when $name headers are supplied', ({ headers }) => {
    expect(() => endUserAuthContext({ headers })).toThrow(Unauthorized)
    expect(() => endUserAuthContext({ headers })).toThrow(
      'Only one of email, service-account, x-forwarded-authorization headers may be supplied'
    )
  })

  test('ignores empty header values when checking for multiple end-user headers', () => {
    expect(
      endUserAuthContext({
        headers: { email, 'service-account': '', 'x-forwarded-authorization': '' }
      })
    ).toEqual(expect.objectContaining({ internalAuthHeader: email }))
  })

  test('throws Unauthorized when the email header contains "robot-account." (case-insensitive)', () => {
    const request = { headers: { email: 'Robot-Account.something@example.com' } }

    expect(() => endUserAuthContext(request)).toThrow(Unauthorized)
    expect(() => endUserAuthContext(request)).toThrow('Service accounts must not use email header')
  })
})
