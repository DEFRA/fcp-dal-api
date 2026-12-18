import { createRequire } from 'node:module'
import { describe, expect, vi, test } from 'vitest'
import { NotFound } from '../../../../app/errors/graphql.js'
import { Business, BusinessCustomer } from '../../../../app/graphql/resolvers/business/business.js'
import {
  transformBusinessCustomerPrivilegesToPermissionGroups,
  transformOrganisationCustomer,
  transformOrganisationCustomers
} from '../../../../app/transformers/rural-payments/business.js'
import { withServices } from '../../../test-helpers/services.js'

const permissionGroups = createRequire(import.meta.url)(
  '../../../../app/data-sources/static/permission-groups.json'
)

const logger = {
  warn: vi.fn()
}

const dataSources = {
  permissions: {
    getPermissionGroups () {
      return permissionGroups
    }
  },

  ruralPaymentsBusiness: {
    getOrganisationCustomersByOrganisationId () {
      return [
        {
          id: 5263421,
          firstName: 'Nicholas',
          lastName: 'SANGSTER',
          customerReference: '9638563942',
          confirmed: false,
          lastUpdatedOn: 1614108764000,
          role: 'Business Partner',
          privileges: [
            'Full permission - business',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA'
          ]
        },
        {
          id: 5302028,
          firstName:
            'Ingrid Jerimire Klaufichus Limouhetta Mortimious Neuekind Orpheus Perimillian Quixillotrio Reviticlese',
          lastName: 'Cook',
          customerReference: '9477368292',
          confirmed: true,
          lastUpdatedOn: 1688626184383,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree'
          ]
        },
        {
          id: 5311964,
          firstName: 'Trevor',
          lastName: 'Graham',
          customerReference: '9446747270',
          confirmed: true,
          lastUpdatedOn: 1689606545687,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Amend - bps',
            'AMEND - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree'
          ]
        },
        {
          id: 5331098,
          firstName: 'Marcus',
          lastName: 'Twigden',
          customerReference: '9804081228',
          confirmed: true,
          lastUpdatedOn: 1699870896103,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree',
            'ELM_APPLICATION_SUBMIT'
          ]
        },
        {
          id: 5778203,
          firstName: 'Oliver',
          lastName: 'Colwill',
          customerReference: '9148241575',
          confirmed: true,
          lastUpdatedOn: 1707841972541,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree',
            'ELM_APPLICATION_NO_ACCESS'
          ]
        }
      ]
    },
    getCountyParishHoldingsBySBI: vi.fn(),
    getAgreementsBySBI: vi.fn(),
    getApplicationsBySBI: vi.fn(),
    getAuthorisedFunctionsByOrganisationId: vi.fn(),
    getOrganisationById: vi.fn(),
    getExistingBankAccounts: vi.fn()
  },

  ruralPaymentsPortalApi: {
    getApplicationsCountrysideStewardship () {
      return {
        applications: [
          {
            application_id: 1641241,
            year: 2023,
            sector_description: 'PILLAR II (2014-2020)',
            module_id: 535,
            modcod: null,
            application_type_ds: 'Countryside Stewardship (MT)',
            application_type_de: 'Countryside Stewardship (MT) Module 2023',
            status_code: 'STADOM',
            status_sub_code: 'WTHDRW',
            status_description: 'WITHDRAWN',
            active_application_flag: false,
            application_movement_date: '2023-08-08T16:16:27',
            application_code: null,
            workflow_context_sub_code: null,
            needs_intervention: false,
            show_withdraw: false,
            show_accept: false,
            submit_date: null,
            status: 'Withdrawn',
            common_lands_flag: false,
            prints_count: 4,
            queued: false,
            has_sssi_intersection_c: 0,
            has_sssi_intersection_y: 0,
            has_hefer_intersection_y: 0,
            has_been_AGRLIV: 0,
            ter_closing_date: '2023-10-07T00:00:00',
            eligibIntersections: null,
            required_sssi_approval: false
          },
          {
            application_id: 1646335,
            year: 2023,
            sector_description: 'PILLAR II (2014-2020)',
            module_id: 535,
            modcod: null,
            application_type_ds: 'Countryside Stewardship (MT)',
            application_type_de: 'Countryside Stewardship (MT) Module 2023',
            status_code: 'STADOM',
            status_sub_code: 'AGRLIV',
            status_description: 'AGREEMENT LIVE',
            active_application_flag: true,
            application_movement_date: '2023-12-08T11:48:46',
            application_code: null,
            workflow_context_sub_code: 'STANDA',
            needs_intervention: false,
            show_withdraw: false,
            show_accept: true,
            submit_date: '2023-08-09T11:47:07',
            status: 'Agreement Live',
            common_lands_flag: false,
            prints_count: 4,
            queued: false,
            has_sssi_intersection_c: 0,
            has_sssi_intersection_y: 0,
            has_hefer_intersection_y: 0,
            has_been_AGRLIV: 1,
            ter_closing_date: '2023-10-07T00:00:00',
            eligibIntersections: null,
            required_sssi_approval: false
          }
        ]
      }
    }
  },
  mongoBusiness: {
    getOrgIdBySbi: vi.fn(),
    upsertMappingBySbi: vi.fn(),
    getFrnBySbi: vi.fn()
  },
  serviceAccount: {
    ruralPaymentsBusiness: null
  }
}

const mockBusiness = { organisationId: 'mockId', sbi: 'mockSbi' }

describe('Business', () => {
  test('land', () => {
    expect(Business.land(mockBusiness)).toEqual(mockBusiness)
  })

  test('customers', async () => {
    const transformedData = transformOrganisationCustomers(
      [
        {
          id: 5263421,
          firstName: 'Nicholas',
          lastName: 'SANGSTER',
          customerReference: '9638563942',
          confirmed: false,
          lastUpdatedOn: 1614108764000,
          role: 'Business Partner',
          privileges: [
            'Full permission - business',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA'
          ]
        },
        {
          id: 5302028,
          firstName:
            'Ingrid Jerimire Klaufichus Limouhetta Mortimious Neuekind Orpheus Perimillian Quixillotrio Reviticlese',
          lastName: 'Cook',
          customerReference: '9477368292',
          confirmed: true,
          lastUpdatedOn: 1688626184383,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree'
          ]
        },
        {
          id: 5311964,
          firstName: 'Trevor',
          lastName: 'Graham',
          customerReference: '9446747270',
          confirmed: true,
          lastUpdatedOn: 1689606545687,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Amend - bps',
            'AMEND - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree'
          ]
        },
        {
          id: 5331098,
          firstName: 'Marcus',
          lastName: 'Twigden',
          customerReference: '9804081228',
          confirmed: true,
          lastUpdatedOn: 1699870896103,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree',
            'ELM_APPLICATION_SUBMIT'
          ]
        },
        {
          id: 5778203,
          firstName: 'Oliver',
          lastName: 'Colwill',
          customerReference: '9148241575',
          confirmed: true,
          lastUpdatedOn: 1707841972541,
          role: 'Agent',
          privileges: [
            'Full permission - business',
            'SUBMIT - CS APP - SA',
            'SUBMIT - CS AGREE - SA',
            'Amend - land',
            'Amend - entitlement',
            'Submit - bps',
            'SUBMIT - BPS - SA',
            'AMEND - ENTITLEMENT - SA',
            'AMEND - LAND - SA',
            'Submit - cs app',
            'Submit - cs agree',
            'ELM_APPLICATION_NO_ACCESS'
          ]
        }
      ],
      mockBusiness.sbi
    )
    const result = await Business.customers(mockBusiness, null, withServices({ dataSources }))
    expect(result).toEqual(transformedData)
    expect(result[0].sbi).toEqual(mockBusiness.sbi)
  })

  test('customer', async () => {
    const customer = {
      id: 5263421,
      firstName: 'Nicholas',
      lastName: 'SANGSTER',
      customerReference: '9638563942',
      confirmed: false,
      lastUpdatedOn: 1614108764000,
      role: 'Business Partner',
      privileges: [
        'Full permission - business',
        'Amend - land',
        'Amend - entitlement',
        'Submit - bps',
        'SUBMIT - BPS - SA',
        'AMEND - ENTITLEMENT - SA',
        'AMEND - LAND - SA'
      ]
    }
    const transformed = transformOrganisationCustomer(customer, mockBusiness.sbi)

    const result = await Business.customer(
      mockBusiness,
      { crn: '9638563942' },
      withServices({ dataSources })
    )
    expect(result).toEqual(transformed)
    expect(result.sbi).toEqual(mockBusiness.sbi)
  })

  test('handle customer not found', async () => {
    // arrange
    const requestLogger = { warn: vi.fn() }

    // act / assert
    await expect(() =>
      Business.customer(
        mockBusiness,
        { crn: 'not-found' },
        withServices({ dataSources, requestLogger })
      )
    ).rejects.toEqual(new NotFound('Customer not found'))
  })

  test('logs which business and customer could not be matched, on the request logger', async () => {
    // arrange
    const requestLogger = { warn: vi.fn() }

    // act
    await Business.customer(
      mockBusiness,
      { crn: '9123456789' },
      withServices({ dataSources, requestLogger })
    ).catch(() => {})

    // assert
    expect(requestLogger.warn).toHaveBeenCalledWith(
      'Could not find customer in business (organisation ID: mockId, CRN: ******6789)',
      expect.objectContaining({ code: 'RURALPAYMENTS_API_NOT_FOUND_001' })
    )
  })

  test('does not log the sbi or the full crn when the customer is not found', async () => {
    // arrange
    const requestLogger = { warn: vi.fn() }

    // act
    await Business.customer(
      mockBusiness,
      { crn: '9123456789' },
      withServices({ dataSources, requestLogger })
    ).catch(() => {})

    // assert
    const logged = JSON.stringify(requestLogger.warn.mock.calls)
    expect(logged).not.toContain('mockSbi')
    expect(logged).not.toContain('9123456789')
  })

  test('countyParishHoldings', async () => {
    dataSources.ruralPaymentsBusiness.getCountyParishHoldingsBySBI.mockImplementationOnce(
      async () => [
        {
          sbi: 'mockSbi',
          dt_insert: 'mockDtInsert1',
          dt_delete: 'mockDtDelete1',
          cph_number: 'mockCph1',
          parish: 'mockParish',
          species: 'mockSpecies',
          start_date: '2020-03-20T00:00:00:000+0100',
          end_date: '2021-03-20T00:00:00:000+0100',
          address: 'mockAddress',
          x: 123456,
          y: 654321
        }
      ]
    )

    expect(
      await Business.countyParishHoldings(
        { sbi: 'mockSbi' },
        undefined,
        withServices({
          dataSources
        })
      )
    ).toEqual([
      {
        address: 'mockAddress',
        cphNumber: 'mockCph1',
        endDate: '2021-03-20',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2020-03-20',
        xCoordinate: 123456,
        yCoordinate: 654321
      }
    ])

    expect(dataSources.ruralPaymentsBusiness.getCountyParishHoldingsBySBI).toHaveBeenCalledWith(
      'mockSbi'
    )
  })

  test('agreements', async () => {
    dataSources.ruralPaymentsBusiness.getAgreementsBySBI.mockImplementationOnce(async () => [
      {
        contract_id: 'mockContractId',
        agreement_name: 'mockAgreementName',
        status: 'mockStatus',
        contract_type: 'mockContractType',
        scheme_year: 'mockSchemeYear',
        start_date: '2020-01-01T00:00:00.000Z',
        end_date: '2020-12-31T00:00:00.000Z',
        payment_schedules: [
          {
            option_code: 'mockOptionCode',
            option_description: 'mockOptionDescription',
            commitment_group_start_date: '2020-01-01T00:00:00.000Z',
            commitment_group_end_date: '2020-12-31T00:00:00.000Z',
            year: '2020',
            sheet_name: 'mockSheetName',
            parcel_name: 'mockParcelName',
            action_area: 1654,
            action_mtl: 'mockActionMTL',
            action_units: 'mockActionUnits',
            parcel_total_area: 9876,
            payment_schedule_start_date: '2020-01-01T00:00:00.000Z',
            payment_schedule_end_date: '2020-12-31T00:00:00.000Z'
          }
        ]
      }
    ])

    const agreements = await Business.agreements(
      { sbi: 'mockSbi' },
      undefined,
      withServices({
        dataSources
      })
    )

    expect(agreements).toEqual([
      {
        contractId: 'mockContractId',
        name: 'mockAgreementName',
        status: 'mockStatus',
        contractType: 'mockContractType',
        schemeYear: 'mockSchemeYear',
        startDate: '2020-01-01T00:00:00.000Z',
        endDate: '2020-12-31T00:00:00.000Z',
        paymentSchedules: [
          {
            optionCode: 'mockOptionCode',
            optionDescription: 'mockOptionDescription',
            commitmentGroupStartDate: '2020-01-01T00:00:00.000Z',
            commitmentGroupEndDate: '2020-12-31T00:00:00.000Z',
            year: '2020',
            sheetName: 'mockSheetName',
            parcelName: 'mockParcelName',
            actionArea: 0.1654,
            actionMTL: 'mockActionMTL',
            actionUnits: 'mockActionUnits',
            parcelTotalArea: 0.9876,
            startDate: '2020-01-01T00:00:00.000Z',
            endDate: '2020-12-31T00:00:00.000Z'
          }
        ]
      }
    ])
  })

  test('info - internal gateway should return transformed business data when found', async () => {
    const organisationId = '1'
    const mockOrganisation = { id: '1', name: 'Test Farm' }

    dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue(mockOrganisation)

    const result = await Business.info(
      { organisationId },
      undefined,
      withServices({ dataSources, logger })
    )

    expect(dataSources.ruralPaymentsBusiness.getOrganisationById).toHaveBeenCalledWith(
      mockOrganisation.id
    )
    expect(result).toEqual({
      name: 'Test Farm',
      reference: undefined,
      vat: undefined,
      traderNumber: undefined,
      vendorNumber: undefined,
      additionalBusinessActivities: [],
      additionalSbis: [],
      address: {
        line1: undefined,
        line2: undefined,
        line3: undefined,
        line4: undefined,
        line5: undefined,
        pafOrganisationName: undefined,
        buildingNumberRange: undefined,
        buildingName: undefined,
        flatName: undefined,
        street: undefined,
        city: undefined,
        county: undefined,
        postalCode: undefined,
        country: undefined,
        uprn: undefined,
        dependentLocality: undefined,
        doubleDependentLocality: undefined,
        typeId: undefined
      },
      correspondenceAddress: null,
      correspondencePhone: { mobile: undefined, landline: undefined, fax: undefined },
      phone: { mobile: undefined, landline: undefined, fax: undefined },
      dateStartedFarming: null,
      email: { address: undefined, validated: undefined },
      correspondenceEmail: { address: undefined, validated: false },
      hasAdditionalBusinessActivities: false,
      hasLandInNorthernIreland: false,
      hasLandInScotland: false,
      hasLandInWales: false,
      isAccountablePeopleDeclarationCompleted: false,
      isCorrespondenceAsBusinessAddress: false,
      isFinancialToBusinessAddress: false,
      landConfirmed: false,
      lastUpdated: null,
      legalStatus: { code: undefined, type: undefined },
      type: { code: undefined, type: undefined },
      registrationNumbers: { companiesHouse: undefined, charityCommission: undefined },
      status: {
        locked: false,
        deactivated: false,
        confirmed: false
      }
    })
  })

  test('should handle errors from dataSource for internal gateway', async () => {
    const sbi = '823456789'
    const error = new Error('Database error')
    dataSources.ruralPaymentsBusiness.getOrganisationById.mockRejectedValue(error)

    await expect(
      Business.info({ sbi }, undefined, withServices({ dataSources, logger }))
    ).rejects.toThrow(error)
  })

  describe('applications', () => {
    test('should return applications list for specified SBI', async () => {
      dataSources.ruralPaymentsBusiness.getApplicationsBySBI.mockResolvedValueOnce([
        {
          sbi: 'mock-sbi',
          subject_id: 404,
          year: 2015,
          application_name: 'app name',
          module_code: 'module code',
          scheme: 'scheme',
          application_id: 101,
          status_code_p: 'code p',
          status_code_s: 'code s',
          status: 'status',
          submission_date: '2015-09-16T10:50:01:001+0100',
          portal_status_p: 'status p',
          portal_status_s: 'status s',
          portal_status: 'portal status',
          fg_active: 'Yes',
          transition_id: 187,
          transition_name: 'transition name',
          agreement_ref: '42,17, 111',
          application_history: [
            {
              transition_id: 187,
              transition_name: 'transition name',
              dt_transition: '2018-10-26T08:05:54:054+0100',
              check_status: 'check status'
            }
          ]
        }
      ])

      const applications = await Business.applications(
        { sbi: 'mock-sbi' },
        undefined,
        withServices({
          dataSources
        })
      )

      expect(applications).toEqual([
        {
          sbi: 'mock-sbi',
          id: 101,
          subjectId: 404,
          year: 2015,
          name: 'app name',
          moduleCode: 'module code',
          scheme: 'scheme',
          statusCodeP: 'code p',
          statusCodeS: 'code s',
          status: 'status',
          submissionDate: new Date('2015-09-16T10:50:01.001+0100').toISOString(),
          portalStatusP: 'status p',
          portalStatusS: 'status s',
          portalStatus: 'portal status',
          active: true,
          transitionId: 187,
          transitionName: 'transition name',
          agreementReferences: ['42', '17', '111'],
          transitionHistory: [
            {
              id: 187,
              name: 'transition name',
              timestamp: new Date('2018-10-26T08:05:54.054+0100').toISOString(),
              checkStatus: 'check status'
            }
          ]
        }
      ])
    })
  })

  describe('permittedFunctions', () => {
    const { getAuthorisedFunctionsByOrganisationId } = dataSources.ruralPaymentsBusiness

    test('maps each requested function to its upstream authorisation flag, in order', async () => {
      getAuthorisedFunctionsByOrganisationId.mockResolvedValueOnce({
        viewLand: true,
        amendBusinessDetails: false
      })

      const result = await Business.permittedFunctions(
        { organisationId: 'mockId' },
        { functions: ['viewLand', 'amendBusinessDetails'] },
        withServices({ dataSources })
      )

      expect(getAuthorisedFunctionsByOrganisationId).toHaveBeenCalledWith('mockId', [
        'viewLand',
        'amendBusinessDetails'
      ])
      expect(result).toEqual([
        { name: 'viewLand', permitted: true },
        { name: 'amendBusinessDetails', permitted: false }
      ])
    })

    test('defaults to not permitted when the upstream omits a requested function', async () => {
      getAuthorisedFunctionsByOrganisationId.mockResolvedValueOnce({
        viewLand: true
      })

      const result = await Business.permittedFunctions(
        { organisationId: 'mockId' },
        { functions: ['viewLand', 'someUnknownFunction'] },
        withServices({ dataSources })
      )

      expect(result).toEqual([
        { name: 'viewLand', permitted: true },
        { name: 'someUnknownFunction', permitted: false }
      ])
    })
  })

  describe('audit trail', () => {
    const info = { path: { key: 'business', typename: 'Query', prev: undefined } }

    test('info records a business entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValueOnce({
        id: '1',
        name: 'Test Farm'
      })

      await Business.info(mockBusiness, undefined, withServices({ dataSources, auditTrail }), info)

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'business',
        action: 'read',
        entityid: mockBusiness.sbi
      })
    })

    test('info does not record anything when a pre-resolved business info is already present', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await Business.info(
        { ...mockBusiness, info: { name: 'already resolved' } },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsBusiness.getOrganisationById).not.toHaveBeenCalled()
    })

    test('countyParishHoldings records a cph-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      dataSources.ruralPaymentsBusiness.getCountyParishHoldingsBySBI.mockResolvedValueOnce([])

      await Business.countyParishHoldings(
        { sbi: 'mockSbi' },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'cph-list',
        action: 'read',
        entityid: 'mockSbi'
      })
    })

    test('customers records a person-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await Business.customers(mockBusiness, null, withServices({ dataSources, auditTrail }), info)

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person-list',
        action: 'read',
        entityid: mockBusiness.sbi
      })
    })

    test('agreements records an agreement-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      dataSources.ruralPaymentsBusiness.getAgreementsBySBI.mockResolvedValueOnce([])

      await Business.agreements(
        { sbi: 'mockSbi' },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'agreement-list',
        action: 'read',
        entityid: 'mockSbi'
      })
    })

    test('applications records an application-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      dataSources.ruralPaymentsBusiness.getApplicationsBySBI.mockResolvedValueOnce([])

      await Business.applications(
        { sbi: 'mockSbi' },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'application-list',
        action: 'read',
        entityid: 'mockSbi'
      })
    })

    test('bankAccounts records the FRN as an account and a bank-account entity', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValueOnce('mockId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValueOnce({
        businessReference: 'mockFrn'
      })
      dataSources.ruralPaymentsBusiness.getExistingBankAccounts.mockResolvedValueOnce({
        accounts: []
      })

      await Business.bankAccounts(
        mockBusiness,
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'frn', 'mockFrn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'bank-account',
        action: 'read',
        entityid: 'mockFrn'
      })
    })

    test('bankAccounts still records the attempted bank-account entity when the FRN cannot be found', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValueOnce('mockId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValueOnce({
        businessReference: null
      })

      await expect(
        Business.bankAccounts(
          mockBusiness,
          undefined,
          withServices({ dataSources, auditTrail }),
          info
        )
      ).rejects.toThrow('FRN not found for business')

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'bank-account',
        action: 'read',
        entityid: undefined
      })
    })

    test('bankAccounts still records an attempted bank-account entity when the organisation lookup itself fails', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      dataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValueOnce('mockId')
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockRejectedValueOnce(
        new Error('upstream failure')
      )

      await expect(
        Business.bankAccounts(
          mockBusiness,
          undefined,
          withServices({ dataSources, auditTrail }),
          info
        )
      ).rejects.toThrow('upstream failure')

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'bank-account',
        action: 'read',
        entityid: undefined
      })
    })

    test('customer records a person-list entity keyed by sbi and crn/personId accounts', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      const result = await Business.customer(
        mockBusiness,
        { crn: '9638563942' },
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person-list',
        action: 'read',
        entityid: mockBusiness.sbi
      })
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9638563942')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 5263421)
      expect(result.sbi).toEqual(mockBusiness.sbi)
    })

    test('permittedFunctions records a permitted-function-list entity keyed by sbi', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      const { getAuthorisedFunctionsByOrganisationId } = dataSources.ruralPaymentsBusiness
      getAuthorisedFunctionsByOrganisationId.mockResolvedValueOnce({ viewLand: true })

      await Business.permittedFunctions(
        mockBusiness,
        { functions: ['viewLand'] },
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'permitted-function-list',
        action: 'read',
        entityid: mockBusiness.sbi
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValueOnce({
        id: '1',
        name: 'Test Farm'
      })

      await Business.info(mockBusiness, undefined, withServices({ dataSources }), info)
    })
  })
})

describe('BusinessCustomer', () => {
  test('permissionGroups', async () => {
    const customers = [
      {
        id: 5263421,
        firstName: 'Nicholas',
        lastName: 'SANGSTER',
        customerReference: '9638563942',
        confirmed: false,
        lastUpdatedOn: 1614108764000,
        role: 'Business Partner',
        privileges: [
          'Full permission - business',
          'Amend - land',
          'Amend - entitlement',
          'Submit - bps',
          'SUBMIT - BPS - SA',
          'AMEND - ENTITLEMENT - SA',
          'AMEND - LAND - SA'
        ]
      },
      {
        id: 5302028,
        firstName:
          'Ingrid Jerimire Klaufichus Limouhetta Mortimious Neuekind Orpheus Perimillian Quixillotrio Reviticlese',
        lastName: 'Cook',
        customerReference: '9477368292',
        confirmed: true,
        lastUpdatedOn: 1688626184383,
        role: 'Agent',
        privileges: [
          'Full permission - business',
          'SUBMIT - CS APP - SA',
          'SUBMIT - CS AGREE - SA',
          'Amend - land',
          'Amend - entitlement',
          'Submit - bps',
          'SUBMIT - BPS - SA',
          'AMEND - ENTITLEMENT - SA',
          'AMEND - LAND - SA',
          'Submit - cs app',
          'Submit - cs agree'
        ]
      },
      {
        id: 5311964,
        firstName: 'Trevor',
        lastName: 'Graham',
        customerReference: '9446747270',
        confirmed: true,
        lastUpdatedOn: 1689606545687,
        role: 'Agent',
        privileges: [
          'Full permission - business',
          'SUBMIT - CS APP - SA',
          'SUBMIT - CS AGREE - SA',
          'Amend - land',
          'Amend - entitlement',
          'Amend - bps',
          'AMEND - BPS - SA',
          'AMEND - ENTITLEMENT - SA',
          'AMEND - LAND - SA',
          'Submit - cs app',
          'Submit - cs agree'
        ]
      },
      {
        id: 5331098,
        firstName: 'Marcus',
        lastName: 'Twigden',
        customerReference: '9804081228',
        confirmed: true,
        lastUpdatedOn: 1699870896103,
        role: 'Agent',
        privileges: [
          'Full permission - business',
          'SUBMIT - CS APP - SA',
          'SUBMIT - CS AGREE - SA',
          'Amend - land',
          'Amend - entitlement',
          'Submit - bps',
          'SUBMIT - BPS - SA',
          'AMEND - ENTITLEMENT - SA',
          'AMEND - LAND - SA',
          'Submit - cs app',
          'Submit - cs agree',
          'ELM_APPLICATION_SUBMIT'
        ]
      },
      {
        id: 5778203,
        firstName: 'Oliver',
        lastName: 'Colwill',
        customerReference: '9148241575',
        confirmed: true,
        lastUpdatedOn: 1707841972541,
        role: 'Agent',
        privileges: [
          'Full permission - business',
          'SUBMIT - CS APP - SA',
          'SUBMIT - CS AGREE - SA',
          'Amend - land',
          'Amend - entitlement',
          'Submit - bps',
          'SUBMIT - BPS - SA',
          'AMEND - ENTITLEMENT - SA',
          'AMEND - LAND - SA',
          'Submit - cs app',
          'Submit - cs agree',
          'ELM_APPLICATION_NO_ACCESS'
        ]
      }
    ]
    for (const customer of customers) {
      const transformed = transformBusinessCustomerPrivilegesToPermissionGroups(
        customer.privileges,
        dataSources.permissions.getPermissionGroups()
      )

      expect(
        await BusinessCustomer.permissionGroups(
          {
            privileges: customer.privileges
          },
          null,
          withServices({
            dataSources
          })
        )
      ).toEqual(transformed)
    }
  })

  test('permissionGroups records a permission-list entity without duplicating account fields recorded by Business.customer', async () => {
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'business', typename: 'Query', prev: undefined } }

    await BusinessCustomer.permissionGroups(
      { privileges: [], sbi: 'mockSbi', crn: 'mockCrn', personId: 'mockPersonId' },
      null,
      withServices({ dataSources, auditTrail }),
      info
    )

    expect(auditTrail.recordAccount).not.toHaveBeenCalled()
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission-list',
      action: 'read',
      entityid: 'mockSbi-mockCrn'
    })
  })
})
