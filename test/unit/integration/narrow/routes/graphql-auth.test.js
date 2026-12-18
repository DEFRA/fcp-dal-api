import hapi from '@hapi/hapi'
import hapiApollo from '@as-integrations/hapi'
import { errors } from 'jose'
import jwt from 'jsonwebtoken'
import { getIntrospectionQuery } from 'graphql'
import nock from 'nock'
import { generateKeyPairSync } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../../../app/config.js'
import { DefraIdJWKS } from '../../../../../app/data-sources/DefraIdJWKS.js'
import { mockDefraIdJwks, signDefraIdToken } from '../../../../graphql/helpers.js'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const { privateKey: wrongPrivateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

// only the key lookup is mocked - the JWT itself is verified for real
const getPublicKeyMock = vi.fn()
vi.doMock('../../../../../app/data-sources/JWKS.js', () => ({
  JWKS: class {
    getPublicKey (kid, version) {
      return getPublicKeyMock(kid, version)
    }
  }
}))

// audit events are captured rather than published
const snsPublishMock = vi.fn()
vi.doMock('../../../../../app/audit/sns-publisher.js', () => ({ snsPublish: snsPublishMock }))

const { context } = await import('../../../../../app/graphql/context.js')
const { apolloServer } = await import('../../../../../app/graphql/server.js')

const tokenPayload = {
  aud: 'api://dal',
  iss: `https://sts.windows.net/${config.get('oidc.tenantId')}/`,
  tid: config.get('oidc.tenantId'),
  ver: '1.0'
}
const signToken = (claims, options = {}) =>
  jwt.sign({ ...tokenPayload, ...claims }, privateKey, {
    algorithm: 'RS256',
    expiresIn: '1h',
    keyid: 'test-key-id',
    ...options
  })
const signV2Token = ({ appid, ...claims }, options = {}) =>
  signToken(
    {
      aud: '70000000-0000-4000-8000-000000000001',
      iss: `https://login.microsoftonline.com/${config.get('oidc.tenantId')}/v2.0`,
      ver: '2.0',
      azp: appid,
      ...claims
    },
    options
  )

const legacyConsumerClaims = {
  appid: '40000000-0000-4000-8000-000000000001',
  oid: '50000000-0000-4000-8000-000000000001',
  groups: [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
}
const authorisedToken = signToken(legacyConsumerClaims)

const applicationConsumerClaims = {
  appid: config.get('auth.entities.GRANTS_UI.entityId'),
  oid: config.get('auth.entities.GRANTS_UI.servicePrincipalId')
}
const authorisedApplicationToken = signToken(applicationConsumerClaims)
const authorisedV2Token = signV2Token(legacyConsumerClaims)
const authorisedV2ApplicationToken = signV2Token(applicationConsumerClaims)

const noDalAccessClaims = {
  appid: '40000000-0000-4000-8000-000000000099',
  oid: '50000000-0000-4000-8000-000000000099'
}
const noDalAccessToken = signToken({
  ...noDalAccessClaims,
  groups: ['60000000-0000-4000-8000-000000000099']
})
const noGroupsToken = signToken(noDalAccessClaims)

const expiredToken = signToken({ ...legacyConsumerClaims }, { expiresIn: '-1m' })
const noExpiryToken = jwt.sign({ ...tokenPayload, ...legacyConsumerClaims }, privateKey, {
  algorithm: 'RS256',
  keyid: 'test-key-id'
})
const invalidIssuerToken = signToken({
  ...legacyConsumerClaims,
  iss: 'https://sts.windows.net/untrusted-tenant/'
})

const invalidTenantToken = signToken({
  ...legacyConsumerClaims,
  tid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
})
const invalidSignatureToken = jwt.sign(
  { ...tokenPayload, ...legacyConsumerClaims },
  wrongPrivateKey,
  {
    algorithm: 'RS256',
    expiresIn: '1h',
    keyid: 'test-key-id'
  }
)
const invalidSignatureExpiredToken = jwt.sign(
  { ...tokenPayload, ...legacyConsumerClaims },
  wrongPrivateKey,
  {
    algorithm: 'RS256',
    expiresIn: '-1m',
    keyid: 'test-key-id'
  }
)

// a real root field, so it is never allowed anonymously (unlike `{ __typename }`)
const validPayload = { query: '{ business(sbi: "823456789") { sbi } }' }
const invalidPayload = { query: '{ __typename' }
const typenamePayload = { query: '{ __typename }' }
const introspectionPayload = { query: getIntrospectionQuery() }
const mixedPayload = {
  query: '{ __schema { queryType { name } } business(sbi: "823456789") { sbi } }'
}

const unauthorizedError = (message) => ({
  message,
  extensions: { code: 'UNAUTHORIZED' }
})

const forbiddenError = {
  message: 'Authorization failed, requester is not an authorised DAL consumer',
  extensions: { code: 'FORBIDDEN' }
}

// the single audit event published for the request, with its status and error codes
const publishedAudit = () => {
  expect(snsPublishMock).toHaveBeenCalledOnce()
  const [event] = snsPublishMock.mock.calls[0]
  return {
    status: event.audit.status,
    errorCodes: event.audit.details.errorDetails.map(({ code }) => code),
    ip: event.ip
  }
}

describe('GraphQL endpoint authorisation', () => {
  let server

  beforeAll(async () => {
    await apolloServer.start()
    server = hapi.server()
    await server.register({
      plugin: hapiApollo.default ?? hapiApollo,
      options: { context, apolloServer, path: '/graphql' }
    })
    await server.initialize()
  })

  beforeEach(() => {
    snsPublishMock.mockClear()
    getPublicKeyMock.mockReset().mockResolvedValue(publicKey)
  })

  afterAll(async () => {
    await server.stop()
    await apolloServer.stop()
  })

  const post = (payload, authorization, headers = {}) =>
    server.inject({
      method: 'POST',
      url: '/graphql',
      headers: {
        'content-type': 'application/json',
        ...(authorization && { authorization: `Bearer ${authorization}` }),
        ...headers
      },
      payload
    })

  const useConfig = (path, value) => {
    let originalValue
    beforeEach(() => {
      originalValue = config.get(path)
      config.set(path, value)
    })
    afterEach(() => {
      config.set(path, originalValue)
    })
  }

  describe('when auth is enabled', () => {
    useConfig('auth.disabled', false)

    describe.each([false, true])(
      'service account authorisation when the dashboard enabled setting is %s',
      (dashboardEnabled) => {
        const landGrantsServiceAccountEmail = config.get(
          'auth.entities.LAND_GRANTS_API.serviceAccountEmail'
        )
        const adminServiceAccountEmail = config.get('auth.entities.ADMIN.serviceAccountEmail')

        const landGrantsClaims = {
          appid: config.get('auth.entities.LAND_GRANTS_API.entityId'),
          oid: config.get('auth.entities.LAND_GRANTS_API.servicePrincipalId')
        }

        const landGrantsToken = signToken(landGrantsClaims)

        const consolidatedViewToken = signToken({
          appid: config.get('auth.entities.CONSOLIDATED_VIEW.entityId'),
          oid: config.get('auth.entities.CONSOLIDATED_VIEW.servicePrincipalId')
        })

        useConfig('graphqlDashboardEnabled', dashboardEnabled)

        test.each([
          ['v1', landGrantsToken],
          ['v2', signV2Token(landGrantsClaims)]
        ])('responds 200 to an authorised %s service account request', async (_version, token) => {
          const response = await post(typenamePayload, token, {
            'service-account': landGrantsServiceAccountEmail
          })

          expect(response.statusCode).toBe(200)
          expect(JSON.parse(response.payload)).toEqual({
            data: { __typename: 'Query' }
          })

          expect(publishedAudit()).toEqual({
            status: 'success',
            errorCodes: [],
            ip: '127.0.0.1'
          })

          const [event] = snsPublishMock.mock.calls[0]

          expect(event.user).toBe(landGrantsServiceAccountEmail)
          expect(event.audit.details.sourceSystem).toBe('land-grants-api')
          expect(event.audit.details.serviceAccount).toBe(landGrantsServiceAccountEmail)
        })

        test.each([
          ['consolidated-view', consolidatedViewToken, landGrantsServiceAccountEmail],
          ['single-front-door', authorisedToken, landGrantsServiceAccountEmail],
          ['land-grants-api', landGrantsToken, adminServiceAccountEmail]
        ])(
          'responds 403 to %s using an unauthorised service account',
          async (serviceName, token, serviceAccountEmail) => {
            const response = await post(validPayload, token, {
              'service-account': serviceAccountEmail
            })

            expect(response.statusCode).toBe(403)
            expect(response.headers['www-authenticate']).toBeUndefined()
            expect(JSON.parse(response.payload)).toStrictEqual({
              errors: [
                {
                  message:
                    'Authorization failed, requester is not permitted to use this service account',
                  extensions: { code: 'FORBIDDEN' }
                }
              ]
            })

            expect(publishedAudit()).toEqual({
              status: 'failure',
              errorCodes: ['FORBIDDEN'],
              ip: '127.0.0.1'
            })

            const [event] = snsPublishMock.mock.calls[0]

            expect(event.user).toBe(serviceAccountEmail)
            expect(event.audit.details.sourceSystem).toBe(serviceName)
          }
        )

        describe('service account addresses in the email header', () => {
          const nonStandardServiceAccountEmail = 'land-grants-service@example.com'

          useConfig(
            'auth.entities.LAND_GRANTS_API.serviceAccountEmail',
            nonStandardServiceAccountEmail
          )

          test.each([
            adminServiceAccountEmail,
            adminServiceAccountEmail.toUpperCase(),
            nonStandardServiceAccountEmail,
            nonStandardServiceAccountEmail.toUpperCase()
          ])('responds 401 when the email header contains a service account: %s', async (email) => {
            const response = await post(validPayload, consolidatedViewToken, { email })

            expect(response.statusCode).toBe(401)
            expect(JSON.parse(response.payload)).toStrictEqual({
              errors: [unauthorizedError('Service accounts must not use email header')]
            })
          })
        })
      }
    )

    describe('Defra ID authentication', () => {
      useConfig('graphqlDashboardEnabled', false)

      beforeEach(() => {
        new DefraIdJWKS().clearJwksSet()
        nock.disableNetConnect()
      })

      afterEach(() => {
        new DefraIdJWKS().clearJwksSet()
        nock.cleanAll()
        nock.enableNetConnect()
      })

      test('responds 200 to a request with a valid Defra ID token', async () => {
        mockDefraIdJwks()

        const token = signDefraIdToken({
          contactId: '9234567890',
          relationships: ['orgId1:823456789'],
          aud: 'another-audience'
        })

        const response = await post(typenamePayload, authorisedApplicationToken, {
          'x-forwarded-authorization': token
        })

        expect(response.statusCode).toBe(200)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toEqual({
          data: { __typename: 'Query' }
        })
        expect(nock.isDone()).toBe(true)
      })

      test.each([
        ['an incorrect issuer', { iss: 'https://unexpected-issuer.example.com' }],
        ['a missing audience', { aud: undefined }],
        ['a malformed audience', { aud: [] }]
      ])('responds 401 to a Defra ID token with %s', async (_description, claims) => {
        mockDefraIdJwks()

        const token = signDefraIdToken({
          contactId: '9234567890',
          ...claims
        })

        const response = await post(validPayload, authorisedApplicationToken, {
          'x-forwarded-authorization': token
        })

        expect(response.statusCode).toBe(401)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [unauthorizedError('Defra ID token failed verification')]
        })
        expect(nock.isDone()).toBe(true)
        expect(publishedAudit()).toEqual({
          status: 'failure',
          errorCodes: ['UNAUTHORIZED'],
          ip: '127.0.0.1'
        })
      })

      test.each(['discovery', 'JWKS'])(
        'responds 503 when Defra ID %s retrieval fails',
        async (failure) => {
          const wellKnownUrl = new URL(config.get('defraId.wellKnownUrl'))
          const scope = nock(wellKnownUrl.origin)

          if (failure === 'discovery') {
            scope.get(wellKnownUrl.pathname).reply(503)
          } else {
            const issuer = config.get('defraId.issuer')
            const issuerOrigin = new URL(issuer).origin
            const jwksPath = '/discovery/v2.0/keys'

            scope.get(wellKnownUrl.pathname).reply(200, {
              issuer,
              jwks_uri: `${issuerOrigin}${jwksPath}`
            })

            nock(issuerOrigin).get(jwksPath).reply(503)
          }

          const token = signDefraIdToken({
            contactId: '9234567890'
          })

          const response = await post(validPayload, authorisedApplicationToken, {
            'x-forwarded-authorization': token
          })

          expect(response.statusCode).toBe(503)
          expect(response.headers['www-authenticate']).toBeUndefined()
          expect(JSON.parse(response.payload)).toStrictEqual({
            errors: [
              {
                message: 'Service Unavailable',
                extensions: { code: 'SERVICE UNAVAILABLE' }
              }
            ]
          })
          expect(nock.isDone()).toBe(true)
          expect(publishedAudit()).toEqual({
            status: 'failure',
            errorCodes: ['SERVICE UNAVAILABLE'],
            ip: '127.0.0.1'
          })
        }
      )
    })

    describe.each([false, true])('when the dashboard enabled setting is %s', (dashboardEnabled) => {
      useConfig('graphqlDashboardEnabled', dashboardEnabled)

      test.each(
        [new errors.JWKSTimeout(), new Error('Internal signing key retrieval diagnostic')].flatMap(
          (error) => [
            ['1.0', authorisedToken, error],
            ['2.0', authorisedV2Token, error]
          ]
        )
      )(
        'responds 503 for a v%s token when signing key retrieval fails: %j',
        async (version, token, error) => {
          getPublicKeyMock.mockRejectedValue(error)

          const response = await post(validPayload, token)

          expect(getPublicKeyMock).toHaveBeenCalledExactlyOnceWith('test-key-id', version)
          expect(response.statusCode).toBe(503)
          expect(response.headers['www-authenticate']).toBeUndefined()
          expect(JSON.parse(response.payload)).toStrictEqual({
            errors: [
              {
                message: 'Service Unavailable',
                extensions: { code: 'SERVICE UNAVAILABLE' }
              }
            ]
          })
          expect(publishedAudit()).toEqual({
            status: 'failure',
            errorCodes: ['SERVICE UNAVAILABLE'],
            ip: '127.0.0.1'
          })
        }
      )
    })

    describe('when the dashboard is disabled', () => {
      useConfig('graphqlDashboardEnabled', false)

      test.each([
        ['no Authorization header', 'a valid', validPayload, undefined, 'Access token required'],
        [
          'no Authorization header',
          'an invalid',
          invalidPayload,
          undefined,
          'Access token required'
        ],
        [
          'no Authorization header',
          'an introspection',
          introspectionPayload,
          undefined,
          'Access token required'
        ],
        ['an expired token', 'a valid', validPayload, expiredToken, 'Access token has expired'],
        ['a malformed token', 'an invalid', invalidPayload, 'not-a-jwt', 'Invalid access token'],
        [
          'an invalid signature',
          'a valid',
          validPayload,
          invalidSignatureToken,
          'Invalid access token'
        ],
        [
          'an expired token with an invalid signature',
          'a valid',
          validPayload,
          invalidSignatureExpiredToken,
          'Invalid access token'
        ],
        ['a token without expiry', 'a valid', validPayload, noExpiryToken, 'Invalid access token'],
        [
          'a token with an invalid issuer',
          'a valid',
          validPayload,
          invalidIssuerToken,
          'Invalid access token'
        ],
        [
          'a token with an invalid tenant',
          'a valid',
          validPayload,
          invalidTenantToken,
          'Invalid access token'
        ],
        [
          'a token with an unsupported version',
          'a valid',
          validPayload,
          signToken({
            ...legacyConsumerClaims,
            ver: '3.0'
          }),
          'Invalid access token'
        ],
        [
          'a token without an audience',
          'a valid',
          validPayload,
          signToken({
            ...legacyConsumerClaims,
            aud: undefined
          }),
          'Invalid access token'
        ],
        [
          'a token with an invalid audience',
          'a valid',
          validPayload,
          signToken({
            ...legacyConsumerClaims,
            aud: 'api://another-service'
          }),
          'Invalid access token'
        ],
        [
          'an expired v2 token',
          'a valid',
          validPayload,
          signV2Token(applicationConsumerClaims, { expiresIn: '-1m' }),
          'Access token has expired'
        ],
        [
          'a v2 token with a v1 issuer',
          'a valid',
          validPayload,
          signV2Token({
            ...applicationConsumerClaims,
            iss: tokenPayload.iss
          }),
          'Invalid access token'
        ],
        [
          'a v2 token with an invalid audience',
          'a valid',
          validPayload,
          signV2Token({
            ...applicationConsumerClaims,
            aud: '70000000-0000-4000-8000-000000000099'
          }),
          'Invalid access token'
        ],
        [
          'a v2 token with an invalid tenant',
          'a valid',
          validPayload,
          signV2Token({
            ...applicationConsumerClaims,
            tid: 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
          }),
          'Invalid access token'
        ]
      ])(
        'responds 401 to a request with %s and %s payload',
        async (_a, _b, payload, token, message) => {
          const response = await post(payload, token)

          expect(response.statusCode).toBe(401)
          expect(response.headers['www-authenticate']).toBe(
            token ? 'Bearer error="invalid_token"' : 'Bearer'
          )
          expect(JSON.parse(response.payload)).toStrictEqual({
            errors: [unauthorizedError(message)]
          })
          expect(publishedAudit()).toEqual({
            status: 'failure',
            errorCodes: ['UNAUTHORIZED'],
            ip: '127.0.0.1'
          })
        }
      )

      test('responds 401 to a request using an unsupported authentication scheme', async () => {
        const response = await post(validPayload, undefined, {
          authorization: `Basic ${authorisedToken}`
        })

        expect(response.statusCode).toBe(401)
        expect(response.headers['www-authenticate']).toBe('Bearer error="invalid_token"')
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [unauthorizedError('Invalid access token')]
        })
        expect(getPublicKeyMock).not.toHaveBeenCalled()
        expect(publishedAudit()).toEqual({
          status: 'failure',
          errorCodes: ['UNAUTHORIZED'],
          ip: '127.0.0.1'
        })
      })

      test.each([undefined, '', ' ', 123])(
        'responds 401 to a request with an invalid signing key ID: %j',
        async (kid) => {
          const token = signToken(legacyConsumerClaims, {
            header: { kid }
          })

          const response = await post(validPayload, token)

          expect(response.statusCode).toBe(401)
          expect(response.headers['www-authenticate']).toBe('Bearer error="invalid_token"')
          expect(JSON.parse(response.payload)).toStrictEqual({
            errors: [unauthorizedError('Invalid access token')]
          })
          expect(getPublicKeyMock).not.toHaveBeenCalled()
          expect(publishedAudit()).toEqual({
            status: 'failure',
            errorCodes: ['UNAUTHORIZED'],
            ip: '127.0.0.1'
          })
        }
      )

      test('audits the client IP from x-forwarded-for on a rejected request', async () => {
        const response = await post(validPayload, undefined, {
          'x-forwarded-for': '203.0.113.5, 10.0.0.1'
        })

        expect(response.statusCode).toBe(401)
        expect(response.headers['www-authenticate']).toBe('Bearer')
        expect(publishedAudit()).toEqual({
          status: 'failure',
          errorCodes: ['UNAUTHORIZED'],
          ip: '203.0.113.5'
        })
      })

      test.each([
        ['a valid', validPayload],
        ['an invalid', invalidPayload],
        ['an introspection', introspectionPayload]
      ])(
        'responds 403 to a request with a token without DAL access and %s payload',
        async (_a, payload) => {
          const response = await post(payload, noDalAccessToken)

          expect(response.statusCode).toBe(403)
          expect(response.headers['www-authenticate']).toBeUndefined()
          expect(JSON.parse(response.payload)).toStrictEqual({
            errors: [forbiddenError]
          })
          expect(publishedAudit()).toEqual({
            status: 'failure',
            errorCodes: ['FORBIDDEN'],
            ip: '127.0.0.1'
          })
        }
      )

      test('responds 403 to a token without DAL access and without groups', async () => {
        const response = await post(validPayload, noGroupsToken)

        expect(response.statusCode).toBe(403)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [forbiddenError]
        })
        expect(publishedAudit()).toEqual({
          status: 'failure',
          errorCodes: ['FORBIDDEN'],
          ip: '127.0.0.1'
        })
      })

      test.each(
        [
          ['missing application subject', { ...applicationConsumerClaims, oid: undefined }],
          [
            'delegated user subject',
            {
              ...applicationConsumerClaims,
              oid: '50000000-0000-4000-8000-000000000002',
              scp: 'user_impersonation'
            }
          ],
          [
            'incorrect application subject with legacy group membership',
            {
              ...applicationConsumerClaims,
              oid: '50000000-0000-4000-8000-000000000002',
              groups: legacyConsumerClaims.groups
            }
          ],
          [
            'retained legacy group membership',
            {
              ...legacyConsumerClaims,
              groups: [config.get('auth.entities.GRANTS_UI.adGroupId')]
            }
          ],
          [
            'delegated scopes and a valid application subject',
            {
              ...applicationConsumerClaims,
              scp: 'user_impersonation'
            }
          ],
          [
            'an incompatible token type and a valid application subject',
            {
              ...applicationConsumerClaims,
              idtyp: 'user'
            }
          ],
          [
            'delegated scopes, a valid application subject and legacy group membership',
            {
              ...applicationConsumerClaims,
              scp: 'user_impersonation',
              groups: legacyConsumerClaims.groups
            }
          ],
          [
            'delegated scopes and authorised legacy group membership',
            {
              ...legacyConsumerClaims,
              scp: 'user_impersonation'
            }
          ],
          [
            'an incompatible token type and authorised legacy group membership',
            {
              ...legacyConsumerClaims,
              idtyp: 'user'
            }
          ],
          [
            'an application token type with delegated scopes and authorised legacy group membership',
            {
              ...legacyConsumerClaims,
              idtyp: 'app',
              scp: 'user_impersonation'
            }
          ]
        ].flatMap(([description, claims]) => [
          [`${description} (v1.0)`, signToken(claims)],
          [`${description} (v2.0)`, signV2Token(claims)]
        ])
      )('responds 403 to a token with %s', async (_description, token) => {
        const response = await post(validPayload, token)

        expect(response.statusCode).toBe(403)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [forbiddenError]
        })
        expect(publishedAudit()).toEqual({
          status: 'failure',
          errorCodes: ['FORBIDDEN'],
          ip: '127.0.0.1'
        })
      })
    })

    describe('when the dashboard is enabled', () => {
      useConfig('graphqlDashboardEnabled', true)

      test.each([
        ['no Authorization header', undefined],
        ['a token without DAL access', noDalAccessToken]
      ])('responds 200 to an introspection query with %s', async (_name, token) => {
        const response = await post(introspectionPayload, token)

        expect(response.statusCode).toBe(200)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload).errors).toBeUndefined()
        expect(JSON.parse(response.payload).data.__schema.queryType.name).toBe('Query')
      })

      test('responds 200 to a __typename query with no Authorization header', async () => {
        const response = await post(typenamePayload)

        expect(response.statusCode).toBe(200)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toEqual({ data: { __typename: 'Query' } })
      })

      test.each([
        ['a real field without a token', validPayload, undefined, 'Access token required'],
        ['mixed fields without a token', mixedPayload, undefined, 'Access token required'],
        ['an expired token', validPayload, expiredToken, 'Access token has expired'],
        ['an invalid signature', validPayload, invalidSignatureToken, 'Invalid access token'],
        [
          'an expired token with an invalid signature',
          validPayload,
          invalidSignatureExpiredToken,
          'Invalid access token'
        ]
      ])('responds 401 to a request with %s', async (_name, payload, token, message) => {
        const response = await post(payload, token)

        expect(response.statusCode).toBe(401)
        expect(response.headers['www-authenticate']).toBe(
          token ? 'Bearer error="invalid_token"' : 'Bearer'
        )
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [unauthorizedError(message)]
        })
      })

      test('responds 403 to a query for a real field with a token without DAL access', async () => {
        const response = await post(validPayload, noDalAccessToken)

        expect(response.statusCode).toBe(403)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toStrictEqual({
          errors: [forbiddenError]
        })
      })

      test.each([
        ['no Authorization header', undefined],
        ['a token without DAL access', noDalAccessToken]
      ])('responds 400 to an invalid payload with %s', async (_name, token) => {
        const response = await post(invalidPayload, token)

        expect(response.statusCode).toBe(400)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload).data).toBeUndefined()
        expect(JSON.parse(response.payload).errors).toEqual([
          expect.objectContaining({
            extensions: expect.objectContaining({ code: 'GRAPHQL_PARSE_FAILED' })
          })
        ])
      })
    })

    test.each([
      ['v1 legacy group', authorisedToken, '1.0'],
      ['v1 application', authorisedApplicationToken, '1.0'],
      ['v2 legacy group', authorisedV2Token, '2.0'],
      ['v2 application', authorisedV2ApplicationToken, '2.0']
    ])(
      'responds 200 with the requested data to an authorised %s request',
      async (_description, token, version) => {
        const response = await post(typenamePayload, token)

        expect(getPublicKeyMock).toHaveBeenCalledExactlyOnceWith('test-key-id', version)
        expect(response.statusCode).toBe(200)
        expect(response.headers['www-authenticate']).toBeUndefined()
        expect(JSON.parse(response.payload)).toEqual({
          data: { __typename: 'Query' }
        })
        expect(publishedAudit()).toEqual({
          status: 'success',
          errorCodes: [],
          ip: '127.0.0.1'
        })
      }
    )

    test('responds 400 with a graphql error to an authorised request with an invalid payload', async () => {
      const response = await post(invalidPayload, authorisedToken)

      expect(response.statusCode).toBe(400)
      expect(response.headers['www-authenticate']).toBeUndefined()
      expect(JSON.parse(response.payload).errors).toEqual([
        expect.objectContaining({
          extensions: expect.objectContaining({ code: 'GRAPHQL_PARSE_FAILED' })
        })
      ])
    })
  })

  describe('when auth is disabled', () => {
    test('responds 200 to a request with no Authorization header', async () => {
      expect(config.get('auth.disabled')).toBe(true)

      const response = await post(typenamePayload)

      expect(response.statusCode).toBe(200)
      expect(response.headers['www-authenticate']).toBeUndefined()
      expect(JSON.parse(response.payload)).toEqual({ data: { __typename: 'Query' } })
    })
  })
})
