import { beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../../app/config.js'

const mockLogger = { logger: { error: vi.fn(), info: vi.fn() } }
const RuralPaymentsMock = vi.fn()
const HitachiPaymentsMock = vi.fn()
const fetchMock = vi.fn()

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)
vi.doMock('../../../../app/data-sources/rural-payments/RuralPayments.js', () => ({
  RuralPayments: RuralPaymentsMock
}))
vi.doMock('../../../../app/data-sources/hitachi/HitachiPayments.js', () => ({
  HitachiPayments: HitachiPaymentsMock
}))

const { HttpError } = await import('../../../../app/errors/graphql.js')
const { DeepHealthProbeError, runDeclarativeProbe } =
  await import('../../../../app/utils/health/declarative-probe.js')

const BASE_URL = 'https://gateway.example/extapi/'

const probe = (overrides = {}) => ({
  name: 'rp-update-person',
  gateway: 'internal',
  method: 'PUT',
  path: 'person/0',
  body: {},
  acceptStatuses: [400, 422],
  ...overrides
})

const httpError = (status, body, headers) =>
  new HttpError(status, { extensions: { response: { status, headers, body } } })

describe('runDeclarativeProbe', () => {
  beforeEach(() => {
    const dataSource = function () {
      return { baseURL: BASE_URL, fetch: fetchMock }
    }
    RuralPaymentsMock.mockImplementation(dataSource)
    HitachiPaymentsMock.mockImplementation(dataSource)
  })

  test('calls the internal gateway as the DAL service account', async () => {
    fetchMock.mockRejectedValue(httpError(400, { message: 'invalid' }))

    await expect(runDeclarativeProbe(probe())).resolves.toEqual({
      httpStatus: 400
    })

    expect(RuralPaymentsMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      {
        request: { headers: {} },
        upstreamAuth: {
          gatewayRoute: 'internal',
          authType: 'dal-service-account',
          email: config.get('kits.dalServiceAccountEmail')
        }
      }
    )
    expect(fetchMock).toHaveBeenCalledWith('person/0', {
      method: 'PUT',
      body: {}
    })
  })

  test('calls the external gateway with no credentials', async () => {
    fetchMock.mockRejectedValue(httpError(403))

    await runDeclarativeProbe(
      probe({
        gateway: 'external',
        method: 'GET',
        body: undefined,
        acceptStatuses: [403]
      })
    )

    expect(RuralPaymentsMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      {
        request: { headers: {} },
        upstreamAuth: {
          gatewayRoute: 'external',
          authType: 'external',
          healthcheck: true
        }
      }
    )
    expect(fetchMock).toHaveBeenCalledWith('person/0', {
      method: 'GET'
    })
  })

  test('calls Hitachi through its data source', async () => {
    fetchMock.mockResolvedValue({
      response: { status: 200 },
      parsedBody: { Result: false }
    })

    await expect(
      runDeclarativeProbe(probe({ gateway: 'hitachi', acceptStatuses: [200] }))
    ).resolves.toEqual({ httpStatus: 200 })

    expect(HitachiPaymentsMock).toHaveBeenCalledWith({
      logger: mockLogger.logger,
      audit: expect.objectContaining({
        requestedSystem: 'dal-api-healthcheck'
      })
    })
    expect(RuralPaymentsMock).not.toHaveBeenCalled()
  })

  test('passes when a successful response is accepted', async () => {
    fetchMock.mockResolvedValue({ response: { status: 200 }, parsedBody: [] })

    await expect(runDeclarativeProbe(probe({ acceptStatuses: [200] }))).resolves.toEqual({
      httpStatus: 200
    })
  })

  test('fails when a successful response is not accepted', async () => {
    fetchMock.mockResolvedValue({ response: { status: 200 }, parsedBody: {} })

    await expect(runDeclarativeProbe(probe())).rejects.toMatchObject({
      reason: 'unexpected-status',
      httpStatus: 200
    })
  })

  test.each([401, 404, 500, 502])('fails on an unaccepted %i error', async (status) => {
    fetchMock.mockRejectedValue(httpError(status))

    const error = await runDeclarativeProbe(probe()).catch((e) => e)

    expect(error).toBeInstanceOf(DeepHealthProbeError)
    expect(error).toMatchObject({
      reason: 'unexpected-status',
      httpStatus: status
    })
  })

  test('passes when the body contains expectBodyContains', async () => {
    fetchMock.mockRejectedValue(httpError(400, { errors: ['firstName is required'] }))

    await expect(
      runDeclarativeProbe(probe({ expectBodyContains: 'is required' }))
    ).resolves.toEqual({ httpStatus: 400 })
  })

  test('checks a text body', async () => {
    fetchMock.mockRejectedValue(httpError(400, 'Validation failed'))

    await expect(
      runDeclarativeProbe(probe({ expectBodyContains: 'Validation failed' }))
    ).resolves.toEqual({ httpStatus: 400 })
  })

  test('fails when the body does not contain expectBodyContains', async () => {
    fetchMock.mockRejectedValue(httpError(400, '<html>Gateway error</html>'))

    await expect(
      runDeclarativeProbe(probe({ expectBodyContains: 'is required' }))
    ).rejects.toMatchObject({ reason: 'body-mismatch', httpStatus: 400 })
  })

  describe('an OPTIONS probe', () => {
    const optionsProbe = probe({ method: 'OPTIONS', body: undefined, acceptStatuses: [200] })

    test('returns the Allow header', async () => {
      fetchMock.mockResolvedValue({
        response: { status: 200, headers: new Headers({ Allow: 'GET, PUT' }) },
        parsedBody: ''
      })

      await expect(runDeclarativeProbe(optionsProbe)).resolves.toEqual({
        httpStatus: 200,
        allow: 'GET, PUT'
      })
      expect(fetchMock).toHaveBeenCalledWith('person/0', { method: 'OPTIONS' })
    })

    test('returns null when there is no Allow header', async () => {
      fetchMock.mockResolvedValue({
        response: { status: 200, headers: new Headers() },
        parsedBody: ''
      })

      await expect(runDeclarativeProbe(optionsProbe)).resolves.toEqual({
        httpStatus: 200,
        allow: null
      })
    })

    test('includes the Allow header from an unaccepted error response', async () => {
      fetchMock.mockRejectedValue(httpError(405, '', new Headers({ Allow: 'GET' })))

      await expect(runDeclarativeProbe(optionsProbe)).rejects.toMatchObject({
        reason: 'unexpected-status',
        httpStatus: 405,
        allow: 'GET'
      })
    })
  })

  test('does not return the Allow header for other methods', async () => {
    fetchMock.mockResolvedValue({
      response: { status: 200, headers: new Headers({ Allow: 'GET' }) },
      parsedBody: []
    })

    await expect(
      runDeclarativeProbe(probe({ method: 'GET', body: undefined, acceptStatuses: [200] }))
    ).resolves.toEqual({ httpStatus: 200 })
  })

  test('accepts an error status that has no response details', async () => {
    fetchMock.mockRejectedValue(new HttpError(400))

    await expect(runDeclarativeProbe(probe())).resolves.toEqual({ httpStatus: 400 })
  })

  test('rethrows an error with no response', async () => {
    const connectionError = new TypeError('fetch failed')
    fetchMock.mockRejectedValue(connectionError)

    await expect(runDeclarativeProbe(probe())).rejects.toBe(connectionError)
  })

  test.each([
    ['another host', 'https://evil.example/x'],
    ['another host after a control character', '\u0001//evil.example/x'],
    ['the gateway root', '/x'],
    ['outside the base path', '../x'],
    ['outside the base path with encoded dots', 'person/%2e%2e/%2e%2e/x']
  ])('refuses a path that resolves to %s', async (_description, path) => {
    await expect(runDeclarativeProbe(probe({ path }))).rejects.toMatchObject({
      reason: 'invalid-path'
    })

    expect(fetchMock).not.toHaveBeenCalled()
  })

  test('allows a path that stays under the base path', async () => {
    fetchMock.mockRejectedValue(httpError(400))

    await expect(runDeclarativeProbe(probe({ path: 'person/../business/0' }))).resolves.toEqual({
      httpStatus: 400
    })
  })

  test('resolves against the directory of a base URL with no trailing slash', async () => {
    RuralPaymentsMock.mockImplementation(function () {
      return { baseURL: 'https://gateway.example/extapi/v1', fetch: fetchMock }
    })
    fetchMock.mockRejectedValue(httpError(400))

    await expect(runDeclarativeProbe(probe())).resolves.toEqual({
      httpStatus: 400
    })
    await expect(runDeclarativeProbe(probe({ path: '../x' }))).rejects.toMatchObject({
      reason: 'invalid-path'
    })
  })
})
