import { beforeEach, describe, expect, vi, test } from 'vitest'
import { BadRequest, NotFound } from '../../../app/errors/graphql.js'
import { BusinessService } from '../../../app/services/BusinessService.js'

const retrieveOrgIdBySbi = (sbi, { dataSources, defraIdContext }) =>
  new BusinessService({ dataSources, defraIdContext }).retrieveOrgIdBySbi(sbi)

const retrieveFrnBySbi = (sbi, { dataSources, defraIdContext }) =>
  new BusinessService({ dataSources, defraIdContext }).retrieveFrnBySbi(sbi)

describe('BusinessService.retrieveOrgIdBySbi', () => {
  let dataSources

  beforeEach(() => {
    dataSources = {
      mongoBusiness: {
        getOrgIdBySbi: vi.fn(),
        upsertMappingBySbi: vi.fn()
      },
      ruralPaymentsBusiness: {
        organisationSearchBySbi: vi.fn()
      }
    }
  })

  test('returns the cached orgId from mongo without calling upstream, when no defraIdContext is present', async () => {
    dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue('cachedOrgId')

    const result = await retrieveOrgIdBySbi('123', { dataSources, defraIdContext: undefined })

    expect(result).toBe('cachedOrgId')
    expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
  })

  test('falls back to upstream and caches the result in mongo on a cache miss, when no defraIdContext is present', async () => {
    dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue(undefined)
    dataSources.ruralPaymentsBusiness.organisationSearchBySbi.mockResolvedValue({
      id: 'upstreamOrgId'
    })

    const result = await retrieveOrgIdBySbi('123', { dataSources, defraIdContext: undefined })

    expect(result).toBe('upstreamOrgId')
    expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).toHaveBeenCalledWith('123')
    expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('123', {
      orgId: 'upstreamOrgId'
    })
  })

  test('reads the orgId from the Defra ID token, without touching mongo or upstream, when a defraIdContext is present', async () => {
    const defraIdContext = { orgId: vi.fn().mockReturnValue('orgIdFromToken') }

    const result = await retrieveOrgIdBySbi('123', { dataSources, defraIdContext })

    expect(result).toBe('orgIdFromToken')
    expect(defraIdContext.orgId).toHaveBeenCalledWith('123')
    expect(dataSources.mongoBusiness.getOrgIdBySbi).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
  })

  test('propagates the token error without falling back to mongo or upstream when the SBI is not in the Defra ID token', async () => {
    const tokenError = new BadRequest('Defra ID token is not valid for the provided SBI')
    const defraIdContext = {
      orgId: vi.fn(() => {
        throw tokenError
      })
    }

    await expect(retrieveOrgIdBySbi('123', { dataSources, defraIdContext })).rejects.toThrow(
      tokenError
    )
    expect(dataSources.mongoBusiness.getOrgIdBySbi).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
    expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
  })

  test('does not cache anything when the upstream search fails', async () => {
    const notFoundError = new NotFound('Rural payments organisation not found')
    dataSources.ruralPaymentsBusiness.organisationSearchBySbi.mockRejectedValue(notFoundError)

    await expect(retrieveOrgIdBySbi('123', { dataSources })).rejects.toThrow(notFoundError)
    expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
  })
})

describe('BusinessService.retrieveFrnBySbi', () => {
  let dataSources

  beforeEach(() => {
    dataSources = {
      mongoBusiness: {
        getFrnBySbi: vi.fn(),
        upsertMappingBySbi: vi.fn(),
        getOrgIdBySbi: vi.fn()
      },
      ruralPaymentsBusiness: {
        organisationSearchBySbi: vi.fn(),
        getOrganisationById: vi.fn()
      }
    }
  })

  describe('without a defraIdContext (internal request)', () => {
    test('returns the cached frn without calling upstream', async () => {
      dataSources.mongoBusiness.getFrnBySbi.mockResolvedValue('cachedFrn')

      const result = await retrieveFrnBySbi('123', { dataSources, defraIdContext: undefined })

      expect(result).toBe('cachedFrn')
      expect(dataSources.mongoBusiness.getFrnBySbi).toHaveBeenCalledWith('123')
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).not.toHaveBeenCalled()
      expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
    })

    test('uses the cached orgId to fetch the organisation and caches the frn on a cache miss', async () => {
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue('cachedOrgId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue({
        id: 'cachedOrgId',
        businessReference: 'upstreamFrn'
      })

      const result = await retrieveFrnBySbi('123', { dataSources, defraIdContext: undefined })

      expect(result).toBe('upstreamFrn')
      expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).toHaveBeenCalledWith(
        'cachedOrgId'
      )
      expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('123', {
        frn: 'upstreamFrn'
      })
    })

    test('looks up and caches the orgId upstream when neither the frn nor the orgId is cached', async () => {
      dataSources.ruralPaymentsBusiness.organisationSearchBySbi.mockResolvedValue({
        id: 'upstreamOrgId'
      })
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue({
        id: 'upstreamOrgId',
        businessReference: 'upstreamFrn'
      })

      const result = await retrieveFrnBySbi('123', { dataSources, defraIdContext: undefined })

      expect(result).toBe('upstreamFrn')
      expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).toHaveBeenCalledWith('123')
      expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('123', {
        orgId: 'upstreamOrgId'
      })
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).toHaveBeenCalledWith(
        'upstreamOrgId'
      )
      expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('123', {
        frn: 'upstreamFrn'
      })
    })

    test('throws NotFound and caches nothing when the organisation has no frn', async () => {
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue('cachedOrgId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue({ id: 'cachedOrgId' })

      await expect(
        retrieveFrnBySbi('123', { dataSources, defraIdContext: undefined })
      ).rejects.toThrow(new NotFound('FRN not found for business'))
      expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
    })

    test('propagates upstream errors without caching', async () => {
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue('cachedOrgId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockRejectedValue(
        new Error('upstream failure')
      )

      await expect(
        retrieveFrnBySbi('123', { dataSources, defraIdContext: undefined })
      ).rejects.toThrow('upstream failure')
      expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
    })
  })

  describe('with a defraIdContext (external request)', () => {
    test('checks the sbi against the token before returning a cached frn', async () => {
      const defraIdContext = { orgId: vi.fn().mockReturnValue('orgIdFromToken') }
      dataSources.mongoBusiness.getFrnBySbi.mockResolvedValue('cachedFrn')

      const result = await retrieveFrnBySbi('123', { dataSources, defraIdContext })

      expect(result).toBe('cachedFrn')
      expect(defraIdContext.orgId).toHaveBeenCalledWith('123')
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).not.toHaveBeenCalled()
    })

    test('throws without reading the cache when the sbi is not in the token', async () => {
      const defraIdContext = {
        orgId: vi.fn(() => {
          throw new BadRequest('Defra ID token is not valid for the provided SBI')
        })
      }
      dataSources.mongoBusiness.getFrnBySbi.mockResolvedValue('someoneElsesFrn')

      await expect(retrieveFrnBySbi('123', { dataSources, defraIdContext })).rejects.toThrow(
        BadRequest
      )
      expect(dataSources.mongoBusiness.getFrnBySbi).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).not.toHaveBeenCalled()
    })

    test('uses the orgId from the token, not mongo or search, on a cache miss', async () => {
      const defraIdContext = { orgId: vi.fn().mockReturnValue('orgIdFromToken') }
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue({
        id: 'orgIdFromToken',
        businessReference: 'upstreamFrn'
      })

      const result = await retrieveFrnBySbi('123', { dataSources, defraIdContext })

      expect(result).toBe('upstreamFrn')
      expect(dataSources.mongoBusiness.getOrgIdBySbi).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).toHaveBeenCalledWith(
        'orgIdFromToken'
      )
      expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('123', {
        frn: 'upstreamFrn'
      })
    })
  })
})
