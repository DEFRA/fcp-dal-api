import { beforeEach, describe, expect, vi, test } from 'vitest'
import { Query, ReferenceData } from '../../../../app/graphql/resolvers/reference-data/query.js'

describe('Reference Data Query Resolver', () => {
  test('referenceData returns an empty object', () => {
    expect(Query.referenceData()).toEqual({})
  })
})

describe('ReferenceData', () => {
  let mockDataSources

  beforeEach(() => {
    mockDataSources = {
      ruralPaymentsReferenceData: {
        getCountryCodes: vi.fn(),
        getReferenceData: vi.fn()
      }
    }
  })

  test('countriesCurrencies returns a code/currency pair for each entry', async () => {
    mockDataSources.ruralPaymentsReferenceData.getCountryCodes.mockResolvedValue({
      countriesCurrency: {
        GB: 'GBP',
        FR: 'EUR'
      }
    })

    const result = await ReferenceData.countriesCurrencies(null, null, {
      dataSources: mockDataSources
    })

    expect(result).toEqual([
      { code: 'GB', currency: 'GBP' },
      { code: 'FR', currency: 'EUR' }
    ])
  })

  describe('countriesCurrencies audit trail', () => {
    const info = { path: { key: 'referenceData', typename: 'Query', prev: undefined } }

    beforeEach(() => {
      mockDataSources.ruralPaymentsReferenceData.getCountryCodes.mockResolvedValue({
        countriesCurrency: {}
      })
    })

    test('records a reference-data entity for countries/currencies', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await ReferenceData.countriesCurrencies(
        null,
        null,
        { dataSources: mockDataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'reference-data',
        action: 'read',
        entityid: 'countries-currencies'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      await ReferenceData.countriesCurrencies(null, null, { dataSources: mockDataSources }, info)
    })
  })

  test('legalStatuses returns a code/description pair for each entry', async () => {
    mockDataSources.ruralPaymentsReferenceData.getReferenceData.mockResolvedValue({
      _data: [
        { id: 1, type: 'Sole Trader' },
        { id: 2, type: 'Limited Company' }
      ]
    })

    const result = await ReferenceData.legalStatuses(null, null, { dataSources: mockDataSources })

    expect(mockDataSources.ruralPaymentsReferenceData.getReferenceData).toHaveBeenCalledWith(
      'legalstatus'
    )
    expect(result).toEqual([
      { code: 1, description: 'Sole Trader' },
      { code: 2, description: 'Limited Company' }
    ])
  })

  describe('legalStatuses audit trail', () => {
    const info = { path: { key: 'referenceData', typename: 'Query', prev: undefined } }

    beforeEach(() => {
      mockDataSources.ruralPaymentsReferenceData.getReferenceData.mockResolvedValue({ _data: [] })
    })

    test('records a reference-data entity for the business legal statuses', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await ReferenceData.legalStatuses(
        null,
        null,
        { dataSources: mockDataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'reference-data',
        action: 'read',
        entityid: 'business-legal-statuses'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      await ReferenceData.legalStatuses(null, null, { dataSources: mockDataSources }, info)
    })
  })
})
