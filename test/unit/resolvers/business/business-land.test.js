import { beforeEach, describe, expect, vi, test } from 'vitest'
import {
  BusinessLand,
  BusinessLandSummary
} from '../../../../app/graphql/resolvers/business/business-land.js'

describe('BusinessLand', () => {
  const mockBusiness = { organisationId: 'mockId' }
  const mockArguments = { date: '2022-01-01' }

  let dataSources
  let getParcelsByOrganisationIdAndDateResult
  let getCoversByOrgSheetParcelIdDateResult
  let getCoversSummaryByOrganisationIdAndDateResult
  let getLandUseByBusinessParcelResult

  beforeEach(() => {
    getParcelsByOrganisationIdAndDateResult = [
      {
        id: 'mockId',
        parcelId: 'mockParcelId',
        sheetId: 'mockSheetId',
        area: 1000,
        pendingDigitisation: false
      }
    ]
    getCoversByOrgSheetParcelIdDateResult = {
      type: 'FeatureCollection',
      features: [
        {
          id: '11033654',
          geometry: null,
          properties: {
            area: '1000',
            code: 'someCode',
            name: 'Mock Name',
            isBpsEligible: 'true'
          },
          type: 'Feature'
        }
      ]
    }
    getCoversSummaryByOrganisationIdAndDateResult = [
      { name: 'Arable Land', area: 1000 },
      { name: 'Permanent Grassland', area: 2000 },
      { name: 'Permanent Crops', area: 3000 }
    ]
    getLandUseByBusinessParcelResult = [
      {
        start_date: '2015-09-16T09:50:01:000+0000',
        end_date: '2015-09-16T09:50:01:000+0000',
        dt_insert: '2015-09-16T09:50:01:000+0000',
        dt_delete: '2015-09-16T09:50:01:000+0000',
        campaign: 1,
        lu_code: 'mockCode',
        landuse: 'mockLanduse',
        area: 1000,
        length: null
      }
    ]

    dataSources = {
      ruralPaymentsBusiness: {
        getParcelsByOrganisationIdAndDate () {
          return getParcelsByOrganisationIdAndDateResult
        },
        getCoversByOrgSheetParcelIdDate () {
          return getCoversByOrgSheetParcelIdDateResult
        },
        getCoversSummaryByOrganisationIdAndDate () {
          return getCoversSummaryByOrganisationIdAndDateResult
        },
        getLandUseByBusinessParcel () {
          return getLandUseByBusinessParcelResult
        }
      },
      serviceAccount: {
        ruralPaymentsBusiness: null
      }
    }
  })

  test('summary', () => {
    expect(BusinessLand.summary(mockBusiness, mockArguments, {})).toEqual({
      ...mockBusiness,
      ...mockArguments
    })
  })

  test('parcels', async () => {
    expect(await BusinessLand.parcels(mockBusiness, mockArguments, { dataSources })).toEqual([
      {
        id: 'mockId',
        sheetId: 'mockSheetId',
        area: 0.1,
        parcelId: 'mockParcelId',
        pendingDigitisation: false
      }
    ])
  })

  test('parcel', async () => {
    expect(
      await BusinessLand.parcel(
        mockBusiness,
        { ...mockArguments, sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources }
      )
    ).toEqual({
      organisationId: 'mockId',
      id: 'mockId',
      date: mockArguments.date,
      sheetId: 'mockSheetId',
      area: 0.1,
      parcelId: 'mockParcelId',
      pendingDigitisation: false
    })
  })

  test('parcelCovers', async () => {
    expect(
      await BusinessLand.parcelCovers(
        mockBusiness,
        { ...mockArguments, sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources }
      )
    ).toEqual([
      { id: '11033654', area: 0.1, name: 'Mock Name', code: 'someCode', isBpsEligible: true }
    ])
  })

  test('parcelLandUses - no length', async () => {
    expect(
      await BusinessLand.parcelLandUses(
        mockBusiness,
        { date: '2025-05-04', sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources }
      )
    ).toEqual([
      {
        code: 'mockCode',
        startDate: '2015-09-16T09:50:01.000Z',
        endDate: '2015-09-16T09:50:01.000Z',
        insertDate: '2015-09-16T09:50:01.000Z',
        deleteDate: '2015-09-16T09:50:01.000Z',
        area: 0.1,
        length: null,
        type: 'mockLanduse',
        campaign: 1
      }
    ])
  })

  test('parcelLandUses - no area', async () => {
    getLandUseByBusinessParcelResult[0].area = null
    getLandUseByBusinessParcelResult[0].length = 1000

    expect(
      await BusinessLand.parcelLandUses(
        mockBusiness,
        { date: '2025-05-04', sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources }
      )
    ).toEqual([
      {
        code: 'mockCode',
        startDate: '2015-09-16T09:50:01.000Z',
        endDate: '2015-09-16T09:50:01.000Z',
        insertDate: '2015-09-16T09:50:01.000Z',
        deleteDate: '2015-09-16T09:50:01.000Z',
        area: null,
        length: 1000,
        type: 'mockLanduse',
        campaign: 1
      }
    ])
  })

  describe('audit trail', () => {
    const info = { path: { key: 'business', typename: 'Query', prev: undefined } }

    test('summary records a land-summary entity keyed by sbi', () => {
      const auditTrail = { recordEntity: vi.fn() }

      BusinessLand.summary({ ...mockBusiness, sbi: 'mockSbi' }, mockArguments, { auditTrail }, info)

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'land-summary',
        action: 'read',
        entityid: 'mockSbi'
      })
    })

    test('parcel records a parcel entity keyed by sheetId-parcelId', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await BusinessLand.parcel(
        { ...mockBusiness, sbi: 'mockSbi' },
        { ...mockArguments, sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'parcel',
        action: 'read',
        entityid: 'mockSheetId-mockParcelId'
      })
    })

    test('parcels records a parcel-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await BusinessLand.parcels(
        { ...mockBusiness, sbi: 'mockSbi' },
        mockArguments,
        { dataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'parcel-list',
        action: 'read',
        entityid: 'mockSbi'
      })
    })

    test('parcelCovers records a land-cover-list entity keyed by sheetId-parcelId', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await BusinessLand.parcelCovers(
        mockBusiness,
        { ...mockArguments, sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'land-cover-list',
        action: 'read',
        entityid: 'mockSheetId-mockParcelId'
      })
    })

    test('parcelLandUses records a land-use-list entity keyed by sheetId-parcelId', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await BusinessLand.parcelLandUses(
        { sbi: 'mockSbi' },
        { date: '2025-05-04', sheetId: 'mockSheetId', parcelId: 'mockParcelId' },
        { dataSources, auditTrail },
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'land-use-list',
        action: 'read',
        entityid: 'mockSheetId-mockParcelId'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      await BusinessLand.parcels({ ...mockBusiness, sbi: 'mockSbi' }, mockArguments, {
        dataSources
      })
    })
  })

  describe('BusinessLandSummary', () => {
    test('totalParcels', async () => {
      expect(
        await BusinessLandSummary.totalParcels([{ id: 'mockId' }], null, {
          dataSources
        })
      ).toEqual(1)
    })

    test('totalArea', async () => {
      expect(
        await BusinessLandSummary.totalArea({ id: 'mockId' }, null, {
          dataSources
        })
      ).toEqual(0.1)
    })

    test('arableLandArea', async () => {
      expect(
        await BusinessLandSummary.arableLandArea({ id: 'mockId' }, null, {
          dataSources
        })
      ).toEqual(0.1)
    })

    test('permanentGrasslandArea', async () => {
      expect(
        await BusinessLandSummary.permanentGrasslandArea({ id: 'mockId' }, null, {
          dataSources
        })
      ).toEqual(0.2)
    })

    test('permanentCropsArea', async () => {
      expect(
        await BusinessLandSummary.permanentCropsArea({ id: 'mockId' }, null, {
          dataSources
        })
      ).toEqual(0.3)
    })
  })
})
