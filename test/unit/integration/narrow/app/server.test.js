import net from 'node:net'
import { setTimeout } from 'node:timers/promises'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../../../app/config.js'

const mockSendMetric = { sendMetric: vi.fn() }
const mockLogger = {
  logger: {
    debug: vi.fn(),
    info: vi.fn()
  }
}

vi.doMock('../../../../../app/logger/sendMetric.js', () => mockSendMetric)
vi.doMock('../../../../../app/logger/logger.js', () => mockLogger)

const timeout = 20
const buffer = 10
const socketTimeoutTest = (socket, reject) => {
  return async () => {
    try {
      await setTimeout(timeout + buffer)
      if (!socket.destroyed) {
        socket.destroy()
        reject(new Error('Socket was not closed after timeout'))
      }
    } catch (err) {
      reject(new Error('Unknown error!', err))
    }
  }
}

describe('Server config and startup', () => {
  let server
  let configMockPath
  beforeEach(async () => {
    configMockPath = {
      port: '3987',
      requestTimeoutMs: timeout,
      serviceVersion: '1.2.3'
    }
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
    )
    vi.resetModules()
    vi.doMock('../../../../../app/config.js', () => ({ config }))
    const { server: _server } = await import('../../../../../app/server.js')
    server = _server
    await server.start()
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await server.stop()
  })

  describe('Server Initialization', () => {
    test('should set timeout from env var', () => {
      expect(server.listener.timeout).toBe(timeout)
    })

    test('idle socket should be closed by timeout', () => {
      return new Promise((resolve, reject) => {
        const socket = net.connect({ port: config.get('port') })
        socket.on('connect', socketTimeoutTest(socket, reject))
        socket.on('close', resolve)
        socket.on('error', () => {
          throw new Error('Failed to obtain server connection')
        })
      })
    })

    test('should register routes', () => {
      const routes = server.table()
      const paths = routes.map((r) => r.path)
      expect(paths).toContain('/health')
    })
  })

  describe('dal-service-version response header', () => {
    test('is set on a successful response', async () => {
      const response = await server.inject({ method: 'GET', url: '/healthy' })
      expect(response.headers['x-dal-service-version']).toBe('1.2.3')
    })

    test('is set on a Boom (error) response', async () => {
      const response = await server.inject({ method: 'GET', url: '/does-not-exist' })
      expect(response.statusCode).toBe(404)
      expect(response.headers['x-dal-service-version']).toBe('1.2.3')
    })
  })

  describe('Middleware behavior', () => {
    test('onRequest adds traceId from x-cdp-request-id header', async () => {
      await server.inject({
        method: 'GET',
        url: '/healthy',
        headers: {
          'x-cdp-request-id': 'test-trace-id'
        }
      })

      expect(mockLogger.logger.debug).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          traceId: 'test-trace-id'
        })
      )
    })

    test('onRequest defines a traceId when x-cdp-request-id header is absent', async () => {
      await server.inject({ method: 'GET', url: '/healthy' })

      expect(mockLogger.logger.debug).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          traceId: expect.any(String)
        })
      )
    })

    test('response event logs and sends metrics (non-health path)', async () => {
      await server.inject({
        method: 'GET',
        url: '/non-health',
        headers: { 'x-cdp-request-id': 'test-trace-id' }
      })
      expect(mockLogger.logger.debug).toHaveBeenCalledWith(
        'FCP - Response log',
        expect.objectContaining({
          code: expect.any(String),
          traceId: expect.any(String)
        })
      )
      expect(mockLogger.logger.info).toHaveBeenCalled()
      expect(mockSendMetric.sendMetric).toHaveBeenCalledWith(
        'RequestTime',
        expect.any(Number),
        expect.any(String),
        expect.objectContaining({ code: expect.any(String) })
      )
    })

    test('response event logs the requesting service as tenant.id, when the request identifies one', async () => {
      server.ext('onRequest', (request, h) => {
        request.requestingService = 'Grants'
        return h.continue
      })

      await server.inject({ method: 'GET', url: '/non-health' })

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({ tenant: { id: 'Grants' } })
      )
    })

    test('response event logs the graphql operation and error codes, when the request had errors', async () => {
      // arrange
      server.ext('onRequest', (request, h) => {
        request.graphqlOperation = { type: 'mutation', operations: 'createBusiness' }
        request.graphqlErrorCodes = ['NOT FOUND', 'FORBIDDEN']
        return h.continue
      })

      // act
      await server.inject({ method: 'GET', url: '/non-health' })

      // assert
      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          graphql: {
            operationType: 'mutation',
            operations: 'createBusiness',
            reason: 'graphql errors: NOT FOUND, FORBIDDEN'
          }
        })
      )
    })

    test('response event logs the graphql operation without a reason, when the request had no errors', async () => {
      // arrange
      server.ext('onRequest', (request, h) => {
        request.graphqlOperation = { type: 'query', operations: 'business, customer' }
        return h.continue
      })

      // act
      await server.inject({ method: 'GET', url: '/non-health' })

      // assert
      const [, loggedPayload] = mockLogger.logger.info.mock.calls[0]
      expect(loggedPayload.graphql).toEqual({
        operationType: 'query',
        operations: 'business, customer'
      })
    })

    test('response event logs the graphql operation type without operations, when it calls none', async () => {
      // arrange
      server.ext('onRequest', (request, h) => {
        request.graphqlOperation = { type: 'query' }
        return h.continue
      })

      // act
      await server.inject({ method: 'GET', url: '/non-health' })

      // assert
      const [, loggedPayload] = mockLogger.logger.info.mock.calls[0]
      expect(loggedPayload.graphql).toEqual({ operationType: 'query' })
    })

    test('response event logs the graphql error codes without an operation, when the query failed to parse', async () => {
      // arrange
      server.ext('onRequest', (request, h) => {
        request.graphqlErrorCodes = ['GRAPHQL_PARSE_FAILED']
        return h.continue
      })

      // act
      await server.inject({ method: 'GET', url: '/non-health' })

      // assert
      const [, loggedPayload] = mockLogger.logger.info.mock.calls[0]
      expect(loggedPayload.graphql).toEqual({ reason: 'graphql errors: GRAPHQL_PARSE_FAILED' })
    })

    test('response event omits graphql when the request was not a graphql operation', async () => {
      // arrange / act
      await server.inject({ method: 'GET', url: '/non-health' })

      // assert
      const [, loggedPayload] = mockLogger.logger.info.mock.calls[0]
      expect(loggedPayload).not.toHaveProperty('graphql')
      expect(loggedPayload).not.toHaveProperty('reason')
    })

    test('response event omits tenant when the request has no requesting service', async () => {
      await server.inject({ method: 'GET', url: '/non-health' })

      const [, loggedPayload] = mockLogger.logger.info.mock.calls[0]
      expect(loggedPayload).not.toHaveProperty('tenant')
    })

    test('response event logs the presence of the email header without its value', async () => {
      await server.inject({
        method: 'GET',
        url: '/non-health',
        headers: { email: 'user@defra.gov.uk' }
      })

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          tenant: {
            message: JSON.stringify({
              hasEmail: true,
              hasServiceAccount: false,
              hasExternalAuth: false
            })
          }
        })
      )
    })

    test.each(['user', 'user@'])(
      'response event logs the presence of a malformed email header without its value',
      async (email) => {
        await server.inject({ method: 'GET', url: '/non-health', headers: { email } })

        expect(mockLogger.logger.info).toHaveBeenCalledWith(
          'FCP - Access log',
          expect.objectContaining({
            tenant: {
              message: JSON.stringify({
                hasEmail: true,
                hasServiceAccount: false,
                hasExternalAuth: false
              })
            }
          })
        )
      }
    )

    test('response event logs the presence of both email and service-account headers', async () => {
      await server.inject({
        method: 'GET',
        url: '/non-health',
        headers: {
          email: 'user@defra.gov.uk',
          'service-account': 'robot-account.dal@defra.gov.uk'
        }
      })

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          tenant: {
            message: JSON.stringify({
              hasEmail: true,
              hasServiceAccount: true,
              hasExternalAuth: false
            })
          }
        })
      )
    })

    test('response event logs the presence of the service-account header alongside tenant.id', async () => {
      server.ext('onRequest', (request, h) => {
        request.requestingService = 'Grants'
        return h.continue
      })

      await server.inject({
        method: 'GET',
        url: '/non-health',
        headers: { 'service-account': 'robot-account.dal@defra.gov.uk' }
      })

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          tenant: {
            id: 'Grants',
            message: JSON.stringify({
              hasEmail: false,
              hasServiceAccount: true,
              hasExternalAuth: false
            })
          }
        })
      )
    })

    test('response event logs the presence of the forwarded authorisation header', async () => {
      await server.inject({
        method: 'GET',
        url: '/non-health',
        headers: { 'x-forwarded-authorization': 'Bearer sensitive-token' }
      })

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({
          tenant: {
            message: JSON.stringify({
              hasEmail: false,
              hasServiceAccount: false,
              hasExternalAuth: true
            })
          }
        })
      )
    })

    test('response event skips metrics for health path', async () => {
      await server.inject({ method: 'GET', url: '/health' })
      expect(mockSendMetric.sendMetric).not.toHaveBeenCalled()
      expect(mockLogger.logger.info).not.toHaveBeenCalled()
    })

    test('response event does not log a negative requestTimeMs when the client aborted the response', () => {
      // @hapi/hapi leaves request.info.responded at its initial value of 0 when the
      // response is never fully written (e.g. the client disconnects mid-response).
      const abortedRequest = {
        path: '/non-health',
        traceId: 'test-trace-id',
        method: 'get',
        params: {},
        payload: null,
        body: null,
        headers: {},
        requestingService: undefined,
        info: { received: Date.now(), responded: 0, remoteAddress: '127.0.0.1' },
        response: { statusCode: 499, headers: {}, source: null }
      }

      server.events.emit('response', abortedRequest)

      expect(mockSendMetric.sendMetric).not.toHaveBeenCalled()
      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        'FCP - Access log',
        expect.objectContaining({ requestTimeMs: null })
      )
    })
  })
})
