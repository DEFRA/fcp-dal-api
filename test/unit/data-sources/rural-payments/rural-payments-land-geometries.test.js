import { beforeEach, describe, expect, test, vi } from 'vitest'
import { RuralPaymentsLandGeometries } from '../../../../app/data-sources/rural-payments/RuralPaymentsLandGeometries.js'

describe('Rural Payments Land Geometries', () => {
  const datasourceOptions = [
    { logger: { error: vi.fn(), warn: vi.fn() } },
    { request: { headers: { email: 'test@test.test' } } }
  ]
  const ruralPaymentsLandGeometries = new RuralPaymentsLandGeometries(...datasourceOptions)
  const httpGet = vi.spyOn(ruralPaymentsLandGeometries, 'get')

  beforeEach(() => {
    // fail a test that forgets to mock the HTTP call, rather than hitting the network
    httpGet.mockRejectedValue(new Error('unmocked HTTP call'))
  })

  test("doesn't deduplicate requests, so large responses aren't deep-cloned", () => {
    expect(
      ruralPaymentsLandGeometries.requestDeduplicationPolicyFor(new URL('https://example.com'), {
        method: 'GET'
      })
    ).toEqual({ policy: 'do-not-deduplicate' })
  })

  describe('getParcelGeometriesByOrganisationId', () => {
    test('should request all geometries in a group with the spatial filter disabled', async () => {
      const mockResponse = { features: [] }
      httpGet.mockImplementationOnce(async () => mockResponse)

      const result = await ruralPaymentsLandGeometries.getParcelGeometriesByOrganisationId(123, {
        group: 'SX43'
      })
      expect(result).toEqual(mockResponse)
      expect(httpGet).toHaveBeenCalledWith('lms/organisation/123/geometries', {
        params: { bbox: '0,0,0,0', group: 'SX43' }
      })
    })

    test('should request all geometries when no filters are given', async () => {
      httpGet.mockImplementationOnce(async () => ({ features: [] }))

      await ruralPaymentsLandGeometries.getParcelGeometriesByOrganisationId(123)
      expect(httpGet).toHaveBeenCalledWith('lms/organisation/123/geometries', {
        params: { bbox: '0,0,0,0' }
      })
    })

    test('should pass historicDate when a date is given', async () => {
      httpGet.mockImplementationOnce(async () => ({ features: [] }))

      await ruralPaymentsLandGeometries.getParcelGeometriesByOrganisationId(123, {
        group: 'SX4398',
        date: '2024-03-19'
      })
      expect(httpGet).toHaveBeenCalledWith('lms/organisation/123/geometries', {
        params: { bbox: '0,0,0,0', group: 'SX4398', historicDate: '190324' }
      })
    })
  })

  describe('getParcelGeometriesResponseByOrganisationId', () => {
    test('should fetch the geometries without parsing them', async () => {
      const result = { response: new Response('{}') }
      const fetchUnparsed = vi
        .spyOn(ruralPaymentsLandGeometries, 'fetchUnparsed')
        .mockResolvedValueOnce(result)

      expect(
        await ruralPaymentsLandGeometries.getParcelGeometriesResponseByOrganisationId(123, {
          date: '2024-03-19'
        })
      ).toBe(result)
      expect(fetchUnparsed).toHaveBeenCalledWith('lms/organisation/123/geometries', {
        params: { bbox: '0,0,0,0', historicDate: '190324' }
      })
    })
  })
})
