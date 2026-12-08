import StatusCodes from 'http-status-codes'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { cdpSchemaTranslator } from '../../../app/logger/winstonFormatters.js'

// Mock the logger
const mockLogger = {
  error: vi.fn(),
  info: vi.fn(),
  debug: vi.fn()
}

// Mock sendMetric
const mockSendMetric = { sendMetric: vi.fn() }
vi.doMock('../../../app/logger/sendMetric.js', () => mockSendMetric)

const { BaseRESTDataSource, SENSITIVE_PATH_SEGMENTS } =
  await import('../../../app/data-sources/BaseRESTDataSource.js')

describe('BaseRESTDataSource', () => {
  let dataSource

  beforeEach(() => {
    dataSource = new BaseRESTDataSource(
      {},
      { name: 'Test DataSource', code: 'TEST_001', gatewayType: 'test-gateway' }
    )
    dataSource.logger = mockLogger
  })

  describe('addAuthentication', () => {
    test('should be callable with default implementation', () => {
      const mockRequest = { headers: {} }

      // Should not throw and should not modify request
      expect(() => dataSource.addAuthentication(mockRequest)).not.toThrow()
      expect(mockRequest.headers).toEqual({})
    })
  })

  describe('sensitive URL path segments', () => {
    const path = 'person/sensitive-value/validateEmail'
    const url = `https://api.example.com/${path}`
    const maskedPath = '/person/****/validateEmail'
    const maskedUrl = `https://api.example.com${maskedPath}`

    beforeEach(() => {
      dataSource.baseURL = 'https://api.example.com/'
    })

    test.each([200, 503])(
      'masks sensitive URL segments in request and response logs for status %s',
      async (status) => {
        const fetchSpy = vi.spyOn(dataSource.httpCache, 'fetch').mockResolvedValue({
          response: new Response(JSON.stringify({ data: 'test' }), {
            status,
            headers: { 'Content-Type': 'application/json' }
          })
        })

        const result = dataSource.get(path, {
          [SENSITIVE_PATH_SEGMENTS]: [-2]
        })

        if (status === 200) {
          await expect(result).resolves.toEqual({ data: 'test' })
        } else {
          await expect(result).rejects.toThrow()
        }

        expect(fetchSpy.mock.calls[0][0].toString()).toBe(url)

        const expectedLogs = [
          [mockLogger.debug, '#datasource - Test DataSource - request'],
          ...(status === 200
            ? [
                [mockLogger.info, '#datasource - Test DataSource - response'],
                [mockLogger.debug, '#datasource - Test DataSource - response detail']
              ]
            : [[mockLogger.error, '#datasource - Test DataSource - request error']])
        ]

        for (const [log, message] of expectedLogs) {
          expect(log).toHaveBeenCalledWith(
            message,
            expect.objectContaining({
              request: expect.objectContaining({
                url,
                sensitivePathSegments: [-2]
              })
            })
          )

          const [, metadata] = log.mock.calls.find(([loggedMessage]) => loggedMessage === message)
          const formatted = cdpSchemaTranslator().transform({ message, ...metadata })

          expect(formatted.url).toEqual({
            full: maskedUrl,
            path: maskedPath
          })
          expect(formatted.event.reference).toBe(maskedPath)
        }
      }
    )
  })

  describe('invalid JSON responses', () => {
    test('does not log sensitive values from JSON parsing errors', async () => {
      const sensitiveValue = 'a@b.test'

      dataSource.baseURL = 'https://api.example.com/'

      vi.spyOn(dataSource.httpCache, 'fetch').mockResolvedValue({
        response: new Response(sensitiveValue, {
          status: 200,
          headers: { 'Content-Type': 'application/json' }
        })
      })

      const thrown = await dataSource.get('test').catch((error) => error)

      expect(thrown).toBeInstanceOf(SyntaxError)
      expect(thrown.message).toContain(sensitiveValue)

      const [message, metadata] = mockLogger.error.mock.calls[0]

      expect(metadata.error).toEqual({
        name: 'SyntaxError',
        message: 'Invalid JSON response from upstream service',
        stack: thrown.stack.replace(
          `SyntaxError: ${thrown.message}`,
          'SyntaxError: Invalid JSON response from upstream service'
        )
      })

      const formatted = cdpSchemaTranslator().transform({ message, ...metadata })

      expect(formatted.error.type).toBe('SyntaxError')
      expect(formatted.error.message).toBe('Invalid JSON response from upstream service')
      expect(formatted.error.stack_trace).toContain('\n    at ')
      expect(JSON.stringify(formatted)).not.toContain(sensitiveValue)

      expect(thrown.message).toContain(sensitiveValue)
      expect(thrown.stack).toContain(sensitiveValue)
    })
  })

  describe('fetchUnparsed', () => {
    beforeEach(() => {
      dataSource.baseURL = 'https://api.example.com/'
    })

    test('should return the response with its body unread, without using the cache', async () => {
      const response = new Response('{"features":[]}', {
        status: 200,
        headers: { 'content-type': 'application/json' }
      })
      dataSource.httpCache.httpFetch = vi.fn(async () => response)
      const cacheFetch = vi.spyOn(dataSource.httpCache, 'fetch')
      const addAuthentication = vi.spyOn(dataSource, 'addAuthentication')

      const result = await dataSource.fetchUnparsed('things/1', { params: { a: '1', b: '2' } })

      expect(result).toEqual({ response })
      expect(response.bodyUsed).toBe(false)
      expect(dataSource.httpCache.httpFetch).toHaveBeenCalledWith(
        'https://api.example.com/things/1?a=1&b=2',
        expect.objectContaining({ method: 'GET' })
      )
      expect(addAuthentication).toHaveBeenCalled()
      expect(cacheFetch).not.toHaveBeenCalled()
      expect(mockLogger.info).toHaveBeenCalledWith(
        '#datasource - Test DataSource - response',
        expect.objectContaining({ response: expect.objectContaining({ status: 200 }) })
      )
    })

    test('should read the body of an error response and throw', async () => {
      dataSource.httpCache.httpFetch = vi.fn(
        async () =>
          new Response('{"message":"nope"}', {
            status: 404,
            headers: { 'content-type': 'application/json' }
          })
      )

      await expect(dataSource.fetchUnparsed('things/1')).rejects.toMatchObject({
        extensions: {
          http: { status: 404 },
          response: expect.objectContaining({ status: 404, body: { message: 'nope' } })
        }
      })
      expect(mockLogger.error).toHaveBeenCalledWith(
        '#datasource - Test DataSource - request error',
        expect.anything()
      )
    })
  })

  describe('trace', () => {
    const url = new URL('https://api.example.com/test')
    const request = { id: '123', method: 'get', headers: {} }

    test('should log and send request time metric for successful responses', async () => {
      const mockResult = {
        response: { status: 200, headers: new Headers(), body: 'body' },
        parsedBody: { data: 'test' }
      }

      const result = await dataSource.trace(url, request, async () => mockResult)

      expect(result).toBe(mockResult)
      expect(mockSendMetric.sendMetric).toHaveBeenCalledWith(
        'RequestTime',
        expect.any(Number),
        'Milliseconds',
        { code: 'TEST_001' }
      )
      expect(mockLogger.info).toHaveBeenCalledWith(
        '#datasource - Test DataSource - response',
        expect.objectContaining({
          code: 'TEST_001',
          gatewayType: 'test-gateway',
          requestTimeMs: expect.any(Number),
          request: expect.objectContaining({ method: 'GET', url: url.toString() }),
          response: expect.objectContaining({ status: 200 })
        })
      )
      expect(mockLogger.error).not.toHaveBeenCalled()
    })

    test('should log the error with request timing and rethrow', async () => {
      const mockError = new Error('Upstream error')
      mockError.extensions = { response: { status: 503 } }

      await expect(
        dataSource.trace(url, request, async () => {
          throw mockError
        })
      ).rejects.toBe(mockError)

      expect(mockLogger.error).toHaveBeenCalledWith(
        '#datasource - Test DataSource - request error',
        {
          error: expect.objectContaining({ message: 'Upstream error' }),
          gatewayType: 'test-gateway',
          requestTimeMs: expect.any(Number),
          request: { ...request, url: url.toString() },
          response: { status: 503 },
          code: 'TEST_001'
        }
      )
      expect(mockLogger.info).not.toHaveBeenCalled()
    })

    test('should send request time metric for failed requests', async () => {
      const timeoutError = new DOMException(
        'The operation was aborted due to timeout',
        'TimeoutError'
      )

      await expect(
        dataSource.trace(url, request, async () => {
          throw timeoutError
        })
      ).rejects.toBe(timeoutError)

      expect(mockSendMetric.sendMetric).toHaveBeenCalledWith(
        'RequestTime',
        expect.any(Number),
        'Milliseconds',
        { code: 'TEST_001' }
      )
    })

    test('should include time elapsed before the failure in requestTimeMs', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValueOnce(1000).mockReturnValueOnce(1250)

      await expect(
        dataSource.trace(url, request, async () => {
          throw new Error('Timed out')
        })
      ).rejects.toThrow('Timed out')

      expect(mockSendMetric.sendMetric).toHaveBeenCalledWith('RequestTime', 250, 'Milliseconds', {
        code: 'TEST_001'
      })
      expect(mockLogger.error).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ requestTimeMs: 250 })
      )
      nowSpy.mockRestore()
    })

    test('should handle null error and log default message', async () => {
      await expect(
        dataSource.trace(url, request, async () => {
          throw null
        })
      ).rejects.toBeNull()

      expect(mockLogger.error).toHaveBeenCalledWith(
        '#datasource - Test DataSource - request error',
        expect.objectContaining({
          error: { message: 'unknown/empty error while trying to fetch upstream data' },
          response: {},
          code: 'TEST_001'
        })
      )
    })
  })

  describe('parseBody', () => {
    test('should return status object for NO_CONTENT responses', () => {
      const mockResponse = {
        status: StatusCodes.NO_CONTENT,
        headers: new Map([['Content-Type', 'application/json']])
      }

      const result = dataSource.parseBody(mockResponse)

      expect(result).toEqual({ status: StatusCodes.NO_CONTENT })
    })

    test('should parse JSON when content-type is application/json and content-length is not 0', async () => {
      const mockJsonData = { test: 'data' }
      const mockResponse = {
        status: 200,
        headers: new Map([
          ['Content-Type', 'application/json'],
          ['Content-Length', '123']
        ]),
        json: vi.fn().mockResolvedValue(mockJsonData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.json).toHaveBeenCalled()
      expect(result).toBe(mockJsonData)
    })

    test('should parse JSON when content-type ends with +json', async () => {
      const mockJsonData = { test: 'data' }
      const mockResponse = {
        status: 200,
        headers: new Map([
          ['Content-Type', 'application/vnd.api+json'],
          ['Content-Length', '123']
        ]),
        json: vi.fn().mockResolvedValue(mockJsonData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.json).toHaveBeenCalled()
      expect(result).toBe(mockJsonData)
    })

    test('should return text for non-JSON content-types', async () => {
      const mockTextData = 'plain text response'
      const mockResponse = {
        status: 200,
        headers: new Map([
          ['Content-Type', 'text/plain'],
          ['Content-Length', '123']
        ]),
        text: vi.fn().mockResolvedValue(mockTextData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.text).toHaveBeenCalled()
      expect(result).toBe(mockTextData)
    })

    test('should return text when content-type is missing', async () => {
      const mockTextData = 'response without content-type'
      const mockResponse = {
        status: 200,
        headers: new Map([['Content-Length', '123']]),
        text: vi.fn().mockResolvedValue(mockTextData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.text).toHaveBeenCalled()
      expect(result).toBe(mockTextData)
    })

    test('should return text when content-length is 0', async () => {
      const mockTextData = 'empty response'
      const mockResponse = {
        status: 200,
        headers: new Map([
          ['Content-Type', 'application/json'],
          ['Content-Length', '0']
        ]),
        text: vi.fn().mockResolvedValue(mockTextData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.text).toHaveBeenCalled()
      expect(result).toBe(mockTextData)
    })

    test('should return text when content-length header is missing and content-type is non-JSON', async () => {
      const mockTextData = 'response without content-length header'
      const mockResponse = {
        status: 200,
        headers: new Map([['Content-Type', 'text/xml']]),
        text: vi.fn().mockResolvedValue(mockTextData)
      }

      const result = await dataSource.parseBody(mockResponse)

      expect(mockResponse.text).toHaveBeenCalled()
      expect(result).toBe(mockTextData)
    })

    test('does not redact non-syntax errors when reading JSON responses', async () => {
      const error = new TypeError('Failed to read response body')
      const response = {
        status: 200,
        headers: new Headers({ 'Content-Type': 'application/json' }),
        json: vi.fn().mockRejectedValue(error)
      }

      await expect(dataSource.parseBody(response)).rejects.toBe(error)

      expect(dataSource.prepareErrorForLogging(error)).toEqual({
        name: error.name,
        message: error.message,
        stack: error.stack
      })
    })

    test.each([undefined, 'Non-standard stack containing sensitive-value'])(
      'omits the stack when it cannot be safely redacted: %s',
      async (stack) => {
        const error = new SyntaxError('sensitive-value')
        error.stack = stack

        const response = {
          status: 200,
          headers: new Headers({ 'Content-Type': 'application/json' }),
          json: vi.fn().mockRejectedValue(error)
        }

        await expect(dataSource.parseBody(response)).rejects.toBe(error)

        expect(dataSource.prepareErrorForLogging(error)).toEqual({
          name: 'SyntaxError',
          message: 'Invalid JSON response from upstream service',
          stack: undefined
        })

        expect(error.message).toBe('sensitive-value')
        expect(error.stack).toBe(stack)
      }
    )
  })

  describe('prepareErrorForLogging', () => {
    test('returns default message for null error', () => {
      const result = dataSource.prepareErrorForLogging(null)

      expect(result).toEqual({ message: 'unknown/empty error while trying to fetch upstream data' })
    })

    test('returns message, name and stack for an error', () => {
      const error = new Error('Something went wrong')

      const result = dataSource.prepareErrorForLogging(error)

      expect(result).toEqual({ message: 'Something went wrong', name: 'Error', stack: error.stack })
    })

    test('appends single cause to message', () => {
      const error = new Error('Top level error')
      error.cause = new TypeError('Root cause')

      const result = dataSource.prepareErrorForLogging(error)

      expect(result.message).toBe('Top level error | Caused by TypeError: Root cause')
    })

    test('walks full cause chain for nested causes', () => {
      const rootCause = new Error('Root cause')
      const middleCause = new TypeError('Middle cause')
      middleCause.cause = rootCause
      const error = new Error('Top level error')
      error.cause = middleCause

      const result = dataSource.prepareErrorForLogging(error)

      expect(result.message).toBe(
        'Top level error | Caused by TypeError: Middle cause | Caused by Error: Root cause'
      )
    })

    test('does not throw for DOMException TimeoutError (read-only message property)', () => {
      // AbortSignal.timeout fires a DOMException whose `message` is getter-only in strict mode.
      const timeoutError = new DOMException(
        'The operation was aborted due to timeout',
        'TimeoutError'
      )

      expect(() => dataSource.prepareErrorForLogging(timeoutError)).not.toThrow()

      const result = dataSource.prepareErrorForLogging(timeoutError)
      expect(result).toEqual(
        expect.objectContaining({
          message: 'The operation was aborted due to timeout',
          name: 'TimeoutError'
        })
      )
    })
  })
})
