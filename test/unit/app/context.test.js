import { generateKeyPairSync } from 'node:crypto'
import jwt from 'jsonwebtoken'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../app/config.js'
import { Forbidden, Unauthorized } from '../../../app/errors/graphql.js'
import { BusinessService } from '../../../app/services/BusinessService.js'
import { CustomerService } from '../../../app/services/CustomerService.js'

// A structurally valid JWT is enough here: with auth.disabled the Defra ID token is only
// decoded (jose's decodeJwt), never signature-verified, so the signing secret doesn't matter.
const validDefraIdToken = jwt.sign(
  { contactId: '9234567890', relationships: ['org-1:823456789'] },
  'test-secret'
)

// dummy app reg id token
const appRegToken = jwt.sign({ appid: 'test-appid' }, 'appid-secret')

const getAuthorisedEntityMock = vi.fn()
const requireAuthorisedEntityMock = vi.fn()
const PermissionsMock = vi.fn()
const RuralPaymentsBusinessMock = vi.fn()
const RuralPaymentsCustomerMock = vi.fn()
const MongoCustomerMock = vi.fn()
const MongoBusinessMock = vi.fn()
const JWKSMock = vi.fn()
const loggerChild = vi.fn()
const loggerMock = { child: loggerChild, info: vi.fn() }
const publishContextFailureAuditMock = vi.fn()
const defraIdGetPublicKeyMock = vi.fn()

vi.doMock('../../../app/auth/authenticate.js', () => ({
  getAuthorisedEntity: getAuthorisedEntityMock,
  requireAuthorisedEntity: requireAuthorisedEntityMock
}))
vi.doMock('../../../app/data-sources/static/permissions.js', () => ({
  Permissions: PermissionsMock
}))
vi.doMock('../../../app/data-sources/rural-payments/RuralPaymentsBusiness.js', () => ({
  RuralPaymentsBusiness: RuralPaymentsBusinessMock
}))
vi.doMock('../../../app/data-sources/rural-payments/RuralPaymentsCustomer.js', () => ({
  RuralPaymentsCustomer: RuralPaymentsCustomerMock
}))
vi.doMock('../../../app/data-sources/mongo/Business.js', () => ({
  MongoBusiness: MongoBusinessMock
}))
vi.doMock('../../../app/data-sources/mongo/Customer.js', () => ({
  MongoCustomer: MongoCustomerMock
}))
vi.doMock('../../../app/data-sources/JWKS.js', () => ({
  JWKS: JWKSMock
}))
vi.doMock('../../../app/data-sources/DefraIdJWKS.js', () => ({
  DefraIdJWKS: vi.fn(function () {
    return { getPublicKey: defraIdGetPublicKeyMock }
  })
}))
vi.doMock('../../../app/logger/logger.js', () => ({
  logger: loggerMock
}))
vi.doMock('../../../app/graphql/plugins/audit.js', () => ({
  publishContextFailureAudit: publishContextFailureAuditMock
}))
const { buildContext, context } = await import('../../../app/graphql/context.js')

describe('context', () => {
  beforeEach(() => {
    RuralPaymentsBusinessMock.mockImplementation(function () {
      return { isExternalRoute: () => false }
    })
  })

  test('should build context with correct properties', async () => {
    getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
    PermissionsMock.mockImplementation(function () {
      return { type: 'Permissions' }
    })
    JWKSMock.mockImplementation(function () {
      return {}
    })
    loggerChild.mockReturnValue({ log: vi.fn() })
    const request = {
      headers: {
        'x-forwarded-authorization': validDefraIdToken
      },
      traceId: 'trace-1'
    }

    const result = await context({ request })

    expect(getAuthorisedEntityMock).toHaveBeenCalledWith(request, JWKSMock())
    expect(loggerMock.child).toHaveBeenCalledWith({
      traceId: 'trace-1',
      tenant: { id: undefined }
    })
    expect(result.auth).toEqual({ user: 'test-user' })
    expect(result.request).toBe(request)
    expect(result.requestLogger).toBeDefined()
    expect(result.auditTrail).toBeDefined()

    expect(result.defraIdContext.crn).toBeInstanceOf(Function)
    expect(result.defraIdContext.orgId).toBeInstanceOf(Function)
    expect(result.dataSources.permissions.type).toBe('Permissions')
    expect(result.dataSources.ruralPaymentsBusiness).toBeDefined()
    expect(result.dataSources.ruralPaymentsCustomer).toEqual({})
    expect(result.dataSources.mongoBusiness).toEqual({})
    expect(result.dataSources.mongoCustomer).toEqual({})
    expect(result.dataSources.serviceAccount.ruralPaymentsBusiness).toBeNull()
    expect(result.services.customer).toBeInstanceOf(CustomerService)
    expect(result.services.business).toBeInstanceOf(BusinessService)
  })

  test('binds the requesting service onto the request logger and the request itself, when one is identified', async () => {
    getAuthorisedEntityMock.mockResolvedValue({
      user: 'test-user',
      entityId: 'grants-id',
      serviceName: 'Grants'
    })
    PermissionsMock.mockImplementation(function () {
      return { type: 'Permissions' }
    })
    JWKSMock.mockImplementation(function () {
      return {}
    })
    loggerChild.mockReturnValue({ log: vi.fn() })
    const request = {
      headers: { 'x-forwarded-authorization': validDefraIdToken },
      traceId: 'trace-1'
    }

    await context({ request })

    expect(loggerMock.child).toHaveBeenCalledWith({
      traceId: 'trace-1',
      tenant: { id: 'Grants' }
    })
    expect(request.requestingService).toBe('Grants')
  })

  test('binds a null tenant when no service name is identified', async () => {
    getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user', serviceName: null })
    PermissionsMock.mockImplementation(function () {
      return { type: 'Permissions' }
    })
    JWKSMock.mockImplementation(function () {
      return {}
    })
    loggerChild.mockReturnValue({ log: vi.fn() })
    const request = {
      headers: { 'x-forwarded-authorization': validDefraIdToken },
      traceId: 'trace-1'
    }

    await context({ request })

    expect(loggerMock.child).toHaveBeenCalledWith({
      traceId: 'trace-1',
      tenant: { id: null }
    })
    expect(request.requestingService).toBeNull()
  })

  describe('serviceAccount', () => {
    test('constructs a service-account RuralPaymentsBusiness instance, calling upstream as the configured DAL service account, when the standard instance is on the external route', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      loggerChild.mockReturnValue({ log: vi.fn() })
      const configGetSpy = vi.spyOn(config, 'get').mockImplementation((path) => {
        if (path === 'kits.dalServiceAccountEmail') return 'dal-service-account@example.com'
        // Decode-only mode, so the Defra ID token below is accepted without a real JWKS lookup.
        if (path === 'auth.disabled') return true
        return undefined
      })
      RuralPaymentsBusinessMock.mockImplementationOnce(function () {
        return { isExternalRoute: () => true }
      })
      RuralPaymentsBusinessMock.mockImplementationOnce(function () {
        return { marker: 'service-account-instance' }
      })
      const request = { headers: { 'x-forwarded-authorization': validDefraIdToken } }

      const result = await context({ request })

      expect(RuralPaymentsBusinessMock).toHaveBeenCalledTimes(2)
      expect(RuralPaymentsBusinessMock).toHaveBeenNthCalledWith(
        1,
        { logger: expect.anything() },
        expect.objectContaining({
          request,
          upstreamAuth: {
            gatewayRoute: 'external',
            authType: 'external',
            authorization: validDefraIdToken
          }
        })
      )
      expect(RuralPaymentsBusinessMock).toHaveBeenNthCalledWith(
        2,
        { logger: expect.anything() },
        expect.objectContaining({
          // The request is passed through unchanged; no service-account header is injected
          request,
          upstreamAuth: {
            gatewayRoute: 'internal',
            authType: 'dal-service-account',
            email: 'dal-service-account@example.com'
          }
        })
      )
      expect(request.headers).toEqual({ 'x-forwarded-authorization': validDefraIdToken })
      expect(result.dataSources.serviceAccount.ruralPaymentsBusiness).toEqual({
        marker: 'service-account-instance'
      })

      configGetSpy.mockRestore()
    })

    test('does not construct a service-account data source when the standard instance is not on the external route', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      loggerChild.mockReturnValue({ log: vi.fn() })
      RuralPaymentsBusinessMock.mockImplementationOnce(function () {
        return { isExternalRoute: () => false }
      })
      const request = { headers: { email: 'user@example.com' } }

      const result = await context({ request })

      expect(RuralPaymentsBusinessMock).toHaveBeenCalledTimes(1)
      expect(result.dataSources.serviceAccount.ruralPaymentsBusiness).toBeNull()
    })
  })

  describe('auditTrail', () => {
    test('exposes a fresh, independent audit trail on every call', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = { headers: { email: 'user@example.com' } }

      const first = await context({ request })
      const second = await context({ request })

      expect(first.auditTrail.recordEntity).toBeInstanceOf(Function)
      expect(first.auditTrail.recordAccount).toBeInstanceOf(Function)
      expect(first.auditTrail.getForRoot).toBeInstanceOf(Function)
      expect(first.auditTrail).not.toBe(second.auditTrail)

      first.auditTrail.recordAccount({ path: { key: 'business', prev: undefined } }, 'frn', '123')
      expect(first.auditTrail.getForRoot('business').accounts).toEqual({ frn: '123' })
      expect(second.auditTrail.getForRoot('business').accounts).toBeUndefined()
    })
    test('passes the authContext to the audit trail to allow service account to be captured', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = { headers: { 'service-account': 'service@example.com' } }

      const ctx = await context({ request })

      expect(ctx.auditTrail.serviceAccount()).toBe('service@example.com')
    })
  })

  describe('hitachiPayments', () => {
    test('Audit requesterId is the internal user email from the end-user auth context', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = {
        headers: {
          email: 'email@example.com'
        }
      }

      const result = await context({ request })
      expect(result.dataSources.hitachiPayments.audit.requesterId).toBe('email@example.com')
    })

    test('Audit requesterId is undefined when the end user is not an internal user', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = {
        headers: { 'x-forwarded-authorization': validDefraIdToken }
      }

      const result = await context({ request })
      expect(result.dataSources.hitachiPayments.audit.requesterId).toBeUndefined()
    })

    test('Audit correlationId is extracted from request traceId', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = {
        headers: { 'x-forwarded-authorization': validDefraIdToken },
        traceId: '111-222-333'
      }

      const result = await context({ request })
      expect(result.dataSources.hitachiPayments.audit.correlationId).toBe('111-222-333')
    })

    test('Audit correlationId is undefined if no request traceId is found', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = {
        headers: { 'x-forwarded-authorization': validDefraIdToken }
      }

      const result = await context({ request })
      expect(result.dataSources.hitachiPayments.audit.correlationId).toBeUndefined()
    })

    test('Audit requestedSystem is extracted from the resolved entity ID', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user', entityId: 'test-appid' })
      const request = {
        headers: {
          authorization: `Bearer ${appRegToken}`,
          'x-forwarded-authorization': validDefraIdToken
        },
        traceId: '111-222-333'
      }

      const result = await context({ request })

      expect(result.dataSources.hitachiPayments.audit.requestedSystem).toBe('test-appid')
    })

    test('Audit requestedSystem defaults to the auth-disabled entity ID', async () => {
      getAuthorisedEntityMock.mockResolvedValue({
        user: 'test-user',
        entityId: 'auth-disabled-no-entityId'
      })
      const request = {
        headers: { 'x-forwarded-authorization': validDefraIdToken },
        traceId: '111-222-333'
      }

      const result = await context({ request })

      expect(result.dataSources.hitachiPayments.audit.requestedSystem).toBe(
        'auth-disabled-no-entityId'
      )
    })

    test('Audit requestedSystem is undefined if no entity ID is returned', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user' })
      const request = {
        headers: { 'x-forwarded-authorization': validDefraIdToken },
        traceId: '111-222-333'
      }

      const result = await context({ request })
      expect(result.dataSources.hitachiPayments.audit.requestedSystem).toBeUndefined()
    })
  })

  describe('authorised consumer gate', () => {
    const requestLogger = { warn: vi.fn(), error: vi.fn() }
    const auth = { authenticated: false, serviceName: 'unknown-unauthorised-service' }

    beforeEach(() => {
      vi.clearAllMocks()
      JWKSMock.mockImplementation(function () {
        return {}
      })
      loggerChild.mockReturnValue(requestLogger)
      getAuthorisedEntityMock.mockResolvedValue(auth)
    })

    test('checks the resolved auth details before building the rest of the context', async () => {
      const request = { headers: {}, traceId: 'trace-1' }

      const result = await context({ request })

      expect(requireAuthorisedEntityMock).toHaveBeenCalledExactlyOnceWith(auth)
      expect(result.deferredAuthError).toBeUndefined()
    })

    const gateErrors = [
      ['Unauthorized', new Unauthorized('a valid authorization token is required')],
      ['Forbidden', new Forbidden('requester is not an authorised DAL consumer')]
    ]

    describe('when the dashboard is disabled', () => {
      let originalDashboardEnabledValue
      beforeEach(() => {
        originalDashboardEnabledValue = config.get('graphqlDashboardEnabled')
        config.set('graphqlDashboardEnabled', false)
      })
      afterEach(() => {
        config.set('graphqlDashboardEnabled', originalDashboardEnabledValue)
      })

      test.each(gateErrors)(
        'rejects with %s, without building data sources, and logs with the calling service',
        async (_name, error) => {
          requireAuthorisedEntityMock.mockImplementationOnce(() => {
            throw error
          })
          const request = { headers: {}, traceId: 'trace-2' }

          await expect(context({ request })).rejects.toBe(error)

          expect(request.requestingService).toBe('unknown-unauthorised-service')
          expect(PermissionsMock).not.toHaveBeenCalled()
          expect(RuralPaymentsBusinessMock).not.toHaveBeenCalled()
          expect(RuralPaymentsCustomerMock).not.toHaveBeenCalled()
          expect(loggerMock.child).toHaveBeenCalledExactlyOnceWith({
            traceId: 'trace-2',
            tenant: { id: 'unknown-unauthorised-service' }
          })
          expect(requestLogger.warn).toHaveBeenCalledOnce()
          expect(publishContextFailureAuditMock).toHaveBeenCalledExactlyOnceWith({
            request,
            auth,
            authContext: undefined,
            error,
            requestLogger
          })
        }
      )
    })

    describe('when the dashboard is enabled', () => {
      let originalDashboardEnabledValue
      beforeEach(() => {
        originalDashboardEnabledValue = config.get('graphqlDashboardEnabled')
        config.set('graphqlDashboardEnabled', true)
      })
      afterEach(() => {
        config.set('graphqlDashboardEnabled', originalDashboardEnabledValue)
      })

      test.each(gateErrors)(
        'defers the %s error (to the anonymous-introspection plugin) and builds the context',
        async (_name, error) => {
          requireAuthorisedEntityMock.mockImplementationOnce(() => {
            throw error
          })
          const request = { headers: {}, traceId: 'trace-3' }

          const result = await context({ request })

          expect(result.deferredAuthError).toBe(error)
          expect(result.auth).toBe(auth)
          expect(result.dataSources).toBeDefined()
          expect(requestLogger.warn).not.toHaveBeenCalled()
          // not a context failure: the audit plugin audits this request
          expect(publishContextFailureAuditMock).not.toHaveBeenCalled()
        }
      )
    })

    test('buildContext skips the gate when enforceAuth is false', async () => {
      requireAuthorisedEntityMock.mockImplementationOnce(() => {
        throw new Unauthorized('should not be called')
      })

      const result = await buildContext({ headers: {} }, { enforceAuth: false })

      expect(requireAuthorisedEntityMock).not.toHaveBeenCalled()
      expect(result.auth).toBe(auth)
      requireAuthorisedEntityMock.mockReset()
    })
  })

  describe('consumer service account authorisation', () => {
    const landGrantsServiceAccountEmail = config.get(
      'auth.entities.LAND_GRANTS_API.serviceAccountEmail'
    )
    const adminServiceAccountEmail = config.get('auth.entities.ADMIN.serviceAccountEmail')
    const requestLogger = { warn: vi.fn(), error: vi.fn() }

    let originalAuthDisabledValue

    beforeEach(() => {
      vi.clearAllMocks()
      loggerChild.mockReturnValue(requestLogger)

      originalAuthDisabledValue = config.get('auth.disabled')
      config.set('auth.disabled', false)
    })

    afterEach(() => {
      config.set('auth.disabled', originalAuthDisabledValue)
    })

    const mockAuthorisedConsumer = (authName) => {
      const { entityId, serviceName } = config.get(`auth.entities.${authName}`)

      const auth = {
        authenticated: true,
        entityId,
        authName,
        serviceName
      }

      getAuthorisedEntityMock.mockResolvedValue(auth)

      return auth
    }

    test.each([
      ['LAND_GRANTS_API', landGrantsServiceAccountEmail],
      ['ADMIN', adminServiceAccountEmail]
    ])(
      'permits %s to use its configured service account',
      async (authName, serviceAccountEmail) => {
        expect(serviceAccountEmail).toBeTruthy()
        mockAuthorisedConsumer(authName)

        const request = { headers: { 'service-account': serviceAccountEmail } }

        const result = await context({ request })

        expect(result.authContext.serviceAccount).toBe(serviceAccountEmail)
      }
    )

    test.each([
      ['CONSOLIDATED_VIEW', landGrantsServiceAccountEmail],
      ['SINGLE_FRONT_DOOR', landGrantsServiceAccountEmail],
      ['LAND_GRANTS_API', adminServiceAccountEmail],
      ['ADMIN', landGrantsServiceAccountEmail]
    ])(
      'rejects %s when using an unauthorised service account',
      async (authName, serviceAccountEmail) => {
        const auth = mockAuthorisedConsumer(authName)
        const request = { headers: { 'service-account': serviceAccountEmail } }

        await expect(context({ request })).rejects.toBeInstanceOf(Forbidden)

        expect(RuralPaymentsBusinessMock).not.toHaveBeenCalled()
        expect(publishContextFailureAuditMock).toHaveBeenCalledExactlyOnceWith({
          request,
          auth,
          authContext: expect.objectContaining({ serviceAccount: serviceAccountEmail }),
          error: expect.any(Forbidden),
          requestLogger
        })
      }
    )

    test('permits a consumer without a service account to make an internal user request', async () => {
      mockAuthorisedConsumer('CONSOLIDATED_VIEW')

      const request = { headers: { email: 'user@example.com' } }

      const result = await context({ request })

      expect(result.authContext.internalAuthHeader).toBe('user@example.com')
    })

    test('permits a mapped dummy Defra ID request to use the DAL service account', async () => {
      mockAuthorisedConsumer('LAND_GRANTS_API')
      const dalServiceAccountEmail = config.get('kits.dalServiceAccountEmail')
      expect(dalServiceAccountEmail).toBeTruthy()

      const request = {
        headers: { 'service-account': dalServiceAccountEmail },
        app: { mappedDefraId: { dummyCrn: '9000000001', sbis: new Set(['800000001']) } }
      }

      const result = await context({ request })

      expect(result.authContext.serviceAccount).toBe(dalServiceAccountEmail)
    })

    test('rejects the DAL service account when the request is not a mapped dummy Defra ID request', async () => {
      mockAuthorisedConsumer('LAND_GRANTS_API')

      const request = { headers: { 'service-account': config.get('kits.dalServiceAccountEmail') } }

      await expect(context({ request })).rejects.toBeInstanceOf(Forbidden)
    })

    test('rejects another service account on a mapped dummy Defra ID request', async () => {
      mockAuthorisedConsumer('LAND_GRANTS_API')

      const request = {
        headers: { 'service-account': 'other-service-account@example.com' },
        app: { mappedDefraId: { dummyCrn: '9000000001', sbis: new Set(['800000001']) } }
      }

      await expect(context({ request })).rejects.toBeInstanceOf(Forbidden)
    })

    test('permits an external user, whose internal-only fields are fetched as the DAL service account', async () => {
      mockAuthorisedConsumer('LAND_GRANTS_API')
      // Auth is enabled here, so the Defra ID token is verified for real: sign it with RS256 and
      // have the mocked JWKS return the matching public key
      const defraIdKeyPair = generateKeyPairSync('rsa', { modulusLength: 2048 })
      defraIdGetPublicKeyMock.mockResolvedValue(defraIdKeyPair.publicKey)
      RuralPaymentsBusinessMock.mockImplementationOnce(function () {
        return { isExternalRoute: () => true }
      })
      RuralPaymentsBusinessMock.mockImplementationOnce(function () {
        return { marker: 'service-account-instance' }
      })
      const defraIdToken = jwt.sign(
        { contactId: '9234567890', relationships: ['org-1:823456789'] },
        defraIdKeyPair.privateKey,
        {
          algorithm: 'RS256',
          issuer: config.get('defraId.issuer'),
          audience: 'test-audience',
          expiresIn: '5m'
        }
      )
      const request = { headers: { 'x-forwarded-authorization': defraIdToken } }

      const result = await context({ request })

      // The end user is the Defra ID user; no service account was supplied by the consumer
      expect(result.authContext).toEqual({
        internalAuthHeader: undefined,
        externalAuthHeader: defraIdToken,
        serviceAccount: undefined
      })
      expect(result.defraIdContext.crn()).toBe('9234567890')
      expect(RuralPaymentsBusinessMock).toHaveBeenNthCalledWith(
        2,
        { logger: requestLogger },
        expect.objectContaining({
          upstreamAuth: {
            gatewayRoute: 'internal',
            authType: 'dal-service-account',
            email: config.get('kits.dalServiceAccountEmail')
          }
        })
      )
      expect(result.dataSources.serviceAccount.ruralPaymentsBusiness).toEqual({
        marker: 'service-account-instance'
      })
      expect(publishContextFailureAuditMock).not.toHaveBeenCalled()
    })

    test('does not restrict service account usage when auth is disabled', async () => {
      config.set('auth.disabled', true)
      mockAuthorisedConsumer('CONSOLIDATED_VIEW')

      const request = { headers: { 'service-account': landGrantsServiceAccountEmail } }

      const result = await context({ request })

      expect(result.authContext.serviceAccount).toBe(landGrantsServiceAccountEmail)
    })
  })

  describe('when the context cannot be created', () => {
    const requestLogger = { warn: vi.fn(), error: vi.fn() }

    beforeEach(() => {
      vi.clearAllMocks()
      JWKSMock.mockImplementation(function () {
        return {}
      })
      loggerChild.mockReturnValue(requestLogger)
    })

    test('logs an undecodable Defra ID token with the trace id and calling service, then rethrows', async () => {
      getAuthorisedEntityMock.mockResolvedValue({ user: 'test-user', serviceName: 'Grants' })
      const request = {
        headers: { 'x-forwarded-authorization': 'not-a-jwt' },
        traceId: 'trace-1'
      }

      await expect(context({ request })).rejects.toThrow('Defra ID token could not be decoded')

      expect(loggerMock.child).toHaveBeenLastCalledWith({
        traceId: 'trace-1',
        tenant: { id: 'Grants' }
      })
      expect(requestLogger.warn).toHaveBeenCalledExactlyOnceWith(
        '#DAL - GraphQL error (UNAUTHORIZED)',
        {
          code: 'DAL_GRAPHQL_ERROR_001',
          error: {
            name: 'UNAUTHORIZED',
            message: 'Defra ID token could not be decoded',
            stack: undefined
          }
        }
      )
      expect(publishContextFailureAuditMock).toHaveBeenCalledExactlyOnceWith({
        request,
        auth: { user: 'test-user', serviceName: 'Grants' },
        authContext: expect.objectContaining({ externalAuthHeader: 'not-a-jwt' }),
        error: expect.objectContaining({ message: 'Defra ID token could not be decoded' }),
        requestLogger
      })
    })

    test('audits an invalid end-user header failure with the auth details but no end-user context', async () => {
      const auth = { serviceName: 'Grants' }
      getAuthorisedEntityMock.mockResolvedValue(auth)
      const request = {
        headers: { email: 'a@example.com', 'service-account': 'b@example.com' },
        traceId: 'trace-4'
      }

      await expect(context({ request })).rejects.toThrow(
        'Only one of email, service-account, x-forwarded-authorization headers may be supplied'
      )

      expect(publishContextFailureAuditMock).toHaveBeenCalledExactlyOnceWith({
        request,
        auth,
        authContext: undefined,
        error: expect.objectContaining({
          extensions: expect.objectContaining({ code: 'UNAUTHORIZED' })
        }),
        requestLogger
      })
    })

    test('waits for the audit to be published before rethrowing', async () => {
      const authError = new Unauthorized('token failed verification')
      getAuthorisedEntityMock.mockRejectedValue(authError)
      let published = false
      publishContextFailureAuditMock.mockImplementationOnce(async () => {
        await new Promise((resolve) => setImmediate(resolve))
        published = true
      })

      await expect(context({ request: { headers: {}, traceId: 'trace-5' } })).rejects.toBe(
        authError
      )

      expect(published).toBe(true)
    })

    test('logs the error with just the trace id when authentication fails', async () => {
      const authError = new Unauthorized('token failed verification')
      getAuthorisedEntityMock.mockRejectedValue(authError)
      const request = { headers: {}, traceId: 'trace-2' }

      await expect(context({ request })).rejects.toBe(authError)

      expect(loggerMock.child).toHaveBeenCalledExactlyOnceWith({ traceId: 'trace-2' })
      expect(requestLogger.warn).toHaveBeenCalledWith('#DAL - GraphQL error (UNAUTHORIZED)', {
        code: 'DAL_GRAPHQL_ERROR_001',
        error: { name: 'UNAUTHORIZED', message: 'token failed verification', stack: undefined }
      })
      expect(publishContextFailureAuditMock).toHaveBeenCalledExactlyOnceWith({
        request,
        auth: undefined,
        authContext: undefined,
        error: authError,
        requestLogger
      })
    })
  })
})
