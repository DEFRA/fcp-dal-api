import hapi from '@hapi/hapi'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { createAuditTrail } from '../../../../../app/audit/audit-trail.js'
import { config } from '../../../../../app/config.js'
import { HttpError, Unauthorized } from '../../../../../app/errors/graphql.js'

const mockContext = vi.fn()
vi.doMock('../../../../../app/graphql/context.js', () => ({ context: mockContext }))

const mockRetrieveOrgIdBySbi = vi.fn()
vi.doMock('../../../../../app/graphql/resolvers/business/common.js', () => ({
  retrieveOrgIdBySbi: mockRetrieveOrgIdBySbi
}))

// audit events are captured rather than published
const snsPublishMock = vi.fn()
vi.doMock('../../../../../app/audit/sns-publisher.js', () => ({ snsPublish: snsPublishMock }))

const { parcelGeometriesRoute } = await import('../../../../../app/routes/parcel-geometries.js')

const geometries = JSON.stringify({ type: 'FeatureCollection', features: [] })

describe('GET /business/{sbi}/land/parcel-geometries', () => {
  let server
  let getParcelGeometriesResponse
  let configGet

  beforeEach(async () => {
    server = hapi.server()
    server.route(parcelGeometriesRoute)
    await server.initialize()

    getParcelGeometriesResponse = vi.fn(async () => ({
      response: new Response(geometries, {
        status: 200,
        headers: { 'content-type': 'application/json;charset=UTF-8' }
      })
    }))
    mockContext.mockImplementation(async ({ request }) => ({
      auth: { authName: 'SINGLE_FRONT_DOOR', serviceName: 'sfd' },
      authContext: { internalAuthHeader: 'user@example.com' },
      auditTrail: createAuditTrail({}),
      request,
      requestLogger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      dataSources: {
        ruralPaymentsLandGeometries: {
          getParcelGeometriesResponseByOrganisationId: getParcelGeometriesResponse
        }
      }
    }))
    mockRetrieveOrgIdBySbi.mockResolvedValue('5565448')
    const realGet = config.get.bind(config)
    configGet = vi
      .spyOn(config, 'get')
      .mockImplementation((key) => (key === 'auth.disabled' ? false : realGet(key)))
  })

  afterEach(async () => {
    vi.clearAllMocks()
    configGet.mockRestore()
    await server.stop()
  })

  const get = (url) => server.inject({ method: 'GET', url })

  test('streams the upstream geometries to the client and audits the request', async () => {
    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/json;charset=UTF-8')
    expect(res.payload).toBe(geometries)
    expect(mockRetrieveOrgIdBySbi).toHaveBeenCalledWith('812345678', expect.anything())
    expect(getParcelGeometriesResponse).toHaveBeenCalledWith('5565448', {
      group: undefined,
      date: undefined
    })
    expect(snsPublishMock).toHaveBeenCalledTimes(1)
    expect(snsPublishMock.mock.calls[0][0]).toMatchObject({
      user: 'user@example.com',
      audit: {
        status: 'success',
        entities: [{ entity: 'parcel-geometry-list', action: 'read', entityid: '812345678' }],
        accounts: { sbi: '812345678', organisationId: '5565448' },
        details: { rootField: 'GET /business/{sbi}/land/parcel-geometries' }
      }
    })
  })

  test('passes group and date upstream', async () => {
    const res = await get('/business/812345678/land/parcel-geometries?group=SX43&date=2024-03-19')

    expect(res.statusCode).toBe(200)
    expect(getParcelGeometriesResponse).toHaveBeenCalledWith('5565448', {
      group: 'SX43',
      date: '2024-03-19'
    })
    expect(snsPublishMock.mock.calls[0][0].audit.entities[0].entityid).toBe('812345678-SX43')
  })

  test.each([
    ['an invalid sbi', '/business/123/land/parcel-geometries', 'sbi must be a 9-digit number'],
    [
      'an invalid group',
      '/business/812345678/land/parcel-geometries?group=SX43A',
      'group must be two letters followed by 0-4 digits, e.g. SS7607'
    ],
    [
      'an invalid date',
      '/business/812345678/land/parcel-geometries?date=yesterday',
      expect.stringContaining('Invalid date format')
    ]
  ])('rejects %s with a 400 and audits the failure', async (_, url, message) => {
    const res = await get(url)

    expect(res.statusCode).toBe(400)
    expect(res.result).toEqual({ statusCode: 400, error: 'BAD REQUEST', message })
    expect(getParcelGeometriesResponse).not.toHaveBeenCalled()
    expect(snsPublishMock.mock.calls[0][0].audit.status).toBe('failure')
  })

  test('returns the 401 the context fails with, with its www-authenticate header', async () => {
    mockContext.mockRejectedValueOnce(
      new Unauthorized('Access token required', {
        extensions: { http: { headers: new Map([['www-authenticate', 'Bearer']]) } }
      })
    )

    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(401)
    expect(res.headers['www-authenticate']).toBe('Bearer')
    expect(res.result.message).toBe('Access token required')
    // the context audits its own failures
    expect(snsPublishMock).not.toHaveBeenCalled()
  })

  test('rejects a consumer that may not call the business query', async () => {
    mockContext.mockImplementationOnce(async (...args) => ({
      ...(await mockContext.getMockImplementation()(...args)),
      auth: { authName: 'SOME_OTHER_SERVICE' }
    }))

    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(401)
    expect(getParcelGeometriesResponse).not.toHaveBeenCalled()
  })

  test('throws a deferred auth error', async () => {
    mockContext.mockImplementationOnce(async (...args) => ({
      ...(await mockContext.getMockImplementation()(...args)),
      deferredAuthError: new Unauthorized('Access token required')
    }))

    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(401)
  })

  test('skips the consumer check when auth is disabled', async () => {
    configGet.mockImplementation((key) => key === 'auth.disabled')
    mockContext.mockImplementationOnce(async (...args) => ({
      ...(await mockContext.getMockImplementation()(...args)),
      auth: {}
    }))

    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(200)
  })

  test('hides the details of an upstream error', async () => {
    getParcelGeometriesResponse.mockRejectedValueOnce(
      new HttpError(503, { extensions: { response: { body: 'secret' } } })
    )

    const res = await get('/business/812345678/land/parcel-geometries')

    expect(res.statusCode).toBe(503)
    expect(res.result).toEqual({
      statusCode: 503,
      error: 'SERVICE UNAVAILABLE',
      message: 'Internal server error'
    })
    expect(snsPublishMock.mock.calls[0][0].audit.status).toBe('failure')
  })
})
