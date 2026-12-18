import diagnosticsChannel from 'node:diagnostics_channel'
import { performance } from 'node:perf_hooks'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../app/config.js'
import { RURALPAYMENTS_REQUEST_TIMING_001 } from '../../../app/logger/codes.js'
import { logger } from '../../../app/logger/logger.js'
import {
  registerRequestTiming,
  unregisterRequestTiming
} from '../../../app/instrumentation/undiciRequestTiming.js'

const channels = {
  create: diagnosticsChannel.channel('undici:request:create'),
  sendHeaders: diagnosticsChannel.channel('undici:client:sendHeaders'),
  headers: diagnosticsChannel.channel('undici:request:headers'),
  trailers: diagnosticsChannel.channel('undici:request:trailers'),
  error: diagnosticsChannel.channel('undici:request:error')
}

const EXTERNAL_ORIGIN = 'https://kits.example.com:8443'
const INTERNAL_ORIGIN = 'https://kits.example.com:9443'

describe('undiciRequestTiming', () => {
  let now

  const mockConfig = (enabled = true) => {
    vi.spyOn(config, 'get').mockImplementation(
      (key) =>
        ({
          'kits.connectTimingEnabled': enabled,
          'kits.external.gatewayUrl': `${EXTERNAL_ORIGIN}/external`,
          'kits.internal.gatewayUrl': `${INTERNAL_ORIGIN}/internal`
        })[key]
    )
  }

  const makeRequest = (overrides = {}) => ({
    origin: EXTERNAL_ORIGIN,
    path: '/external/some-path',
    method: 'GET',
    ...overrides
  })

  // Publishes an event, after the given time has passed
  const publish = (event, request, afterMs = 0, responseHeaders = []) => {
    now += afterMs
    channels[event].publish({
      request,
      ...(event === 'headers' && {
        // undici publishes the headers as a flat list of name and value buffers
        response: { statusCode: 200, headers: responseHeaders.map((item) => Buffer.from(item)) }
      }),
      ...(event === 'error' && { error: new Error('boom') })
    })
  }

  const publishSuccess = (request) =>
    ['create', 'sendHeaders', 'headers', 'trailers'].forEach((event) => publish(event, request))

  beforeEach(() => {
    now = 1000
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.spyOn(logger, 'info').mockImplementation(() => {})
    vi.spyOn(logger, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    unregisterRequestTiming()
    vi.restoreAllMocks()
  })

  test('does nothing when disabled', () => {
    mockConfig(false)
    registerRequestTiming()

    publishSuccess(makeRequest())

    expect(logger.info).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith(
      'Not registering for request diagnostics: subs false, enabled false'
    )
  })

  test.each([
    ['external', EXTERNAL_ORIGIN],
    ['internal', INTERNAL_ORIGIN]
  ])('logs the time spent in each phase of a %s gateway request', (gateway, origin) => {
    mockConfig()
    registerRequestTiming()

    const request = makeRequest({ origin })
    publish('create', request)
    publish('sendHeaders', request, 5)
    publish('headers', request, 840.456)
    publish('trailers', request, 2)

    expect(logger.info).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith(
      `#instrumentation - undici - KITS ${gateway} gateway request completed (path=/external/some-path, status=200, queueMs=5, waitMs=840.46, downloadMs=2, connection=none, keepAlive=none)`,
      {
        type: 'http',
        code: RURALPAYMENTS_REQUEST_TIMING_001,
        requestTimeMs: expect.closeTo(847.456)
      }
    )
  })

  test.each([
    [['Connection', 'close'], 'connection=close, keepAlive=none'],
    [
      ['connection', 'keep-alive', 'Keep-Alive', 'timeout=5, max=100'],
      'connection=keep-alive, keepAlive=timeout=5, max=100'
    ],
    [['Set-Cookie', 'session=secret'], 'connection=none, keepAlive=none']
  ])('logs only the connection headers from the response headers %j', (headers, expected) => {
    mockConfig()
    registerRequestTiming()

    const request = makeRequest()
    publish('create', request)
    publish('sendHeaders', request)
    publish('headers', request, 0, headers)
    publish('trailers', request)

    expect(logger.info).toHaveBeenCalledTimes(1)
    expect(logger.info).toHaveBeenCalledWith(
      expect.stringContaining(`downloadMs=0, ${expected})`),
      expect.anything()
    )
    expect(logger.info).not.toHaveBeenCalledWith(
      expect.stringContaining('secret'),
      expect.anything()
    )
  })

  test.each([
    ['queue', [], 'queueMs=30'],
    ['wait', ['sendHeaders'], 'queueMs=10, waitMs=30'],
    ['download', ['sendHeaders', 'headers'], 'queueMs=10, waitMs=10, downloadMs=30']
  ])('logs a request that fails in the %s phase', (phase, events, durations) => {
    mockConfig()
    registerRequestTiming()

    const request = makeRequest()
    publish('create', request)
    events.forEach((event) => publish(event, request, 10))
    publish('error', request, 30)
    publish('trailers', request)

    expect(logger.info).not.toHaveBeenCalled()
    expect(logger.warn).toHaveBeenCalledTimes(1)
    expect(logger.warn).toHaveBeenCalledWith(
      `#instrumentation - undici - KITS external gateway request failed (path=/external/some-path, phase=${phase}, ${durations})`,
      {
        type: 'http',
        code: RURALPAYMENTS_REQUEST_TIMING_001,
        requestTimeMs: events.length * 10 + 30,
        error: { message: 'boom', name: 'Error' }
      }
    )
  })

  test.each([
    ['requests to a different origin', { origin: 'https://hitachi.example.com' }],
    ['CONNECT requests, which open the proxy tunnel', { method: 'CONNECT' }]
  ])('ignores %s', (_, overrides) => {
    mockConfig()
    registerRequestTiming()

    publishSuccess(makeRequest(overrides))
    const failed = makeRequest(overrides)
    publish('create', failed)
    publish('error', failed)

    expect(logger.info).not.toHaveBeenCalled()
    expect(logger.warn).not.toHaveBeenCalled()
  })

  test.each([
    ['/v1/person/jo%40example.com/validateEmail', '************.com/validateEmail'],
    ['/v1/person/123456/summary', '/v1/person/**3456/summary']
  ])('masks personal data in the path %s', (path, masked) => {
    mockConfig()
    registerRequestTiming()

    publishSuccess(makeRequest({ path }))
    const failed = makeRequest({ path })
    publish('create', failed)
    publish('error', failed)

    for (const log of [logger.info, logger.warn]) {
      expect(log).toHaveBeenCalledTimes(1)
      expect(log).toHaveBeenCalledWith(expect.stringContaining(masked), expect.anything())
      expect(log).not.toHaveBeenCalledWith(expect.stringContaining(path), expect.anything())
    }
  })

  test('ignores requests that were created before registration', () => {
    mockConfig()
    registerRequestTiming()

    const request = makeRequest()
    publish('sendHeaders', request)
    publish('headers', request)
    publish('trailers', request)

    expect(logger.info).not.toHaveBeenCalled()
  })

  test('keeps the timings of concurrent requests separate', () => {
    mockConfig()
    registerRequestTiming()

    const a = makeRequest({ path: '/external/a' })
    const b = makeRequest({ path: '/external/b' })
    publish('create', a)
    publish('sendHeaders', a, 1)
    publish('create', b, 10)
    publish('sendHeaders', b, 1)
    publish('headers', b, 20)
    publish('trailers', b, 1)
    publish('headers', a, 100)
    publish('trailers', a, 1)

    expect(logger.info).toHaveBeenNthCalledWith(
      1,
      expect.stringContaining('path=/external/b, status=200, queueMs=1, waitMs=20, downloadMs=1'),
      expect.anything()
    )
    expect(logger.info).toHaveBeenNthCalledWith(
      2,
      expect.stringContaining('path=/external/a, status=200, queueMs=1, waitMs=132, downloadMs=1'),
      expect.anything()
    )
  })

  test('registerRequestTiming is idempotent', () => {
    mockConfig()
    registerRequestTiming()
    registerRequestTiming()
    expect(logger.info).toHaveBeenCalledWith(
      'Not registering for request diagnostics: subs true, enabled true'
    )
    logger.info.mockClear()

    publishSuccess(makeRequest())

    expect(logger.info).toHaveBeenCalledTimes(1)
  })

  test('unregisterRequestTiming detaches the subscribers', () => {
    mockConfig()
    registerRequestTiming()
    unregisterRequestTiming()

    publishSuccess(makeRequest())

    expect(logger.info).not.toHaveBeenCalled()
  })
})
