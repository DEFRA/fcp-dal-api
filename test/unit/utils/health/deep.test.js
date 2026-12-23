import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../../app/config.js'

const mockLogger = { logger: { error: vi.fn(), info: vi.fn() } }
const mocks = {
  mongo: vi.fn(),
  jwks: vi.fn(),
  defraId: vi.fn(),
  rpInternal: vi.fn(),
  rpExternal: vi.fn(),
  hitachi: vi.fn(),
  declarative: vi.fn()
}

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)
vi.doMock('../../../../app/utils/health/mongo.js', () => ({ pingHealthCheck: mocks.mongo }))
vi.doMock('../../../../app/utils/health/jwks.js', () => ({ healthCheck: mocks.jwks }))
vi.doMock('../../../../app/utils/health/defra-id.js', () => ({ healthCheck: mocks.defraId }))
vi.doMock('../../../../app/utils/health/hitachi.js', () => ({ healthCheck: mocks.hitachi }))
vi.doMock('../../../../app/utils/health/rural-payments.js', () => ({
  internalHealthCheck: mocks.rpInternal,
  externalHealthCheck: mocks.rpExternal
}))

const { DeepHealthProbeError } = await import('../../../../app/utils/health/declarative-probe.js')
vi.doMock('../../../../app/utils/health/declarative-probe.js', () => ({
  DeepHealthProbeError,
  runDeclarativeProbe: mocks.declarative
}))

const { HttpError } = await import('../../../../app/errors/graphql.js')
const { resetDeepHealthCheck, runDeepHealthCheck, runStartupProbes } =
  await import('../../../../app/utils/health/deep.js')

const escapeRegExp = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`)

// Matches a summary log line, e.g. `Deep health check failed: x ok 3ms, y fail 2ms (error)`.
// Each probe is given as `'name status'`, or `['name status', '(reason status)']` for a failure.
const summaryLine = (outcome, probes) =>
  expect.stringMatching(
    new RegExp(
      `^${outcome}: ${probes
        .map((probe) => {
          const [result, detail] = [probe].flat()
          return `${escapeRegExp(result)} \\d+ms${detail ? ` ${escapeRegExp(detail)}` : ''}`
        })
        .join(', ')}$`
    )
  )

const declarativeProbe = {
  name: 'rp-update-person',
  gateway: 'internal',
  method: 'PUT',
  path: 'person/0',
  body: {},
  acceptStatuses: [400]
}

describe('runDeepHealthCheck', () => {
  const defaults = {
    probes: config.get('health.deep.probes'),
    minIntervalSeconds: config.get('health.deep.minIntervalSeconds')
  }

  beforeEach(() => {
    resetDeepHealthCheck()
    Object.values(mocks).forEach((mock) => mock.mockResolvedValue(undefined))
    mocks.declarative.mockResolvedValue({ httpStatus: 400 })
  })

  afterEach(() => {
    vi.useRealTimers()
    config.set('health.deep.probes', defaults.probes)
    config.set('health.deep.minIntervalSeconds', defaults.minIntervalSeconds)
  })

  test('runs every built-in probe by default and passes', async () => {
    const result = await runDeepHealthCheck()

    expect(result).toEqual({
      status: 'pass',
      cached: false,
      checkedAt: expect.any(String),
      nextAllowedAt: expect.any(String),
      probes: ['mongo', 'jwks', 'defra-id', 'rp-internal', 'rp-external', 'hitachi'].map(
        (name) => ({ name, status: 'pass', latencyMs: expect.any(Number) })
      )
    })
    expect(mocks.declarative).not.toHaveBeenCalled()
    expect(Date.parse(result.nextAllowedAt) - Date.parse(result.checkedAt)).toBe(300_000)
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      summaryLine('Deep health check passed', [
        'mongo ok',
        'jwks ok',
        'defra-id ok',
        'rp-internal ok',
        'rp-external ok',
        'hitachi ok'
      ]),
      { code: 'DAL_HEALTH_CHECK_001' }
    )
    expect(mockLogger.logger.error).not.toHaveBeenCalled()
  })

  test('runs only the configured probes, including declarative ones', async () => {
    config.set('health.deep.probes', ['mongo', declarativeProbe])

    const result = await runDeepHealthCheck()

    expect(mocks.mongo).toHaveBeenCalledTimes(1)
    expect(mocks.jwks).not.toHaveBeenCalled()
    expect(mocks.declarative).toHaveBeenCalledWith(declarativeProbe)
    expect(result.probes).toEqual([
      { name: 'mongo', status: 'pass', latencyMs: expect.any(Number) },
      { name: 'rp-update-person', status: 'pass', httpStatus: 400, latencyMs: expect.any(Number) }
    ])
  })

  test('fails, and still runs the other probes, when one probe fails', async () => {
    config.set('health.deep.probes', ['mongo', 'rp-internal', declarativeProbe])
    mocks.rpInternal.mockRejectedValue(new HttpError(502))
    mocks.declarative.mockRejectedValue(
      new DeepHealthProbeError('unexpected-status', { httpStatus: 404 })
    )

    const result = await runDeepHealthCheck()

    expect(result.status).toBe('fail')
    expect(result.probes).toEqual([
      { name: 'mongo', status: 'pass', latencyMs: expect.any(Number) },
      {
        name: 'rp-internal',
        status: 'fail',
        reason: 'error',
        httpStatus: 502,
        latencyMs: expect.any(Number)
      },
      {
        name: 'rp-update-person',
        status: 'fail',
        reason: 'unexpected-status',
        httpStatus: 404,
        latencyMs: expect.any(Number)
      }
    ])
    expect(mockLogger.logger.error).toHaveBeenCalledTimes(1)
    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      summaryLine('Deep health check failed', [
        'mongo ok',
        ['rp-internal fail', '(error 502)'],
        ['rp-update-person fail', '(unexpected-status 404)']
      ]),
      { code: 'DAL_HEALTH_CHECK_001' }
    )
    expect(mockLogger.logger.info).not.toHaveBeenCalled()
  })

  test('logs the Allow header of OPTIONS probes but does not return it', async () => {
    const optionsProbe = (name) => ({ ...declarativeProbe, name, method: 'OPTIONS' })
    config.set('health.deep.probes', [
      'mongo',
      optionsProbe('allowed'),
      optionsProbe('no-header'),
      optionsProbe('refused')
    ])
    mocks.declarative
      .mockResolvedValueOnce({ httpStatus: 200, allow: 'GET, PUT' })
      .mockResolvedValueOnce({ httpStatus: 204, allow: null })
      .mockRejectedValueOnce(
        new DeepHealthProbeError('unexpected-status', { httpStatus: 405, allow: 'GET' })
      )

    const result = await runDeepHealthCheck()

    expect(result.probes).toEqual([
      { name: 'mongo', status: 'pass', latencyMs: expect.any(Number) },
      { name: 'allowed', status: 'pass', httpStatus: 200, latencyMs: expect.any(Number) },
      { name: 'no-header', status: 'pass', httpStatus: 204, latencyMs: expect.any(Number) },
      {
        name: 'refused',
        status: 'fail',
        reason: 'unexpected-status',
        httpStatus: 405,
        latencyMs: expect.any(Number)
      }
    ])
    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      summaryLine('Deep health check failed', [
        'mongo ok',
        ['allowed ok', '(allow GET, PUT)'],
        ['no-header ok', '(no allow header)'],
        ['refused fail', '(unexpected-status 405, allow GET)']
      ]),
      { code: 'DAL_HEALTH_CHECK_001' }
    )
  })

  test('does not return error messages', async () => {
    config.set('health.deep.probes', ['mongo'])
    mocks.mongo.mockRejectedValue(new Error('connect ECONNREFUSED mongo.internal:27017'))

    const result = await runDeepHealthCheck()

    expect(result.probes).toEqual([
      { name: 'mongo', status: 'fail', reason: 'error', latencyMs: expect.any(Number) }
    ])
    expect(JSON.stringify(result)).not.toContain('mongo.internal')
  })

  test('returns the last result without running the probes again inside the interval', async () => {
    vi.useFakeTimers()
    const first = await runDeepHealthCheck()

    vi.advanceTimersByTime(299_000)
    const second = await runDeepHealthCheck()

    expect(mocks.mongo).toHaveBeenCalledTimes(1)
    expect(second).toEqual({ ...first, cached: true })
  })

  test('runs the probes again once the interval has passed', async () => {
    vi.useFakeTimers()
    config.set('health.deep.minIntervalSeconds', 10)
    const first = await runDeepHealthCheck()

    vi.advanceTimersByTime(10_000)
    const second = await runDeepHealthCheck()

    expect(mocks.mongo).toHaveBeenCalledTimes(2)
    expect(second.cached).toBe(false)
    expect(second.checkedAt).not.toBe(first.checkedAt)
  })

  test('caches a failed result too', async () => {
    mocks.mongo.mockRejectedValue(new Error('down'))
    await runDeepHealthCheck()

    const second = await runDeepHealthCheck()

    expect(mocks.mongo).toHaveBeenCalledTimes(1)
    expect(second).toMatchObject({ status: 'fail', cached: true })
  })

  test('shares a run that is in progress', async () => {
    let finishMongo
    mocks.mongo.mockReturnValue(new Promise((resolve) => (finishMongo = resolve)))

    const first = runDeepHealthCheck()
    const second = runDeepHealthCheck()
    finishMongo()

    expect(await second).toEqual(await first)
    expect(mocks.mongo).toHaveBeenCalledTimes(1)
  })
})

describe('runStartupProbes', () => {
  const defaults = {
    enabled: config.get('health.deep.enabled'),
    probes: config.get('health.deep.probes')
  }
  const otherProbe = { ...declarativeProbe, name: 'rp-country-codes' }

  beforeEach(() => {
    resetDeepHealthCheck()
    Object.values(mocks).forEach((mock) => mock.mockResolvedValue(undefined))
    mocks.declarative.mockResolvedValue({ httpStatus: 400 })
    config.set('health.deep.enabled', true)
    config.set('health.deep.probes', ['mongo', 'rp-internal', declarativeProbe, otherProbe])
  })

  afterEach(() => {
    config.set('health.deep.enabled', defaults.enabled)
    config.set('health.deep.probes', defaults.probes)
  })

  test('runs only the declarative probes and logs a summary', async () => {
    await runStartupProbes()

    expect(mocks.declarative).toHaveBeenCalledTimes(2)
    expect(mocks.declarative).toHaveBeenCalledWith(declarativeProbe)
    expect(mocks.declarative).toHaveBeenCalledWith(otherProbe)
    expect(mocks.mongo).not.toHaveBeenCalled()
    expect(mocks.rpInternal).not.toHaveBeenCalled()
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      summaryLine('Startup deep health check passed', [
        'rp-update-person ok',
        'rp-country-codes ok'
      ]),
      { code: 'DAL_HEALTH_CHECK_001' }
    )
  })

  test('logs failures without rejecting', async () => {
    mocks.declarative
      .mockResolvedValueOnce({ httpStatus: 400 })
      .mockRejectedValueOnce(new DeepHealthProbeError('unexpected-status', { httpStatus: 403 }))

    await expect(runStartupProbes()).resolves.toBeUndefined()

    expect(mockLogger.logger.error).toHaveBeenCalledTimes(1)
    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      summaryLine('Startup deep health check failed', [
        'rp-update-person ok',
        ['rp-country-codes fail', '(unexpected-status 403)']
      ]),
      { code: 'DAL_HEALTH_CHECK_001' }
    )
    expect(mockLogger.logger.info).not.toHaveBeenCalled()
  })

  test('does nothing when the deep health check is disabled', async () => {
    config.set('health.deep.enabled', false)

    await runStartupProbes()

    expect(mocks.declarative).not.toHaveBeenCalled()
    expect(mockLogger.logger.info).not.toHaveBeenCalled()
  })

  test('does nothing when only built-in probes are configured', async () => {
    config.set('health.deep.probes', ['mongo', 'rp-internal'])

    await runStartupProbes()

    expect(mocks.mongo).not.toHaveBeenCalled()
    expect(mockLogger.logger.info).not.toHaveBeenCalled()
  })

  test('does not count as a deep health check run', async () => {
    await runStartupProbes()
    const result = await runDeepHealthCheck()

    expect(result.cached).toBe(false)
    expect(mocks.mongo).toHaveBeenCalledTimes(1)
    expect(mocks.declarative).toHaveBeenCalledTimes(4)
  })
})
