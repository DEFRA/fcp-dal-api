import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import { server } from '../../../../../app/server.js'
import { config } from '../../../../../app/config.js'

const runDeepHealthCheckMock = vi.fn()

vi.doMock('../../../../../app/utils/health/deep.js', () => ({
  runDeepHealthCheck: runDeepHealthCheckMock
}))

const { server } = await import('../../../../../app/server.js')

describe('Health test', () => {
  const deepResult = (status) => ({
    status,
    cached: false,
    checkedAt: '2026-12-17T12:00:00.000Z',
    nextAllowedAt: '2026-12-17T12:05:00.000Z',
    probes: [{ name: 'mongo', status, latencyMs: 3 }]
  })

  beforeEach(async () => {
    await server.start()
  })

  afterEach(async () => {
    config.set('health.deep.enabled', false)
    await server.stop()
  })

  it('GET /health route returns 200', async () => {
    const options = {
      method: 'GET',
      url: '/health'
    }

    const response = await server.inject(options)
    expect(response.statusCode).toEqual(200)

    expect(response.payload).toEqual('ok')
    expect(runDeepHealthCheckMock).not.toHaveBeenCalled()
  })

  it.each(['false', '1', ''])('GET /health?deep=%s is a shallow health check', async (deep) => {
    config.set('health.deep.enabled', true)

    const response = await server.inject({ method: 'GET', url: `/health?deep=${deep}` })

    expect(response.statusCode).toEqual(200)
    expect(response.payload).toEqual('ok')
    expect(runDeepHealthCheckMock).not.toHaveBeenCalled()
  })

  it('GET /health?deep=true returns 404 when the deep health check is disabled', async () => {
    const response = await server.inject({ method: 'GET', url: '/health?deep=true' })

    expect(response.statusCode).toEqual(404)
    expect(response.result).toEqual({ message: 'Deep health check is disabled' })
    expect(runDeepHealthCheckMock).not.toHaveBeenCalled()
  })

  it('GET /health?deep=true returns 200 and the results when every probe passes', async () => {
    config.set('health.deep.enabled', true)
    runDeepHealthCheckMock.mockResolvedValue(deepResult('pass'))

    const response = await server.inject({ method: 'GET', url: '/health?deep=true' })

    expect(response.statusCode).toEqual(200)
    expect(response.result).toEqual(deepResult('pass'))
  })

  it('GET /health?deep=true returns 503 and the results when a probe fails', async () => {
    config.set('health.deep.enabled', true)
    runDeepHealthCheckMock.mockResolvedValue(deepResult('fail'))

    const response = await server.inject({ method: 'GET', url: '/health?deep=true' })

    expect(response.statusCode).toEqual(503)
    expect(response.result).toEqual(deepResult('fail'))
  })
})
