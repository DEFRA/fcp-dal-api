import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Query } from '../../../../app/graphql/resolvers/business/query.js'
import { withServices } from '../../../test-helpers/services.js'

describe('Business Query Resolver', () => {
  let mockDataSources
  let mockLogger

  beforeEach(() => {
    mockDataSources = {
      ruralPaymentsBusiness: {
        getOrganisationIdBySBI: vi.fn(),
        getOrganisationById: vi.fn(),
        extractOrgIdFromDefraIdToken: vi.fn(),
        organisationSearch: vi.fn()
      },
      mongoBusiness: {
        getOrgIdBySbi: vi.fn(),
        upsertMappingBySbi: vi.fn()
      }
    }
  })

  it('internal gateway should return orgId when found', async () => {
    const sbi = '823456789'
    const mockOrganisation = { id: 1, name: 'Test Farm' }

    mockDataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue(mockOrganisation.id)

    const result = await Query.business(
      null,
      { sbi },
      withServices({ dataSources: mockDataSources, logger: mockLogger })
    )

    expect(mockDataSources.mongoBusiness.getOrgIdBySbi).toHaveBeenCalledWith(sbi)
    expect(result).toEqual({
      sbi: '823456789',
      organisationId: 1,
      land: {
        sbi: '823456789'
      },
      payments: {
        sbi: '823456789'
      }
    })
  })

  it('records the organisationId and sbi as accounts on the audit trail', async () => {
    const sbi = '823456789'
    const auditTrail = { recordAccount: vi.fn() }
    const info = { path: { key: 'business', typename: 'Query', prev: undefined } }

    mockDataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue(1)

    await Query.business(
      null,
      { sbi },
      withServices({ dataSources: mockDataSources, auditTrail }),
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledTimes(2)
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', 1)
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', sbi)
  })

  it('still records the sbi account when the organisationId lookup itself fails', async () => {
    const sbi = '823456789'
    const auditTrail = { recordAccount: vi.fn() }
    const info = { path: { key: 'business', typename: 'Query', prev: undefined } }

    mockDataSources.mongoBusiness.getOrgIdBySbi.mockRejectedValue(new Error('upstream failure'))

    await expect(
      Query.business(
        null,
        { sbi },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )
    ).rejects.toThrow('upstream failure')

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', sbi)
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
  })

  it('does not throw when no audit trail is supplied', async () => {
    const sbi = '823456789'
    mockDataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue(1)

    await Query.business(null, { sbi }, withServices({ dataSources: mockDataSources }))
  })

  it('retrieves the organisationId from the Defra ID token when a defraIdContext is present', async () => {
    const sbi = '823456789'
    const defraIdContext = { orgId: vi.fn().mockReturnValue('orgIdFromToken') }

    const result = await Query.business(
      null,
      { sbi },
      withServices({ dataSources: mockDataSources, defraIdContext })
    )

    expect(defraIdContext.orgId).toHaveBeenCalledWith(sbi)
    expect(result.organisationId).toBe('orgIdFromToken')
    expect(mockDataSources.mongoBusiness.getOrgIdBySbi).not.toHaveBeenCalled()
    expect(mockDataSources.ruralPaymentsBusiness.getOrganisationIdBySBI).not.toHaveBeenCalled()
  })

  it('businessSearch should return transformed results and page info', async () => {
    const page = { number: 1, size: 20, totalPages: 1, totalElements: 1 }
    mockDataSources.ruralPaymentsBusiness.organisationSearch.mockResolvedValue({
      data: [
        {
          id: 123,
          name: 'Test Farm',
          sbi: 823456789,
          additionalSbiIds: [],
          confirmed: true,
          lastUpdatedOn: 1614108764000,
          landConfirmed: true,
          deactivated: false,
          locked: false,
          address: { address1: 'line 1', postalCode: 'AB12 3CD' },
          correspondenceAddress: null,
          isFinancialToBusinessAddr: null,
          isCorrespondenceAsBusinessAddr: false
        }
      ],
      page
    })

    const result = await Query.businessSearch(
      null,
      {
        searchString: 'Test Farm',
        searchType: 'BUSINESS_NAME',
        pagination: { page: 1, perPage: 20 }
      },
      withServices({ dataSources: mockDataSources, logger: mockLogger })
    )

    expect(mockDataSources.ruralPaymentsBusiness.organisationSearch).toHaveBeenCalledWith(
      'BUSINESS_NAME',
      'Test Farm',
      { page: 1, perPage: 20 }
    )
    expect(result.pageInfo).toEqual(page)
    expect(result.results).toHaveLength(1)
    expect(result.results[0]).toMatchObject({
      organisationId: '123',
      sbi: '823456789',
      name: 'Test Farm',
      additionalSbis: [],
      correspondenceAddress: null,
      isFinancialToBusinessAddress: false,
      isCorrespondenceAsBusinessAddress: false,
      landConfirmed: true,
      lastUpdated: new Date(1614108764000),
      status: { locked: false, deactivated: false, confirmed: true }
    })
    expect(result.results[0].address).toMatchObject({
      line1: 'line 1',
      postalCode: 'AB12 3CD'
    })
  })

  describe('businessSearch audit trail', () => {
    const info = { path: { key: 'businessSearch', typename: 'Query', prev: undefined } }

    beforeEach(() => {
      mockDataSources.ruralPaymentsBusiness.organisationSearch.mockResolvedValue({
        data: [],
        page: { number: 1, size: 20, totalPages: 0, totalElements: 0 }
      })
    })

    it('records the sbi as an account and an entity when searching by SBI', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await Query.businessSearch(
        null,
        { searchString: '823456789', searchType: 'SBI', pagination: { page: 1, perPage: 20 } },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '823456789')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'business',
        action: 'search',
        entityid: '823456789'
      })
    })

    it('does not record an sbi account or an entityid when searching by a non-SBI type', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await Query.businessSearch(
        null,
        {
          searchString: 'Test Farm',
          searchType: 'BUSINESS_NAME',
          pagination: { page: 1, perPage: 20 }
        },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).not.toHaveBeenCalled()
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'business',
        action: 'search'
      })
    })
  })
})
