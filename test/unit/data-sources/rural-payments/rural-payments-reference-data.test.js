import { beforeEach, describe, expect, test, vi } from 'vitest'
import { RuralPaymentsReferenceData } from '../../../../app/data-sources/rural-payments/RuralPaymentsReferenceData.js'
import { withUpstreamAuth } from '../../../test-helpers/rural-payments.js'

describe('RuralPaymentsReferenceData', () => {
  const ruralPaymentsReferenceData = new RuralPaymentsReferenceData(
    { logger: console },
    withUpstreamAuth({ request: { headers: { email: 'test@test.test' } } })
  )
  const httpGet = vi.spyOn(ruralPaymentsReferenceData, 'get')

  beforeEach(() => {
    // mockReset vitest config already restores the real method before each test, so default to
    // rejecting to make a test that forgets to mock the HTTP call fail instead of hitting the
    // network
    httpGet.mockRejectedValue(new Error('unmocked HTTP call'))
  })

  describe('getCountryCodes', () => {
    test('gets the country code to currency mapping', async () => {
      const countryCodes = {
        countriesCurrency: {
          GB: 'GBP',
          IE: 'EUR',
          PT: 'EUR'
        }
      }
      httpGet.mockResolvedValueOnce(countryCodes)

      const result = await ruralPaymentsReferenceData.getCountryCodes()

      expect(httpGet).toHaveBeenCalledWith('bank-change-service/v1/country-codes')
      expect(result).toEqual(countryCodes)
    })
  })

  describe('getLegalStatuses', () => {
    test('gets the legal statuses', async () => {
      const legalStatuses = {
        _data: [
          { id: 1, type: 'Active' },
          { id: 2, type: 'Inactive' }
        ]
      }
      httpGet.mockResolvedValueOnce(legalStatuses)

      const result = await ruralPaymentsReferenceData.getReferenceData('legalstatus')

      expect(httpGet).toHaveBeenCalledWith('reference/legalstatus')
      expect(result).toEqual(legalStatuses)
    })
  })
})
