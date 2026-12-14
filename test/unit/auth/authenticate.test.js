import { buildSchema, findBreakingChanges, graphql, GraphQLError } from 'graphql'
import jwt from 'jsonwebtoken'
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, test, vi } from 'vitest'
import { config } from '../../../app/config.js'
import { Forbidden, Unauthorized } from '../../../app/errors/graphql.js'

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
  iss: 'https://sts.windows.net/appid/',
  aio: 'aio',
  appid: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
  appidacr: '1',
  groups: [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')],
  idp: 'https://sts.windows.net/appid/',
  oid: 'oid',
  rh: 'rh',
  sub: 'sub',
  tid: 'tid',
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

      it('should return default auth details when request has no auth', async () => {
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
          expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123')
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

        test('omits timestamp claims from the log when they are absent from the token', async () => {
          const token = jwt.sign(tokenPayload, privateKey, {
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
              ver: tokenPayload.ver
            })
          })
        })
      })

      test('matches the azp claim when the appid is not available (i.e. a v2 token)', async () => {
        const entityId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(
          await getAuthorisedEntity(
            mockRequest(
              createConsumerToken({
                appid: undefined,
                groups: undefined,
                azp: entityId,
                ver: '2.0'
              })
            ),
            mockJWKSDataSource
          )
        ).toEqual({
          authenticated: true,
          entityId: config.get('auth.entities.SINGLE_FRONT_DOOR.entityId'),
          authName: 'SINGLE_FRONT_DOOR',
          serviceName: 'single-front-door'
        })
        expect(info).toHaveBeenCalledTimes(1)
        expect(JSON.parse(info.mock.calls[0][1].tenant.message)).toEqual({
          serviceName: 'single-front-door',
          aud: tokenPayload.aud,
          tid: tokenPayload.tid,
          azp: entityId,
          iat: expect.any(Number),
          exp: expect.any(Number),
          ver: '2.0'
        })
      })

      test('matches an authorised group when neither appid claim is an authorised entity', async () => {
        const entityId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(
          await getAuthorisedEntity(
            mockRequest(
              createConsumerToken({
                appid: 'unknown-app',
                groups: ['unrecognised-group', entityId]
              })
            ),
            mockJWKSDataSource
          )
        ).toEqual({
          authenticated: true,
          entityId,
          authName: 'SINGLE_FRONT_DOOR',
          serviceName: 'single-front-door'
        })
      })

      test('prefers the ADMIN group as the authorised entity, if available', async () => {
        const entityId = config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
        const admin = config.get('auth.entities.ADMIN.entityId')
        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(
          await getAuthorisedEntity(
            mockRequest(
              createConsumerToken({
                appid: 'unknown-app',
                groups: ['unrecognised-group', entityId, admin]
              })
            ),
            mockJWKSDataSource
          )
        ).toEqual({
          authenticated: true,
          entityId: admin,
          authName: 'ADMIN',
          serviceName: 'admin'
        })
      })

      test('returns authenticated but unrecognised auth details when no appid, azp or group is authorised', async () => {
        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(
          await getAuthorisedEntity(
            mockRequest(
              createConsumerToken({ appid: 'unknown-app', azp: 'unknown-azp', groups: ['x'] })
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
          appid: 'unknown-app',
          aud: tokenPayload.aud,
          tid: tokenPayload.tid,
          azp: 'unknown-azp',
          iat: expect.any(Number),
          exp: expect.any(Number),
          ver: tokenPayload.ver
        })
      })

      test('returns unauthorised auth details if token cannot be decoded', async () => {
        expect(await getAuthorisedEntity(mockRequest('WRONG'), mockJWKSDataSource)).toEqual({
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
        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123')
        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: { name: 'ERR_JWS_SIGNATURE_VERIFICATION_FAILED' },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
      })

      test.each([
        ['exp', 'sensitive-value', 'invalid'],
        ['nbf', Math.floor(Date.now() / 1000) + 3600, 'check_failed']
      ])('logs the claim and reason when validation of %s fails', async (claim, value, reason) => {
        const invalidToken = jwt.sign(
          JSON.stringify({ ...tokenPayload, [claim]: value }),
          privateKey,
          {
            algorithm: 'RS256',
            keyid: 'mock-key-id-123'
          }
        )

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(await getAuthorisedEntity(mockRequest(invalidToken), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: {
            name: 'ERR_JWT_CLAIM_VALIDATION_FAILED',
            message: `JWT claim validation failed: ${claim} (${reason})`
          },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
      })

      test('returns unauthorised auth details if the token has expired', async () => {
        const expiredToken = jwt.sign(tokenPayload, privateKey, {
          algorithm: 'RS256',
          expiresIn: -60,
          keyid: 'mock-key-id-123'
        })

        mockPublicKeyFunc.mockResolvedValue(publicKey)

        expect(await getAuthorisedEntity(mockRequest(expiredToken), mockJWKSDataSource)).toEqual({
          authenticated: false,
          failureReason: 'expired-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123')
        expect(warn).toHaveBeenCalledWith('#DAL - request authentication - token expired', {
          error: { name: 'ERR_JWT_EXPIRED' },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
      })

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

        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123')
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
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(mockPublicKeyFunc).toHaveBeenCalledWith('mock-key-id-123')
        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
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
        })
      })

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
          failureReason: 'invalid-token',
          entityId: 'no-entityId--token-verification-failed',
          serviceName: 'unknown-unauthorised-service'
        })

        expect(error).toHaveBeenCalledWith('#DAL - request authentication - Error verifying jwt', {
          error: { name: 'Error' },
          code: 'DAL_REQUEST_AUTHENTICATION_001',
          traceId: 'trace-id',
          request: requestInfo
        })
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

      it('allows a verified token for an authorised entity', () => {
        expect(() => requireAuthorisedEntity(authorised)).not.toThrow()
      })

      it.each([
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

      it.each([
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

      it('throws Forbidden (403) when the token is valid but not for an authorised entity', () => {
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
      it('allows any request through', () => {
        expect(config.get('auth.disabled')).toBe(true)
        expect(() => requireAuthorisedEntity(unauthenticated)).not.toThrow()
        expect(() => requireAuthorisedEntity(unrecognised)).not.toThrow()
      })
    })
  })

  describe('checkAuthEntity', () => {
    it('allows a service name in the allow-list', () => {
      expect(() => checkAuthEntity('SINGLE_FRONT_DOOR', ['SINGLE_FRONT_DOOR'])).not.toThrow()
    })

    it('throws Unauthorized when the service name is not allowed', () => {
      expect(() => checkAuthEntity('unknown-unauthorised-service', ['SINGLE_FRONT_DOOR'])).toThrow(
        Unauthorized
      )
    })

    it('allows ADMIN regardless of the allow-list', () => {
      expect(() => checkAuthEntity('ADMIN', ['SOME_GROUP'])).not.toThrow()
    })
  })

  describe('checkServiceAccountAccess', () => {
    it('does not throw for a non-service-account caller', () => {
      expect(() => checkServiceAccountAccess(false, false, false)).not.toThrow()
    })

    it('does not throw when the field has serviceAccountPermitted: true', () => {
      expect(() => checkServiceAccountAccess(true, true, false)).not.toThrow()
    })

    it('does not throw for an ADMIN bypass, even with serviceAccountPermitted: false', () => {
      expect(() => checkServiceAccountAccess(true, false, true)).not.toThrow()
    })

    it('throws Unauthorized for a service account on a field with serviceAccountPermitted: false', () => {
      expect(() => checkServiceAccountAccess(true, false, false)).toThrow(Unauthorized)
    })
  })

  describe('checkUserAccess', () => {
    const internalAuthContext = { internalAuthHeader: 'user@defra.gov.uk' }
    const externalAuthContext = { externalAuthHeader: 'Bearer token' }
    const serviceAccountAuthContext = { serviceAccount: 'service-account@example.com' }

    it('does not throw when the field has no userType restriction', () => {
      expect(() => checkUserAccess(internalAuthContext, undefined)).not.toThrow()
      expect(() => checkUserAccess(externalAuthContext, [])).not.toThrow()
    })

    it('does not throw for any caller when userType allows ALL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['ALL'])).not.toThrow()
      expect(() => checkUserAccess(externalAuthContext, ['ALL'])).not.toThrow()
      expect(() => checkUserAccess(serviceAccountAuthContext, ['ALL'])).not.toThrow()
    })

    it('does not throw for an internal caller when userType allows INTERNAL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['INTERNAL'])).not.toThrow()
    })

    it('does not throw for an external caller when userType allows EXTERNAL', () => {
      expect(() => checkUserAccess(externalAuthContext, ['EXTERNAL'])).not.toThrow()
    })

    it('throws Unauthorized for an internal caller when userType only allows EXTERNAL', () => {
      expect(() => checkUserAccess(internalAuthContext, ['EXTERNAL'])).toThrow(Unauthorized)
    })

    it('throws Unauthorized for an external caller when userType only allows INTERNAL', () => {
      expect(() => checkUserAccess(externalAuthContext, ['INTERNAL'])).toThrow(Unauthorized)
    })

    it('throws Unauthorized for a service account when the field has a userType restriction', () => {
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

    it('authDirectiveTransformer should not impact output schema', async () => {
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

      it('denies a caller with an unrecognised entity ID', async () => {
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

      it('returns permitted fields alongside errors for forbidden fields', async () => {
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

      it('denies an authorised caller access to a root field without @auth', async () => {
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

      it('denies access to fields nested under a root field without @auth', async () => {
        const result = await run('unguardedNested { value }', {
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: {}
        })

        expect(result.data.unguardedNested).toBeNull()
        expect(result.errors?.[0].path).toEqual(['unguardedNested'])
      })

      it('denies an authorised caller access to a mutation without @auth', async () => {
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

      it('allows fields without @auth nested under a guarded root field', async () => {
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

      it('allows any authorised consumer to access a field with @auth(consumers: [ALL_CONSUMERS])', async () => {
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

      it('denies an unauthorised caller access to a field with @auth(consumers: [ALL_CONSUMERS])', async () => {
        const result = await run('open', {
          auth: { entityId: 'unknown-app', serviceName: 'unknown-unauthorised-service' },
          authContext: {}
        })

        expect(result.data.open).toBeNull()
        expect(result.errors?.[0].message).toEqual(
          'Authorization failed, requester is not able to access this part of the schema'
        )
      })

      it('allows a non-service-account caller with the required entity ID', async () => {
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

      it('allows a service account on a Query field ', async () => {
        const result = await run('gatedQueryFieldDefault', serviceAccountContext(sfdEntityId))
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldDefault).toBe('a')
      })

      it('denies a service account access to Mutations', async () => {
        const result = await run('gatedMutationFieldDefault', serviceAccountContext(sfdEntityId), {
          mutation: true
        })
        expect(result.errors?.[0]).toBeInstanceOf(GraphQLError)
        expect(result.errors[0].message).toMatch(/not available to service accounts/)
      })

      it('allows an ADMIN-group service account on a Mutation field', async () => {
        const result = await run(
          'gatedMutationFieldDefault',
          serviceAccountContext(adminEntityId),
          { mutation: true }
        )
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedMutationFieldDefault).toBe('c')
      })

      it('allows an ADMIN app service account on a Mutation field', async () => {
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

      it('allows an internal caller', async () => {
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

      it('denies an external caller', async () => {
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

      it('denies a service account', async () => {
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

      it('denies an ADMIN external caller', async () => {
        const result = await run({
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: { externalAuthHeader: 'Bearer token' }
        })
        expect(result.errors?.[0].message).toMatch(/not available to this user type/)
      })

      it('allows an ADMIN internal caller', async () => {
        const result = await run({
          auth: { entityId: adminEntityId, authName: 'ADMIN', serviceName: 'admin' },
          authContext: { internalAuthHeader: 'user@defra.gov.uk' }
        })
        expect(result.errors).toBeUndefined()
        expect(result.data.gatedQueryFieldInternalOnly).toBe('a')
      })

      it('denies an ADMIN service account caller when an internal user is required', async () => {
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

        it.each(['SINGLE_FRONT_DOOR', 'ADMIN'])(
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

        it('logs the missing root field directive', async () => {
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

        it('allows a consumer permitted by the restrictive child under an ALL_CONSUMERS parent', async () => {
          const result = await run(
            typeDefs,
            '{ openParent { restricted unrestricted } }',
            rootValue,
            asConsumer('SINGLE_FRONT_DOOR')
          )

          expect(result.errors).toBeUndefined()
          expect(result.data.openParent).toEqual({ restricted: 'a', unrestricted: 'b' })
        })

        it('denies a consumer not permitted by the restrictive child under an ALL_CONSUMERS parent', async () => {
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

        it('allows a consumer permitted by the restrictive parent to an ALL_CONSUMERS child', async () => {
          const result = await run(
            typeDefs,
            '{ restrictedParent { open } }',
            rootValue,
            asConsumer('SINGLE_FRONT_DOOR')
          )

          expect(result.errors).toBeUndefined()
          expect(result.data.restrictedParent).toEqual({ open: 'c' })
        })

        it('does not widen a restrictive parent with an ALL_CONSUMERS child', async () => {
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
