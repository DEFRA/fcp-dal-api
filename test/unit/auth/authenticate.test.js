import { buildSchema, findBreakingChanges, graphql, GraphQLError } from 'graphql'
import { errors } from 'jose'
import jwt from 'jsonwebtoken'
import { generateKeyPairSync } from 'node:crypto'
import nock from 'nock'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { authorisedEntities, config } from '../../../app/config.js'
import { Forbidden, HttpError, Unauthorized } from '../../../app/errors/graphql.js'
import { JWKS } from '../../../app/data-sources/JWKS.js'

const info = vi.fn()
const warn = vi.fn()
const error = vi.fn()

vi.doMock('../../../app/logger/logger.js', () => ({
  logger: { info, debug: vi.fn(), warn, error }
}))

const {
  authDirectiveTransformer,
  checkAuthEntity,
  checkServiceAccountAccess,
  checkUserAccess,
  getAuthorisedEntity,
  requireAuthorisedEntity
} = await import('../../../app/auth/authenticate.js')

const tokenPayload = {
  aud: 'api://appid',
  iss: `https://sts.windows.net/${config.get('oidc.tenantId')}/`,
  aio: 'aio',
  appid: '40000000-0000-4000-8000-000000000001',
  appidacr: '1',
  groups: [config.get('auth.entities.SINGLE_FRONT_DOOR.adGroupId')],
  idp: 'https://sts.windows.net/appid/',
  oid: '50000000-0000-4000-8000-000000000001',
  rh: 'rh',
  sub: 'sub',
  tid: config.get('oidc.tenantId'),
  uti: 'uti',
  ver: '1.0',
  roles: ['role-id'],
  azp: 'azp-id'
}

const { publicKey, privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048
})
const { privateKey: wrongPrivateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048
})

const token = jwt.sign({ ...tokenPayload }, privateKey, {
  algorithm: 'RS256',
  expiresIn: '1h',
  keyid: 'mock-key-id-123'
})
const tokenDiffSecret = jwt.sign(tokenPayload, wrongPrivateKey, {
  algorithm: 'RS256',
  expiresIn: '1h',
  keyid: 'mock-key-id-123'
})
const createConsumerToken = (claims) =>
  jwt.sign({ ...tokenPayload, ...claims }, privateKey, {
    algorithm: 'RS256',
    expiresIn: '1h',
    keyid: 'mock-key-id-123'
  })
const getVersionClaims = (version) =>
  version === '1.0'
    ? {}
    : {
        appid: undefined,
        appidacr: undefined,
        azp: tokenPayload.appid,
        azpacr: '1',
        aud: '70000000-0000-4000-8000-000000000001',
        iss: `https://login.microsoftonline.com/${tokenPayload.tid}/v2.0`,
        ver: '2.0'
      }

const createVersionedToken = (version, claims = {}) =>
  createConsumerToken({
    ...getVersionClaims(version),
    ...claims
  })
const incompatibleTokenClaims = [
  [{ scp: 'user_impersonation' }, 'delegated-access'],
  [{ scp: '' }, 'delegated-access'],
  [{ scp: null }, 'delegated-access'],
  [{ scp: [] }, 'delegated-access'],
  [{ scp: 123 }, 'delegated-access'],
  [{ idtyp: 'user' }, 'invalid-token-type'],
  [{ idtyp: 'app+user' }, 'invalid-token-type'],
  [{ idtyp: 'unknown' }, 'invalid-token-type'],
  [{ idtyp: '' }, 'invalid-token-type'],
  [{ idtyp: null }, 'invalid-token-type'],
  [{ idtyp: ['app'] }, 'invalid-token-type'],
  [{ idtyp: 'app', scp: 'user_impersonation' }, 'delegated-access']
]
const expectAuthorisationFailure = (reason) => {
  expect(info).toHaveBeenCalledTimes(1)
  expect(JSON.parse(info.mock.calls[0][1].tenant.message)).toHaveProperty(
    'authorisationFailureReason',
    reason
  )
}
const requestInfo = { remoteAddress: '0.0.0.0' }
const mockRequest = (token) => ({
  headers: {
    authorization: `Bearer ${token}`
  },
  info: requestInfo,
  traceId: 'trace-id'
})
const mockPublicKeyFunc = vi.fn()
const mockJWKSDataSource = { getPublicKey: mockPublicKeyFunc }

describe('authenticate', () => {
  describe('getAuthorisedEntity', () => {
    describe('when auth is disabled', () => {
      test('should return default auth details', async () => {
        expect(await getAuthorisedEntity({})).toEqual({
          authenticated: false,
          failureReason: 'missing-token',
          entityId: 'auth-disabled-no-entityId',
          serviceName: 'unknown-unauthorised-service'
        })
      })
    })

    describe('when auth is enabled', () => {
      let originalAuthDisabledValue
      beforeEach(() => {
        originalAuthDisabledValue = config.get('auth.disabled')
        config.set('auth.disabled', false) // temporarily set auth to enabled for this test
      })
      afterEach(() => {
        config.set('auth.disabled', originalAuthDisabledValue) // restore the original setting
      })

      test('should return default auth details when request has no auth', async () => {
        const { getAuthorisedEntity } = await import('../../../app/auth/authenticate.js?r=3')

        expect(await getAuthorisedEntity({})).toEqual({
          authenticated: false,
          failureReason: 'missing-token',
          entityId: 'no-entityId--no-auth-provided',
          serviceName: 'unknown-unauthorised-service'
        })
      })

      describe('with a valid token', () => {
        test('should return resolved auth details and log only permitted claims', async () => {
          mockPublicKeyFunc.mockResolvedValue(publicKey)
          const auth = await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)

          expect(auth).toEqual({
            authenticated: true,
            entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
          expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', '1.0')
          expect(info).toHaveBeenCalledTimes(1)

          const { iat, exp } = jwt.decode(token)
          expect(info.mock.calls[0]).toEqual([
            '#DAL Request authentication - JWT verified',
            {
              type: 'http',
              code: 'DAL_REQUEST_AUTHENTICATION_001',
              traceId: 'trace-id',
              requestTimeMs: expect.any(Number),
              request: requestInfo,
              tenant: {
                message: JSON.stringify({
                  serviceName: 'single-front-door',
                  appid: tokenPayload.appid,
                  aud: tokenPayload.aud,
                  tid: tokenPayload.tid,
                  azp: tokenPayload.azp,
                  iat,
                  exp,
                  ver: tokenPayload.ver
                })
              }
            }
          ])
        })

        test('omits the issued-at claim from the log when absent from the token', async () => {
          const exp = Math.floor(Date.now() / 1000) + 3600
          const token = jwt.sign({ ...tokenPayload, exp }, privateKey, {
            algorithm: 'RS256',
            keyid: 'mock-key-id-123',
            noTimestamp: true
          })
          mockPublicKeyFunc.mockResolvedValue(publicKey)

          const auth = await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)

          expect(auth).toEqual({
            authenticated: true,
            entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })

          expect(info).toHaveBeenCalledTimes(1)
          expect(info.mock.calls[0][1].tenant).toEqual({
            message: JSON.stringify({
              serviceName: 'single-front-door',
              appid: tokenPayload.appid,
              aud: tokenPayload.aud,
              tid: tokenPayload.tid,
              azp: tokenPayload.azp,
              exp,
              ver: tokenPayload.ver
            })
          })
        })

        test.each(['bearer', 'BEARER', 'Bearer '])(
          'accepts a valid token using the %s Bearer scheme',
          async (scheme) => {
            mockPublicKeyFunc.mockResolvedValue(publicKey)

            const request = mockRequest(token)
            request.headers.authorization = `${scheme} ${token}`

            expect(await getAuthorisedEntity(request, mockJWKSDataSource)).toEqual({
              authenticated: true,
              entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
              authName: 'SINGLE_FRONT_DOOR',
              serviceName: 'single-front-door'
            })

            expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', '1.0')
          }
        )

        test.each([
          ['empty header', ''],
          ['missing scheme', token],
          ['unsupported scheme', `Basic ${token}`],
          ['missing token', 'Bearer'],
          ['empty token', 'Bearer '],
          ['invalid separator', `Bearer\t${token}`],
          ['additional credentials', `Bearer ${token} ${token}`],
          ['multiple credentials', `Bearer ${token}, Bearer ${token}`],
          ['invalid characters', `Bearer ${token}!`],
          ['multiple header values', [`Bearer ${token}`, `Bearer ${token}`]],
          ['non-string header', 123]
        ])('rejects an invalid authorization header: %s', async (_description, authorization) => {
          const request = mockRequest(token)
          request.headers.authorization = authorization

          expect(await getAuthorisedEntity(request, mockJWKSDataSource)).toEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(mockPublicKeyFunc).not.toHaveBeenCalled()
        })

        test('accepts a token whose not-before time has passed', async () => {
          const token = createConsumerToken({
            nbf: Math.floor(Date.now() / 1000) - 60
          })
          mockPublicKeyFunc.mockResolvedValue(publicKey)

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
        })

        test.each(['api://appid', 'api://dal', '70000000-0000-4000-8000-000000000001'])(
          'accepts a token with a configured audience: %s',
          async (aud) => {
            mockPublicKeyFunc.mockResolvedValue(publicKey)

            const token = createConsumerToken({ aud })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
              authenticated: true,
              entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
              authName: 'SINGLE_FRONT_DOOR',
              serviceName: 'single-front-door'
            })
          }
        )
      })

      describe.each([
        ['1.0', '/.well-known/openid-configuration', '/common/discovery/keys'],
        ['2.0', '/v2.0/.well-known/openid-configuration', '/common/discovery/v2.0/keys']
      ])('with discovered Entra %s signing keys', (version, discoverySuffix, jwksPath) => {
        const tenantId = config.get('oidc.tenantId')
        const origin = 'https://login.microsoftonline.com'
        const discoveryPath = `/${tenantId}${discoverySuffix}`

        const issuer =
          version === '1.0' ? `https://sts.windows.net/${tenantId}/` : `${origin}/${tenantId}/v2.0`

        const issuerTemplate =
          version === '1.0' ? 'https://sts.windows.net/{tenantid}/' : `${origin}/{tenantid}/v2.0`

        const publicJwk = {
          ...publicKey.export({ format: 'jwk' }),
          kid: 'mock-key-id-123',
          alg: 'RS256',
          use: 'sig',
          issuer: issuerTemplate,
          cloud_instance_name: 'microsoftonline.com'
        }

        const mockDiscovery = () =>
          nock(origin)
            .get(discoveryPath)
            .reply(200, {
              issuer,
              jwks_uri: `${origin}${jwksPath}`
            })

        const mockKeys = (keys = [publicJwk]) => nock(origin).get(jwksPath).reply(200, { keys })

        beforeAll(() => {
          nock.disableNetConnect()
        })

        beforeEach(() => {
          new JWKS().clearJwksSet()
        })

        afterEach(() => {
          new JWKS().clearJwksSet()
          nock.cleanAll()
        })

        afterAll(() => {
          nock.enableNetConnect()
        })

        test('authenticates and authorises a consumer using discovered signing keys', async () => {
          const discovery = mockDiscovery()
          const keys = mockKeys()

          const applicationId = config.get('auth.entities.GRANTS_UI.entityId')
          const oid = config.get('auth.entities.GRANTS_UI.servicePrincipalId')

          const token = createVersionedToken(version, {
            [version === '1.0' ? 'appid' : 'azp']: applicationId,
            oid,
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), new JWKS())).toStrictEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })

          expect(discovery.isDone()).toBe(true)
          expect(keys.isDone()).toBe(true)
        })

        test('rejects a token with an invalid signature', async () => {
          const discovery = mockDiscovery()
          const keys = mockKeys()

          const [header, payload, signature] = createVersionedToken(version).split('.')
          const invalidSignature = (signature[0] === 'A' ? 'B' : 'A') + signature.slice(1)

          const invalidToken = `${header}.${payload}.${invalidSignature}`

          expect(await getAuthorisedEntity(mockRequest(invalidToken), new JWKS())).toStrictEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(discovery.isDone()).toBe(true)
          expect(keys.isDone()).toBe(true)
        })

        test('rejects a token whose signing key has untrusted metadata', async () => {
          const discovery = mockDiscovery()
          const keys = mockKeys([
            {
              ...publicJwk,
              issuer: issuerTemplate.replace('{tenantid}', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
            }
          ])

          expect(
            await getAuthorisedEntity(mockRequest(createVersionedToken(version)), new JWKS())
          ).toStrictEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(discovery.isDone()).toBe(true)
          expect(keys.isDone()).toBe(true)
        })

        test('returns signing key retrieval failure when discovery is unavailable', async () => {
          const discovery = nock(origin).get(discoveryPath).reply(503)

          expect(
            await getAuthorisedEntity(mockRequest(createVersionedToken(version)), new JWKS())
          ).toStrictEqual({
            authenticated: false,
            failureReason: 'signing-key-retrieval-failed',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(discovery.isDone()).toBe(true)
        })

        test('returns signing key retrieval failure when the JWKS endpoint is unavailable', async () => {
          const discovery = mockDiscovery()
          const keys = nock(origin).get(jwksPath).reply(503)

          expect(
            await getAuthorisedEntity(mockRequest(createVersionedToken(version)), new JWKS())
          ).toStrictEqual({
            authenticated: false,
            failureReason: 'signing-key-retrieval-failed',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(discovery.isDone()).toBe(true)
          expect(keys.isDone()).toBe(true)
        })

        test('returns signing key retrieval failure for a malformed JWKS response', async () => {
          const discovery = mockDiscovery()
          const keys = nock(origin).get(jwksPath).reply(200, { keys: null })

          expect(
            await getAuthorisedEntity(mockRequest(createVersionedToken(version)), new JWKS())
          ).toStrictEqual({
            authenticated: false,
            failureReason: 'signing-key-retrieval-failed',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(discovery.isDone()).toBe(true)
          expect(keys.isDone()).toBe(true)
        })
      })

      test('does not treat an application entity ID as a group', async () => {
        const admin = config.get('auth.entities.ADMIN.entityId')
        const sfd = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        const token = createConsumerToken({
          groups: [sfd, admin]
        })

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: true,
          entityId: sfd,
          authName: 'SINGLE_FRONT_DOOR',
          serviceName: 'single-front-door'
        })
      })

      describe.each([
        ['1.0', 'appid'],
        ['2.0', 'azp']
      ])('application-based authorisation (Entra %s)', (version, applicationIdClaim) => {
        const applicationId = config.get('auth.entities.GRANTS_UI.entityId')
        const oid = config.get('auth.entities.GRANTS_UI.servicePrincipalId')
        const legacyGroupId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')

        const unrecognised = {
          authenticated: true,
          entityId: 'no-entityId--no-approved-app-or-groups',
          serviceName: 'unknown-unauthorised-service'
        }

        beforeEach(() => {
          mockPublicKeyFunc.mockResolvedValue(publicKey)
        })

        test('authorises an application with the expected service principal subject', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid,
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })

          expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', version)
        })

        test('uses the version-specific application ID claim when both are present', async () => {
          const otherClaim = version === '1.0' ? 'azp' : 'appid'

          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            [otherClaim]: config.get('auth.entities.ADMIN.entityId'),
            oid,
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })
        })

        test.each([undefined, null, 'not-a-uuid', tokenPayload.appid])(
          'does not fall back to the other application ID claim: %j',
          async (claimValue) => {
            const otherClaim = version === '1.0' ? 'azp' : 'appid'

            const token = createVersionedToken(version, {
              [applicationIdClaim]: claimValue,
              [otherClaim]: applicationId,
              oid,
              groups: undefined
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )
          }
        )

        test('authorises an application with an explicit application token type', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid,
            idtyp: 'app',
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })
        })

        test('authorises an application irrespective of UUID case', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId.toUpperCase(),
            oid: oid.toUpperCase(),
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })
        })

        test.each([
          [undefined],
          [null],
          [''],
          [123],
          [[oid]],
          ['50000000-0000-4000-8000-000000000002'],
          ['not-a-uuid'],
          ['service-principal-name'],
          [`${oid} `],
          [{}]
        ])('rejects an application with an incorrect subject: %j', async (subject) => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid: subject,
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
        })

        test('does not grant application permissions to a delegated user token', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid: '50000000-0000-4000-8000-000000000002',
            scp: 'user_impersonation',
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
          expectAuthorisationFailure('delegated-access')
        })

        test.each(incompatibleTokenClaims)(
          'rejects application tokens with incompatible claims: %j',
          async (claims, reason) => {
            const token = createVersionedToken(version, {
              [applicationIdClaim]: applicationId,
              oid,
              groups: undefined,
              ...claims
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )

            expectAuthorisationFailure(reason)
          }
        )

        test('does not fall back to group authorisation when application subject validation fails', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid: '50000000-0000-4000-8000-000000000002',
            groups: [legacyGroupId]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
          expectAuthorisationFailure('service-principal-mismatch')
        })

        test.each([
          { scp: 'user_impersonation' },
          { idtyp: 'user' },
          { idtyp: 'app', scp: 'user_impersonation' }
        ])(
          'does not fall back to group authorisation for incompatible application claims: %j',
          async (claims) => {
            const token = createVersionedToken(version, {
              [applicationIdClaim]: applicationId,
              oid,
              groups: [legacyGroupId],
              ...claims
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )
          }
        )

        test('prefers a valid application identity over group membership', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: applicationId,
            oid,
            groups: [legacyGroupId]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: applicationId,
            authName: 'GRANTS_UI',
            serviceName: 'sfi-reform'
          })
        })

        test('does not authorise an application through its retained legacy group', async () => {
          const token = createVersionedToken(version, {
            groups: [config.get('auth.entities.GRANTS_UI.adGroupId')]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
        })

        test('does not authorise a different application with a recognised service principal ID', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: tokenPayload.appid,
            oid,
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
        })
      })

      describe.each([
        ['1.0', 'appid'],
        ['2.0', 'azp']
      ])('legacy group-based authorisation (Entra %s)', (version, applicationIdClaim) => {
        const groupId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')

        const unrecognised = {
          authenticated: true,
          entityId: 'no-entityId--no-approved-app-or-groups',
          serviceName: 'unknown-unauthorised-service'
        }

        beforeEach(() => {
          mockPublicKeyFunc.mockResolvedValue(publicKey)
        })

        test('does not authorise a group ID through the application ID claim', async () => {
          const token = createVersionedToken(version, {
            [applicationIdClaim]: groupId,
            oid: config.get('auth.entities.SINGLE_FRONT_DOOR.servicePrincipalId'),
            groups: undefined
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
        })

        test.each([groupId, groupId.toUpperCase()])(
          'matches legacy group membership irrespective of UUID case: %s',
          async (group) => {
            const token = createVersionedToken(version, {
              groups: [group]
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
              authenticated: true,
              entityId: groupId,
              authName: 'SINGLE_FRONT_DOOR',
              serviceName: 'single-front-door'
            })

            expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', version)
          }
        )

        test('authorises a legacy group with an explicit application token type', async () => {
          const token = createVersionedToken(version, {
            groups: [groupId],
            idtyp: 'app'
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: groupId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
        })

        test.each(incompatibleTokenClaims)(
          'rejects legacy group tokens with incompatible claims: %j',
          async (claims, reason) => {
            const token = createVersionedToken(version, {
              groups: [groupId],
              ...claims
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )

            expectAuthorisationFailure(reason)
          }
        )

        test.each([false, true])(
          'rejects multiple authorised group matches irrespective of claim order: %s',
          async (reverse) => {
            const secondGroupId = '60000000-0000-4000-8000-000000000001'

            authorisedEntities[secondGroupId] = {
              entityId: secondGroupId,
              authName: 'ADMIN',
              serviceName: 'admin',
              authType: 'group',
              servicePrincipalId: null
            }

            try {
              const groups = [groupId, secondGroupId]

              if (reverse) {
                groups.reverse()
              }

              const token = createVersionedToken(version, { groups })

              expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
                unrecognised
              )
              expectAuthorisationFailure('multiple-authorised-groups')
            } finally {
              delete authorisedEntities[secondGroupId]
            }
          }
        )

        test('authorises repeated occurrences of the same legacy group', async () => {
          const token = createVersionedToken(version, {
            groups: [groupId, groupId.toUpperCase(), groupId]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: groupId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
        })

        test('ignores unrecognised group identifiers when matching legacy groups', async () => {
          const token = createVersionedToken(version, {
            groups: [
              'unrecognised-group',
              null,
              123,
              { id: groupId },
              '60000000-0000-4000-8000-000000000002',
              groupId
            ]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: groupId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
        })

        test.each([[undefined], [null], [[]], [groupId], [{ groupId }]])(
          'does not authorise malformed or missing group membership: %j',
          async (groups) => {
            const token = createVersionedToken(version, { groups })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )
            expectAuthorisationFailure('no-authorised-group')
          }
        )

        test.each([[undefined], [null], [''], [123], [{}], [[tokenPayload.appid]], ['not-a-uuid']])(
          'does not authorise a group token with an invalid application ID: %j',
          async (applicationId) => {
            const token = createVersionedToken(version, {
              [applicationIdClaim]: applicationId,
              groups: [groupId]
            })

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
              unrecognised
            )
            expectAuthorisationFailure('invalid-application-id')
          }
        )

        test.each([
          [undefined],
          [null],
          [''],
          [123],
          [{}],
          [[tokenPayload.oid]],
          ['not-a-uuid'],
          ['user-name']
        ])('does not authorise a group token with an invalid oid: %j', async (oid) => {
          const token = createVersionedToken(version, {
            oid,
            groups: [groupId]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
          expectAuthorisationFailure('invalid-subject-id')
        })

        test('does not authorise an application entity through group membership alone', async () => {
          const token = createVersionedToken(version, {
            groups: [config.get('auth.entities.ADMIN.entityId')]
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual(
            unrecognised
          )
          expectAuthorisationFailure('no-authorised-group')
        })
      })

      test.each(['1.0', '2.0'])(
        'returns authenticated but unrecognised auth details when no Entra %s application ID or group is authorised',
        async (version) => {
          mockPublicKeyFunc.mockResolvedValue(publicKey)

          expect(
            await getAuthorisedEntity(
              mockRequest(
                createVersionedToken(version, {
                  [version === '1.0' ? 'appid' : 'azp']: '40000000-0000-4000-8000-000000000099',
                  groups: ['x']
                })
              ),
              mockJWKSDataSource
            )
          ).toEqual({
            authenticated: true,
            entityId: 'no-entityId--no-approved-app-or-groups',
            serviceName: 'unknown-unauthorised-service'
          })
          expect(info).toHaveBeenCalledTimes(1)
          expect(JSON.parse(info.mock.calls[0][1].tenant.message)).toEqual({
            serviceName: 'unknown-unauthorised-service',
            authorisationFailureReason: 'no-authorised-group',
            tid: tokenPayload.tid,
            iat: expect.any(Number),
            exp: expect.any(Number),
            ...(version === '1.0'
              ? {
                  appid: '40000000-0000-4000-8000-000000000099',
                  azp: 'azp-id',
                  aud: 'api://appid'
                }
              : {
                  azp: '40000000-0000-4000-8000-000000000099',
                  aud: '70000000-0000-4000-8000-000000000001'
                }),
            ver: version
          })
        }
      )

      test('returns unauthorised auth details if token cannot be decoded', async () => {
        expect(await getAuthorisedEntity(mockRequest('WRONG'), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })
        expect(mockPublicKeyFunc).not.toHaveBeenCalled()
      })

      test('rejects an unsupported signing algorithm without retrieving a signing key', async () => {
        const token = jwt.sign(tokenPayload, 'test-secret', {
          algorithm: 'HS256',
          expiresIn: '1h',
          keyid: 'mock-key-id-123'
        })

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).not.toHaveBeenCalled()
      })

      test.each([[undefined], [null], [''], [1], [2], ['3.0'], [[]], [{}]])(
        'rejects an unsupported access token version without retrieving a signing key: %j',
        async (ver) => {
          const token = createConsumerToken({ ver })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(mockPublicKeyFunc).not.toHaveBeenCalled()
        }
      )

      test.each([
        [undefined],
        [null],
        [''],
        [' '],
        [123],
        [true],
        [[]],
        [['mock-key-id-123']],
        [{ kid: 'mock-key-id-123' }]
      ])('rejects an invalid signing key ID without retrieving a signing key: %j', async (kid) => {
        const token = jwt.sign(tokenPayload, privateKey, {
          algorithm: 'RS256',
          expiresIn: '1h',
          header: { kid }
        })

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).not.toHaveBeenCalled()
      })

      test('returns unauthorised auth details if verification fails with incorrect key', async () => {
        mockPublicKeyFunc.mockResolvedValue(publicKey)
        expect(await getAuthorisedEntity(mockRequest(tokenDiffSecret), mockJWKSDataSource)).toEqual(
          {
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          }
        )
        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', '1.0')
        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: { name: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
      })

      describe.each(['1.0', '2.0'])('Entra %s claim validation', (version) => {
        const audience =
          version === '1.0' ? tokenPayload.aud : '70000000-0000-4000-8000-000000000001'

        const otherIssuer =
          version === '1.0'
            ? `https://login.microsoftonline.com/${tokenPayload.tid}/v2.0`
            : tokenPayload.iss
        test.each([
          ['exp', undefined, 'missing'],
          ['exp', 'sensitive-value', 'invalid'],
          ['exp', null, 'invalid'],
          ['nbf', 'sensitive-value', 'invalid'],
          ['nbf', null, 'invalid'],
          ['nbf', Math.floor(Date.now() / 1000) + 3600, 'check_failed'],
          ['iss', undefined, 'missing'],
          ['iss', null, 'check_failed'],
          ['iss', 'https://sts.windows.net/untrusted-tenant/', 'check_failed'],
          ['iss', otherIssuer, 'check_failed'],
          ['tid', undefined, 'missing'],
          ['tid', null, 'check_failed'],
          ['tid', 123, 'check_failed'],
          ['tid', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee', 'check_failed'],
          ['ver', undefined, 'missing'],
          ['ver', null, 'check_failed'],
          ['ver', 1, 'check_failed'],
          ['ver', '', 'check_failed'],
          ['ver', '3.0', 'check_failed'],
          ['aud', undefined, 'missing'],
          ['aud', null, 'check_failed'],
          ['aud', '', 'check_failed'],
          ['aud', 123, 'check_failed'],
          ['aud', {}, 'check_failed'],
          ['aud', [], 'check_failed'],
          ['aud', 'api://another-service', 'check_failed'],
          ['aud', 'API://appid', 'check_failed'],
          ['aud', ['api://another-service'], 'check_failed'],
          ['aud', [audience], 'invalid'],
          ['aud', [audience, 'api://another-service'], 'invalid'],
          ...(version === '2.0'
            ? [
                ['aud', 'api://appid', 'invalid'],
                ['aud', '70000000-0000-4000-8000-000000000099', 'check_failed']
              ]
            : [])
        ])(
          'logs the claim and reason when validation of %s fails',
          async (claim, value, reason) => {
            const invalidToken = jwt.sign(
              JSON.stringify({
                ...tokenPayload,
                ...getVersionClaims(version),
                exp: Math.floor(Date.now() / 1000) + 3600,
                [claim]: value
              }),
              privateKey,
              {
                algorithm: 'RS256',
                keyid: 'mock-key-id-123'
              }
            )

            mockPublicKeyFunc.mockResolvedValue(publicKey)

            expect(
              await getAuthorisedEntity(mockRequest(invalidToken), mockJWKSDataSource)
            ).toEqual({
              authenticated: false,
              failureReason: 'invalid-token',
              entityId: 'no-entityId--token-verification-failed',
              serviceName: 'unknown-unauthorised-service'
            })

            expect(error).toHaveBeenCalledWith(
              '#DAL - request authentication - Error verifying jwt',
              {
                error: {
                  name: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
                  message: `JWT claim validation failed: ${claim} (${reason})`
                },
                code: 'DAL_REQUEST_AUTHENTICATION_001',
                traceId: 'trace-id',
                request: requestInfo
              }
            )
          }
        )
      })

      test.each([null, '', 'invalid-tenant'])(
        'rejects a token when the trusted tenant configuration is invalid: %j',
        async (tenantId) => {
          const originalTenantId = config.get('oidc.tenantId')

          try {
            config.set('oidc.tenantId', tenantId)

            expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
              authenticated: false,
              failureReason: 'invalid-token',
              entityId: 'no-entityId--token-verification-failed',
              serviceName: 'unknown-unauthorised-service'
            })

            expect(mockPublicKeyFunc).not.toHaveBeenCalled()
          } finally {
            config.set('oidc.tenantId', originalTenantId)
          }
        }
      )

      test('validates tenant UUIDs irrespective of case', async () => {
        const originalTenantId = config.get('oidc.tenantId')
        const tenantId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

        try {
          config.set('oidc.tenantId', tenantId.toUpperCase())
          mockPublicKeyFunc.mockResolvedValue(publicKey)

          const token = createConsumerToken({
            iss: `https://sts.windows.net/${tenantId}/`,
            tid: tenantId.toUpperCase()
          })

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: true,
            entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          })
        } finally {
          config.set('oidc.tenantId', originalTenantId)
        }
      })

      test.each([
        [null],
        [''],
        ['api://appid,'],
        [[]],
        [['api://appid', '']],
        [['api://appid', null]],
        [['api://appid', 123]],
        [['api://appid', 'invalid audience']]
      ])('rejects a token when the audience configuration is invalid: %j', async (audiences) => {
        const originalAudiences = config.get('oidc.audiences')

        try {
          config.set('oidc.audiences', audiences)

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(mockPublicKeyFunc).not.toHaveBeenCalled()
        } finally {
          config.set('oidc.audiences', originalAudiences)
        }
      })

      test.each(['1.0', '2.0'])(
        'returns unauthorised auth details if the Entra %s token has expired',
        async (version) => {
          const expiredToken = jwt.sign(
            {
              ...tokenPayload,
              ...getVersionClaims(version)
            },
            privateKey,
            {
              algorithm: 'RS256',
              expiresIn: -60,
              keyid: 'mock-key-id-123'
            }
          )

          mockPublicKeyFunc.mockResolvedValue(publicKey)

          expect(await getAuthorisedEntity(mockRequest(expiredToken), mockJWKSDataSource)).toEqual({
            authenticated: false,
            failureReason: 'expired-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', version)
          expect(warn).toHaveBeenCalledWith('#DAL - request authentication - token expired', {
            error: { name: 'ERR_JWT_EXPIRED' },
            code: 'DAL_REQUEST_AUTHENTICATION_001',
            traceId: 'trace-id',
            request: requestInfo
          })
        }
      )

      test('returns invalid token auth details for an expired token with an invalid signature', async () => {
        const expiredToken = jwt.sign(tokenPayload, wrongPrivateKey, {
          algorithm: 'RS256',
          expiresIn: -60,
          keyid: 'mock-key-id-123'
        })

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(await getAuthorisedEntity(mockRequest(expiredToken), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', '1.0')
      })

      test.each([
        new Error('Signing key could not be retrieved'),
        new TypeError('fetch failed', {
          cause: new Error('getaddrinfo ENOTFOUND example.test')
        }),
        new TypeError('fetch failed', {
          cause: new Error('unable to verify the first certificate')
        })
      ])('retains diagnostics when signing key retrieval fails: %s', async (thrown) => {
        mockPublicKeyFunc.mockRejectedValue(thrown)

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'signing-key-retrieval-failed',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123', '1.0')
        expect(error).toHaveBeenCalledWith(
          '#DAL - request authentication - Error retrieving signing key',
          {
            error: {
              name: thrown.name,
              message: thrown.cause
                ? `${thrown.message} | Caused by Error: ${thrown.cause.message}`
                : thrown.message,
              stack: thrown.stack
            },
            code: 'DAL_REQUEST_AUTHENTICATION_001',
            traceId: 'trace-id',
            request: requestInfo
          }
        )
      })

      test.each([
        new errors.JWKSTimeout(),
        new errors.JWKSInvalid(),
        new errors.JOSEError('Expected 200 OK from the JSON Web Key Set HTTP response')
      ])('returns signing key retrieval failure for %s', async (thrown) => {
        mockPublicKeyFunc.mockRejectedValue(thrown)

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'signing-key-retrieval-failed',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith(
          '#DAL - request authentication - Error retrieving signing key',
          {
            error: { name: thrown.code },
            code: 'DAL_REQUEST_AUTHENTICATION_001',
            traceId: 'trace-id',
            request: requestInfo
          }
        )
      })

      test.each([new errors.JWKSNoMatchingKey(), new errors.JWKSMultipleMatchingKeys()])(
        'returns invalid token auth details when a unique signing key cannot be matched: %s',
        async (thrown) => {
          mockPublicKeyFunc.mockRejectedValue(thrown)

          expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
            authenticated: false,
            failureReason: 'invalid-token',
            entityId: 'no-entityId--token-verification-failed',
            serviceName: 'unknown-unauthorised-service'
          })

          expect(error).toHaveBeenCalledWith(
            '#DAL - request authentication - Error verifying jwt',
            {
              error: { name: thrown.code },
              code: 'DAL_REQUEST_AUTHENTICATION_001',
              traceId: 'trace-id',
              request: requestInfo
            }
          )
        }
      )

      test('retains diagnostics when JWT verification fails with a non-JOSE error', async () => {
        mockPublicKeyFunc.mockResolvedValue('invalid-key')

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: {
            name: 'TypeError',
            message: expect.stringContaining('Key for the RS256 algorithm must be'),
            stack: expect.stringContaining('TypeError: Key for the RS256 algorithm must be')
          },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
      })

      test('does not log arbitrary values thrown during authentication', async () => {
        mockPublicKeyFunc.mockRejectedValue('sensitive-token')

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'signing-key-retrieval-failed',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith(
          '#DAL - request authentication - Error retrieving signing key',
          {
            error: { name: 'Error' },
            code: 'DAL_REQUEST_AUTHENTICATION_001',
            traceId: 'trace-id',
            request: requestInfo
          }
        )
      })

      test('does not log unrecognised JWT critical header parameters', async () => {
        const sensitiveValue = 'user@example.test'
        const token = jwt.sign(tokenPayload, privateKey, {
          algorithm: 'RS256',
          keyid: 'mock-key-id-123',
          header: {
            crit: [sensitiveValue],
            [sensitiveValue]: true
          }
        })

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(await getAuthorisedEntity(mockRequest(token), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: { name: 'ERR_JOSE_NOT_SUPPORTED' },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })

        expect(JSON.stringify(error.mock.calls)).not.toContain(sensitiveValue)
      })
    })
  })

  describe('requireAuthorisedEntity', () => {
    const authorised = {
      authenticated: true,
      entityId: 'entity-id',
      authName: 'SINGLE_FRONT_DOOR',
      serviceName: 'single-front-door'
    }
    const unrecognised = {
      authenticated: true,
      entityId: 'no-entityId--no-approved-app-or-groups',
      serviceName: 'unknown-unauthorised-service'
    }
    const unauthenticated = {
      authenticated: false,
      entityId: 'no-entityId--no-auth-provided',
      serviceName: 'unknown-unauthorised-service'
    }

    describe('when auth is enabled', () => {
      let originalAuthDisabledValue
      beforeEach(() => {
        originalAuthDisabledValue = config.get('auth.disabled')
        config.set('auth.disabled', false)
      })
      afterEach(() => {
        config.set('auth.disabled', originalAuthDisabledValue)
      })

      test('allows a verified token for an authorised entity', () => {
        expect(() => requireAuthorisedEntity(authorised)).not.toThrow()
      })

      test.each([
        ['missing-token', 'Access token required'],
        ['invalid-token', 'Invalid access token'],
        ['expired-token', 'Access token has expired']
      ])('throws Unauthorized (401) for %s', (failureReason, message) => {
        const auth = { ...unauthenticated, failureReason }

        expect(() => requireAuthorisedEntity(auth)).toThrow(Unauthorized)
        expect(() => requireAuthorisedEntity(auth)).toThrow(
          expect.objectContaining({
            message,
            extensions: expect.objectContaining({
              code: 'UNAUTHORIZED',
              http: expect.objectContaining({ status: 401 })
            })
          })
        )
      })

      test('throws HttpError (503) when signing key retrieval fails', () => {
        const auth = {
          ...unauthenticated,
          failureReason: 'signing-key-retrieval-failed'
        }

        expect(() => requireAuthorisedEntity(auth)).toThrow(HttpError)
        expect(() => requireAuthorisedEntity(auth)).toThrow(
          expect.objectContaining({
            message: 'Service Unavailable',
            extensions: {
              code: 'SERVICE UNAVAILABLE',
              http: { status: 503 }
            }
          })
        )
      })

      test.each([
        ['absent', undefined],
        ['unclassified', unauthenticated]
      ])('throws a generic Unauthorized error for %s auth details', (_description, auth) => {
        expect(() => requireAuthorisedEntity(auth)).toThrow(Unauthorized)
        expect(() => requireAuthorisedEntity(auth)).toThrow(
          expect.objectContaining({
            message: 'Authorization failed, a valid authorization token is required',
            extensions: expect.objectContaining({
              code: 'UNAUTHORIZED',
              http: expect.objectContaining({ status: 401 })
            })
          })
        )
      })

      test('throws Forbidden (403) when the token is valid but not for an authorised entity', () => {
        expect(() => requireAuthorisedEntity(unrecognised)).toThrow(Forbidden)
        expect(() => requireAuthorisedEntity(unrecognised)).toThrow(
          expect.objectContaining({
            message: 'Authorization failed, requester is not an authorised DAL consumer',
            extensions: expect.objectContaining({
              code: 'FORBIDDEN',
              http: { status: 403 }
            })
          })
        )
      })
    })

    describe('when auth is disabled', () => {
      test('allows any request through', () => {
        expect(config.get('auth.disabled')).toBe(true)
        expect(() => requireAuthorisedEntity(unauthenticated)).not.toThrow()
        expect(() => requireAuthorisedEntity(unrecognised)).not.toThrow()
      })
    })
  })

  describe('checkAuthEntity', () => {
    test('allows a service name in the allow-list', () => {
      expect(() => checkAuthEntity('SINGLE_FRONT_DOOR', ['SINGLE_FRONT_DOOR'])).not.toThrow()
    })

    test('throws Unauthorized when the service name is not allowed', () => {
      expect(() => checkAuthEntity('unknown-unauthorised-service', ['SINGLE_FRONT_DOOR'])).toThrow(
        Unauthorized
      )
    })

    test('allows ADMIN regardless of the allow-list', () => {
      expect(() => checkAuthEntity('ADMIN', ['SOME_GROUP'])).not.toThrow()
    })
  })

  describe('checkServiceAccountAccess', () => {
    test('does not throw for a non-service-account caller', () => {
      expect(() => checkServiceAccountAccess(false, false, false)).not.toThrow()
    })

    test('does not throw when the field has serviceAccountPermitted: true', () => {
      expect(() => checkServiceAccountAccess(true, true, false)).not.toThrow()
    })

    test('does not throw for an ADMIN bypass, even with serviceAccountPermitted: false', () => {
      expect(() => checkServiceAccountAccess(true, false, true)).not.toThrow()
    })

    test('throws Unauthorized for a service account on a field with serviceAccountPermitted: false', () => {
      expect(() => checkServiceAccountAccess(true, false, false)).toThrow(Unauthorized)
    })
  })

  describe('checkUserAccess', () => {
    const internalAuthContext = { internalAuthHeader: 'user@defra.gov.uk' }
    const externalAuthContext = { externalAuthHeader: 'Bearer token' }
    const serviceAccountAuthContext = { serviceAccount: 'service-account@example.com' }

    test('does not throw when the field has no userType restriction', () => {
      expect(() => checkUserAccess(internalAuthContext, undefined)).not.toThrow()
      expect(() => checkUserAccess(externalAuthContext, [])).not.toThrow()
    })

    test('does not throw for any caller when userType allows ALL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['ALL'])).not.toThrow()
      expect(() => checkUserAccess(externalAuthContext, ['ALL'])).not.toThrow()
      expect(() => checkUserAccess(serviceAccountAuthContext, ['ALL'])).not.toThrow()
    })

    test('does not throw for an internal caller when userType allows INTERNAL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['INTERNAL'])).not.toThrow()
    })

    test('does not throw for an external caller when userType allows EXTERNAL', () => {
      expect(() => checkUserAccess(externalAuthContext, ['EXTERNAL'])).not.toThrow()
    })

    test('throws Unauthorized for an internal caller when userType only allows EXTERNAL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['EXTERNAL'])).toThrow(Unauthorized)
    })

    test('throws Unauthorized for an external caller when userType only allows INTERNAL', () => {
      expect(() => checkUserAccess(externalAuthContext, ['INTERNAL'])).toThrow(Unauthorized)
    })

    test('throws Unauthorized for a service account when the field has a userType restriction', () => {
      expect(() => checkUserAccess(serviceAccountAuthContext, ['INTERNAL'])).toThrow(Unauthorized)
    })
  })

  describe('authDirectiveTransformer', () => {
    const schema = buildSchema(`#graphql
    type Query {
      customer(crn: ID!): Customer
      gatedQueryFieldDefault: String @auth(consumers: [SINGLE_FRONT_DOOR])
      gatedQueryFieldInternalOnly: String @auth(consumers: [SINGLE_FRONT_DOOR], userType: [INTERNAL])
      open: String @auth(consumers: [ALL_CONSUMERS])
      unguarded: String
      unguardedNested: Nested
      guardedNested: Nested @auth(consumers: [SINGLE_FRONT_DOOR])
    }

    type Mutation {
      gatedMutationFieldDefault: String @auth(consumers: [SINGLE_FRONT_DOOR])
      unguardedMutation: String
    }

    type Nested {
      value: String
    }

    type Customer {
      """
      The unique identifier of the customer.
      """
      personId: ID!
      """
      The CRN (Customer Reference Number) of the customer.
      """
      crn: ID! @auth(consumers: [TEST])
    }

    enum DalConsumer {
      ALL_CONSUMERS
      TEST
      ADMIN
      SINGLE_FRONT_DOOR
    }

    enum UserAccessType {
      INTERNAL
      EXTERNAL
      ALL
    }

    directive @auth(consumers: [DalConsumer!]! = [TEST], userType: [UserAccessType!]) on FIELD_DEFINITION
  `)

    const originalConfig = { ...config }
    const configMockPath = {
      'auth.disabled': true
    }

    beforeEach(() => {
      vi.spyOn(config, 'get').mockImplementation((path) =>
        configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
      )
    })

    test('authDirectiveTransformer should not impact output schema', async () => {
      const transformedSchema = authDirectiveTransformer(schema)
      expect(findBreakingChanges(schema, transformedSchema)).toHaveLength(0)
    })

    describe('service account gating', () => {
      const sfdEntityId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
      const adminEntityId = config.get('auth.entities.ADMIN.entityId')
      const rootValue = {
        gatedQueryFieldDefault: 'a',
        gatedQueryFieldExplicitlyClosed: 'b',
        gatedMutationFieldDefault: 'c',
        gatedMutationFieldExplicitlyOpen: 'd',
        open: 'e',
        unguarded: 'f',
        unguardedNested: { value: 'g' },
        unguardedMutation: 'h',
        guardedNested: { value: 'i' }
      }

      const run = (fieldName, contextValue, { mutation = false } = {}) =>
        graphql({
          schema: authDirectiveTransformer(schema),
          source: mutation ? `mutation { ${fieldName} }` : `{ ${fieldName} }`,
          rootValue,
          contextValue
        })

      const serviceAccountContext = (entityId) => ({
        auth: {
          entityId,
          authName: entityId === adminEntityId ? 'ADMIN' : 'SINGLE_FRONT_DOOR',
          serviceName:
            entityId === adminEntityId
              ? 'admin'
              : entityId === sfdEntityId
                ? 'single-front-door'
                : 'unknown-unauthorised-service'
        },
        authContext: { serviceAccount: 'service-account@example.com' }
      })

      test('denies a caller with an unrecognised entity ID', async () => {
        const result = await run('gatedQueryFieldDefault', {
          auth: { entityId: 'unknown-app', serviceName: 'unknown-unauthorised-service' },
          authContext: {}
        })

        expect(result.errors?.[0]).toBeInstanceOf(GraphQLError)
        expect(result.errors[0].message).toEqual(
          'Authorization failed, requester is not able to access this part of the schema'
        )
        expect(result.data.gatedQueryFieldDefault).toBeNull()
      })

      test('returns permitted fields alongside errors for forbidden fields', async () => {
        const result = await run('open gatedQueryFieldDefault', {
          auth: {
            authName: 'unknown-unauthorised-service',
            serviceName: 'unknown-unauthorised-service'
          },
          authContext: {}
        })

        expect(result.data).toEqual({
          open: 'e',
          gatedQueryFieldDefault: null
        })

        expect(result.errors).toEqual([
          expect.objectContaining({
            message:
              'Authorization failed, requester is not able to access this part of the schema',
            path: ['gatedQueryFieldDefault'],
            extensions: {
              code: 'UNAUTHORIZED',
              http: { status: 401 }
            }
          })
        ])
      })

      test('denies an authorised caller access to a root field without @auth', async () => {
        const result = await run('unguarded', {
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: {}
        })

        expect(result.data.unguarded).toBeNull()
        expect(result.errors).toEqual([
          expect.objectContaining({
            message:
              'Authorization failed, requester is not able to access this part of the schema',
            path: ['unguarded'],
            extensions: { code: 'UNAUTHORIZED', http: { status: 401 } }
          })
        ])
      })

      test('denies access to fields nested under a root field without @auth', async () => {
        const result = await run('unguardedNested { value }', {
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: {}
        })

        expect(result.data.unguardedNested).toBeNull()
        expect(result.errors?.[0].path).toEqual(['unguardedNested'])
      })

      test('denies an authorised caller access to a mutation without @auth', async () => {
        const result = await run(
          'unguardedMutation',
          {
            auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
            authContext: {}
          },
          { mutation: true }
        )

        expect(result.data.unguardedMutation).toBeNull()
        expect(result.errors?.[0].message).toEqual(
          'Authorization failed, requester is not able to access this part of the schema'
        )
      })

      test('allows fields without @auth nested under a guarded root field', async () => {
        const result = await run('guardedNested { value }', {
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: {}
        })

        expect(result.errors).toBeUndefined()
        expect(result.data.guardedNested).toEqual({ value: 'i' })
      })

      test('allows any authorised consumer to access a field with @auth(consumers: [ALL_CONSUMERS])', async () => {
        const result = await run('open', {
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: {}
        })

        expect(result.errors).toBeUndefined()
        expect(result.data.open).toBe('e')
      })

      test('denies an unauthorised caller access to a field with @auth(consumers: [ALL_CONSUMERS])', async () => {
        const result = await run('open', {
          auth: { entityId: 'unknown-app', serviceName: 'unknown-unauthorised-service' },
          authContext: {}
        })

        expect(result.data.open).toBeNull()
        expect(result.errors?.[0].message).toEqual(
          'Authorization failed, requester is not able to access this part of the schema'
        )
      })

      test('allows a non-service-account caller with the required entity ID', async () => {
        const result = await run('gatedQueryFieldDefault', {
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: {}
        })
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldDefault).toBe('a')
      })

      test('allows a service account on a Query field ', async () => {
        const result = await run('gatedQueryFieldDefault', serviceAccountContext(sfdEntityId))
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldDefault).toBe('a')
      })

      test('denies a service account access to Mutations', async () => {
        const result = await run('gatedMutationFieldDefault', serviceAccountContext(sfdEntityId), {
          mutation: true
        })
        expect(result.errors?.[0]).toBeInstanceOf(GraphQLError)
        expect(result.errors[0].message).toMatch(/not available to service accounts/)
      })

      test('allows an ADMIN-group service account on a Mutation field', async () => {
        const result = await run(
          'gatedMutationFieldDefault',
          serviceAccountContext(adminEntityId),
          { mutation: true }
        )
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedMutationFieldDefault).toBe('c')
      })

      test('allows an ADMIN app service account on a Mutation field', async () => {
        const result = await run(
          'gatedMutationFieldDefault',
          serviceAccountContext(adminEntityId),
          { mutation: true }
        )
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedMutationFieldDefault).toBe('c')
      })
    })

    describe('user access gating', () => {
      const sfdEntityId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
      const adminEntityId = config.get('auth.entities.ADMIN.entityId')
      const rootValue = { gatedQueryFieldInternalOnly: 'a' }

      const run = (contextValue) =>
        graphql({
          schema: authDirectiveTransformer(schema),
          source: '{ gatedQueryFieldInternalOnly }',
          rootValue,
          contextValue
        })

      test('allows an internal caller', async () => {
        const result = await run({
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: { internalAuthHeader: 'user@defra.gov.uk' }
        })
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldInternalOnly).toBe('a')
      })

      test('denies an external caller', async () => {
        const result = await run({
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: { externalAuthHeader: 'Bearer token' }
        })
        expect(result.errors?.[0].message).toMatch(/not available to this user type/)
      })

      test('denies a service account', async () => {
        const result = await run({
          auth: {
            entityId: sfdEntityId,
            authName: 'SINGLE_FRONT_DOOR',
            serviceName: 'single-front-door'
          },
          authContext: { serviceAccount: 'service-account@example.com' }
        })
        expect(result.errors?.[0].message).toMatch(/not available to this user type/)
      })

      test('denies an ADMIN external caller', async () => {
        const result = await run({
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: { externalAuthHeader: 'Bearer token' }
        })
        expect(result.errors?.[0].message).toMatch(/not available to this user type/)
      })

      test('allows an ADMIN internal caller', async () => {
        const result = await run({
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: { internalAuthHeader: 'user@defra.gov.uk' }
        })
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldInternalOnly).toBe('a')
      })

      test('denies an ADMIN service account caller when an internal user is required', async () => {
        const result = await run({
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: { serviceAccount: 'service-account@example.com' }
        })
        expect(result.errors?.[0].message).toMatch(/not available to this user type/)
      })
    })

    describe('directive placement', () => {
      const directiveDefinitions = `
        enum DalConsumer {
          ALL_CONSUMERS
          TEST
          ADMIN
          SINGLE_FRONT_DOOR
        }

        enum UserAccessType {
          INTERNAL
          EXTERNAL
          ALL
        }

        directive @auth(consumers: [DalConsumer!]!, userType: [UserAccessType!]) on FIELD_DEFINITION
      `
      const deniedMessage =
        'Authorization failed, requester is not able to access this part of the schema'

      const asConsumer = (authName) => ({ auth: { authName }, authContext: {} })

      const run = (typeDefs, source, rootValue, contextValue) =>
        graphql({
          schema: authDirectiveTransformer(buildSchema(`${typeDefs}\n${directiveDefinitions}`)),
          source,
          rootValue,
          contextValue
        })

      describe('directive on a nested field but not the root field', () => {
        const typeDefs = `
          type Query {
            unguardedParent: Parent
          }

          type Parent {
            guarded: String @auth(consumers: [SINGLE_FRONT_DOOR])
            open: String @auth(consumers: [ALL_CONSUMERS])
          }
        `
        const rootValue = { unguardedParent: { guarded: 'a', open: 'b' } }

        test.each(['SINGLE_FRONT_DOOR', 'ADMIN'])(
          'denies %s the nested fields when the root field has no @auth',
          async (authName) => {
            const result = await run(
              typeDefs,
              '{ unguardedParent { guarded open } }',
              rootValue,
              asConsumer(authName)
            )

            expect(result.data.unguardedParent).toBeNull()
            expect(result.errors).toEqual([
              expect.objectContaining({ message: deniedMessage, path: ['unguardedParent'] })
            ])
          }
        )

        test('logs the missing root field directive', async () => {
          warn.mockClear()
          await run(
            typeDefs,
            '{ unguardedParent { guarded } }',
            rootValue,
            asConsumer('SINGLE_FRONT_DOOR')
          )

          expect(warn).toHaveBeenCalledWith(
            '@auth directive not found for root field Query.unguardedParent, access denied'
          )
        })
      })

      describe('ALL_CONSUMERS combined with a more restrictive directive', () => {
        const typeDefs = `
          type Query {
            openParent: Parent @auth(consumers: [ALL_CONSUMERS])
            restrictedParent: Child @auth(consumers: [SINGLE_FRONT_DOOR])
          }

          type Parent {
            restricted: String @auth(consumers: [SINGLE_FRONT_DOOR])
            unrestricted: String
          }

          type Child {
            open: String @auth(consumers: [ALL_CONSUMERS])
          }
        `
        const rootValue = {
          openParent: { restricted: 'a', unrestricted: 'b' },
          restrictedParent: { open: 'c' }
        }

        test('allows a consumer permitted by the restrictive child under an ALL_CONSUMERS parent', async () => {
          const result = await run(
            typeDefs,
            '{ openParent { restricted unrestricted } }',
            rootValue,
            asConsumer('SINGLE_FRONT_DOOR')
          )

          expect(result.errors).toBeUndefined()
          expect(result.data.openParent).toEqual({ restricted: 'a', unrestricted: 'b' })
        })

        test('denies a consumer not permitted by the restrictive child under an ALL_CONSUMERS parent', async () => {
          const result = await run(
            typeDefs,
            '{ openParent { restricted unrestricted } }',
            rootValue,
            asConsumer('TEST')
          )

          expect(result.data.openParent).toEqual({ restricted: null, unrestricted: 'b' })
          expect(result.errors).toEqual([
            expect.objectContaining({ message: deniedMessage, path: ['openParent', 'restricted'] })
          ])
        })

        test('allows a consumer permitted by the restrictive parent to an ALL_CONSUMERS child', async () => {
          const result = await run(
            typeDefs,
            '{ restrictedParent { open } }',
            rootValue,
            asConsumer('SINGLE_FRONT_DOOR')
          )

          expect(result.errors).toBeUndefined()
          expect(result.data.restrictedParent).toEqual({ open: 'c' })
        })

        test('does not widen a restrictive parent with an ALL_CONSUMERS child', async () => {
          const result = await run(
            typeDefs,
            '{ restrictedParent { open } }',
            rootValue,
            asConsumer('TEST')
          )

          expect(result.data.restrictedParent).toBeNull()
          expect(result.errors).toEqual([
            expect.objectContaining({ message: deniedMessage, path: ['restrictedParent'] })
          ])
        })
      })
    })
  })
})
