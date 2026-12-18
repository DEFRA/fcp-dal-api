import { describe, expect, test } from 'vitest'
import { Permissions } from '../../../../app/data-sources/static/permissions.js'
import {
  transformAgreements,
  transformApplications,
  transformBankChangeInputToSubmission,
  transformBusinessCustomerPrivilegesToPermissionGroups,
  transformBusinessDetailsToOrgDetailsCreate,
  transformBusinessDetailsToOrgDetailsUpdate,
  transformCountyParishHoldings,
  transformOrganisationCustomer,
  transformOrganisationCustomers,
  transformOrganisationSearchResult,
  transformPermissionGroupsToBusinessCustomerPrivileges
} from '../../../../app/transformers/rural-payments/business.js'

import { buildPermissionsFromIdsAndLevels } from '../../../test-helpers/permissions.js'

const baseInput = {
  name: 'EXAMPLE FARMS LTD 2',
  address: {
    withoutUprn: {
      pafOrganisationName: 'pafOrganisationName',
      line1: 'line1',
      line2: 'line2',
      line3: 'line3',
      line4: 'line4',
      line5: 'line5',
      buildingNumberRange: 'buildingNumberRange',
      buildingName: 'EXAMPLE HALL',
      flatName: null,
      street: 'street',
      city: 'EXAMPLETOWN',
      county: null,
      postalCode: '12312312',
      country: 'United Kingdom',
      uprn: '123123123', // sfd-id-check: allow
      dependentLocality: 'EXAMPLE LOCALITY',
      doubleDependentLocality: null
    }
  },
  correspondenceAddress: {
    withoutUprn: {
      pafOrganisationName: 'c pafOrganisationName',
      line1: 'c line1',
      line2: 'c line2',
      line3: 'c line3',
      line4: 'c line4',
      line5: 'c line5',
      buildingNumberRange: 'buildingNumberRange',
      buildingName: 'buildingName',
      flatName: 'flatName',
      street: 'street',
      city: 'city',
      county: 'county',
      postalCode: '1231231',
      country: 'USA',
      uprn: '12345678902',
      dependentLocality: 'EXAMPLE LOCALITY',
      doubleDependentLocality: 'doubleDependentLocality'
    }
  },
  phone: {
    mobile: '07700900001',
    landline: '01632960001'
  },
  email: {
    address: 'examplefarmsltd@example.com.test'
  },
  correspondenceEmail: {
    address: 'examplefarmsltd@example.com.123'
  },
  correspondencePhone: {
    mobile: '07111222333',
    landline: '01225111222'
  },
  isCorrespondenceAsBusinessAddress: false,
  vat: '123456789' // sfd-id-check: allow
}

describe('Business transformer', () => {
  test('#transformOrganisationCustomers', () => {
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

    const transformedCustomers = customers.map((customer) => {
      return {
        personId: customer.id,
        firstName: customer.firstName,
        lastName: customer.lastName,
        crn: customer.customerReference,
        role: customer.role,
        privileges: customer.privileges
      }
    })

    expect(transformOrganisationCustomers(customers)).toEqual(transformedCustomers)
  })

  test('#transformOrganisationCustomers threads the given sbi onto every customer', () => {
    const customers = [
      { id: 1, firstName: 'A', lastName: 'One', customerReference: '111', privileges: [] },
      { id: 2, firstName: 'B', lastName: 'Two', customerReference: '222', privileges: [] }
    ]

    expect(transformOrganisationCustomers(customers, '823456789')).toEqual([
      expect.objectContaining({ personId: 1, sbi: '823456789' }),
      expect.objectContaining({ personId: 2, sbi: '823456789' })
    ])
  })

  test('#transformOrganisationCustomer includes the given sbi', () => {
    const customer = {
      id: 1,
      firstName: 'A',
      lastName: 'One',
      customerReference: '111',
      role: 'Business Partner',
      privileges: []
    }

    expect(transformOrganisationCustomer(customer, '823456789')).toEqual({
      personId: 1,
      firstName: 'A',
      lastName: 'One',
      crn: '111',
      role: 'Business Partner',
      privileges: [],
      sbi: '823456789'
    })
  })

  test('#transformOrganisationCustomer sbi is undefined when not provided', () => {
    const customer = {
      id: 1,
      firstName: 'A',
      lastName: 'One',
      customerReference: '111',
      role: 'Business Partner',
      privileges: []
    }

    expect(transformOrganisationCustomer(customer).sbi).toBeUndefined()
  })

  const permissionGroups = new Permissions().getPermissionGroups()
  const expectedPermissions = buildPermissionsFromIdsAndLevels([
    [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ],
    [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ],
    [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'AMEND' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ],
    [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'SUBMIT' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ],
    [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ]
  ])

  test('#transformBusinessCustomerPrivilegesToPermissionGroups', () => {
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

    const transformedPermissionGroups = customers.map((customer) => {
      return transformBusinessCustomerPrivilegesToPermissionGroups(
        customer.privileges,
        permissionGroups
      )
    })

    expect(transformedPermissionGroups).toEqual(expectedPermissions)
  })

  test('#transformPermissionGroupsToBusinessCustomerPrivileges', () => {
    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [{ id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' }],
        permissionGroups
      )
    ).toEqual(['Full permission - business'])

    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [{ id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' }],
        permissionGroups
      )
    ).toEqual(['Submit - bps'])

    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [{ id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'VIEW' }],
        permissionGroups
      )
    ).toEqual(['VIEW - CS APP'])

    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
          { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
          { id: 'ENTITLEMENTS', level: 'AMEND' },
          { id: 'LAND_DETAILS', level: 'AMEND' }
        ],
        permissionGroups
      )
    ).toEqual(['Submit - bps', 'Full permission - business', 'Amend - entitlement', 'Amend - land'])
  })

  test('#transformPermissionGroupsToBusinessCustomerPrivileges handles empty and unmatched permissions', () => {
    expect(transformPermissionGroupsToBusinessCustomerPrivileges([], permissionGroups)).toEqual([])
    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [{ id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' }],
        permissionGroups
      )
    ).toEqual([])
    expect(
      transformPermissionGroupsToBusinessCustomerPrivileges(
        [{ id: 'LAND_DETAILS', level: 'FULL_PERMISSION' }],
        permissionGroups
      )
    ).toEqual([])
  })

  test('#transformPermissionGroupsToBusinessCustomerPrivileges is the inverse of transformBusinessCustomerPrivilegesToPermissionGroups', () => {
    const permissions = [
      { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
      { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' },
      { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' },
      { id: 'ENTITLEMENTS', level: 'AMEND' },
      { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'SUBMIT' },
      { id: 'LAND_DETAILS', level: 'AMEND' }
    ]
    const [expected] = buildPermissionsFromIdsAndLevels([permissions])
    const privileges = transformPermissionGroupsToBusinessCustomerPrivileges(
      permissions,
      permissionGroups
    )

    expect(
      transformBusinessCustomerPrivilegesToPermissionGroups(privileges, permissionGroups)
    ).toEqual(expected)
  })

  test('#transformCountyParishHoldings sorts CPH numbers numerically by county, parish, and holding', () => {
    const mockData = [
      {
        cph_number: '02/100/00001',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2020-03-20T00:00:00:000Z',
        end_date: '2021-03-20T00:00:00:000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      },
      {
        cph_number: '01/234/56789',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2018-03-20T00:00:00:000Z',
        end_date: '2019-03-20T00:00:00:000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      },
      {
        cph_number: '01/234/12345',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2019-04-15T00:00:00:000Z',
        end_date: '2020-04-15T00:00:00:000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      },
      {
        cph_number: '01/100/99999',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2021-04-15T00:00:00:000Z',
        end_date: '2022-04-15T00:00:00:000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      }
    ]

    expect(transformCountyParishHoldings(mockData)).toEqual([
      {
        cphNumber: '01/100/99999',
        endDate: '2022-04-15',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2021-04-15',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      },
      {
        cphNumber: '01/234/12345',
        endDate: '2020-04-15',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2019-04-15',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      },
      {
        cphNumber: '01/234/56789',
        endDate: '2019-03-20',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2018-03-20',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      },
      {
        cphNumber: '02/100/00001',
        endDate: '2021-03-20',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2020-03-20',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      }
    ])
  })

  test('#transformCountyParishHoldings sorts by start_date descending', () => {
    const mockData = [
      {
        cph_number: '02/100/00001',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2020-01-01T00:00:00.000Z',
        end_date: '2020-12-31T00:00:00.000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      },
      {
        cph_number: '02/100/00001',
        parish: 'mockParish',
        species: 'mockSpecies',
        start_date: '2021-01-01T00:00:00.000Z',
        end_date: '2021-12-31T00:00:00.000Z',
        x: 'mockX',
        y: 'mockY',
        address: 'mockAddress'
      }
    ]

    expect(transformCountyParishHoldings(mockData)).toEqual([
      {
        cphNumber: '02/100/00001',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2021-01-01',
        endDate: '2021-12-31',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      },
      {
        cphNumber: '02/100/00001',
        parish: 'mockParish',
        species: 'mockSpecies',
        startDate: '2020-01-01',
        endDate: '2020-12-31',
        xCoordinate: 'mockX',
        yCoordinate: 'mockY',
        address: 'mockAddress'
      }
    ])
  })

  test('#transformCountyParishHoldings returns `null` if not array', () => {
    expect(transformCountyParishHoldings('')).toEqual(null)
    expect(transformCountyParishHoldings()).toEqual(null)
    expect(transformCountyParishHoldings({})).toEqual(null)
    expect(transformCountyParishHoldings(1)).toEqual(null)
    expect(transformCountyParishHoldings(null)).toEqual(null)
    expect(transformCountyParishHoldings(undefined)).toEqual(null)
  })

  test('#transformCountyParishHoldings returns empty array', () => {
    expect(transformCountyParishHoldings([])).toEqual([])
  })

  test('#transformCountyParishHoldings handles null values', () => {
    expect(
      transformCountyParishHoldings([
        {
          cph_number: null,
          parish: null,
          species: null,
          start_date: null,
          end_date: null,
          x: null,
          y: null,
          address: null
        }
      ])
    ).toEqual([
      {
        address: null,
        cphNumber: null,
        endDate: null,
        parish: null,
        species: null,
        startDate: null,
        xCoordinate: null,
        yCoordinate: null
      }
    ])
  })

  test('#transformAgreements', () => {
    const mockData = [
      {
        contract_id: '123',
        agreement_name: 'mockAgreement',
        status: 'mockStatus',
        contract_type: 'mockContractType',
        scheme_year: 'mockSchemeYear',
        start_date: '2020-06-01T01:00:00:000+0100',
        end_date: '2020-12-31T00:00:00:000+0000',
        payment_schedules: [
          {
            option_code: 'mockOptionCode',
            option_description: 'mockOptionDescription',
            commitment_group_start_date: '2020-01-01T01:00:00:000+0100',
            commitment_group_end_date: '2020-12-31T00:00:00:000+0000',
            year: '2020',
            sheet_name: 'mockSheetName',
            parcel_name: 'mockParcelName',
            action_area: 1000,
            action_mtl: 'mockActionMTL',
            action_units: 'mockActionUnits',
            parcel_total_area: 100,
            payment_schedule_start_date: '2020-01-01T00:00:00:000+0100',
            payment_schedule_end_date: '2020-12-31T00:00:00:000+0100'
          }
        ]
      }
    ]

    expect(transformAgreements(mockData)).toEqual([
      {
        contractId: '123',
        name: 'mockAgreement',
        status: 'mockStatus',
        contractType: 'mockContractType',
        schemeYear: 'mockSchemeYear',
        startDate: '2020-06-01T00:00:00.000Z',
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
            actionArea: 0.1,
            actionMTL: 'mockActionMTL',
            actionUnits: 'mockActionUnits',
            parcelTotalArea: 0.01,
            startDate: '2019-12-31T23:00:00.000Z',
            endDate: '2020-12-30T23:00:00.000Z'
          }
        ]
      }
    ])
  })

  describe('#transformApplications', () => {
    test('should transform application data correctly', () => {
      const mockApplications = [
        {
          sbi: '12345',
          application_id: 'app123',
          subject_id: 'subj123',
          year: 2025,
          application_name: 'Test Application',
          module_code: 'module123',
          scheme: 'Test Scheme',
          status_code_p: 'PENDING',
          status_code_s: 'SUBMITTED',
          status: 'IN_PROGRESS',
          submission_date: '2025-07-11T15:11:12:000Z',
          portal_status_p: 'ACTIVE',
          portal_status_s: 'INACTIVE',
          portal_status: 'ACTIVE',
          fg_active: 'Yes',
          transition_id: 1,
          transition_name: 'Submitted',
          agreement_ref: '42,17, 111',
          application_history: [
            {
              transition_id: 1,
              transition_name: 'Submitted',
              dt_transition: '2025-07-11T15:11:12:000Z',
              check_status: 'Checked'
            }
          ]
        },
        {
          sbi: 12345,
          application_id: 123,
          submissionDate: null,
          fg_active: null,
          agreement_ref: null,
          application_history: null
        },
        {
          sbi: 12345,
          application_id: 1234,
          fg_active: 'no'
        }
      ]

      expect(transformApplications(mockApplications)).toEqual([
        {
          sbi: '12345',
          id: 'app123',
          subjectId: 'subj123',
          year: 2025,
          name: 'Test Application',
          moduleCode: 'module123',
          scheme: 'Test Scheme',
          statusCodeP: 'PENDING',
          statusCodeS: 'SUBMITTED',
          status: 'IN_PROGRESS',
          submissionDate: '2025-07-11T15:11:12.000Z',
          portalStatusP: 'ACTIVE',
          portalStatusS: 'INACTIVE',
          portalStatus: 'ACTIVE',
          active: true,
          transitionId: 1,
          transitionName: 'Submitted',
          agreementReferences: ['42', '17', '111'],
          transitionHistory: [
            {
              id: 1,
              name: 'Submitted',
              timestamp: '2025-07-11T15:11:12.000Z',
              checkStatus: 'Checked'
            }
          ]
        },
        {
          sbi: 12345,
          id: 123,
          subjectId: undefined,
          year: undefined,
          name: undefined,
          moduleCode: undefined,
          scheme: undefined,
          statusCodeP: undefined,
          statusCodeS: undefined,
          status: undefined,
          submissionDate: null,
          portalStatusP: undefined,
          portalStatusS: undefined,
          portalStatus: undefined,
          active: false,
          transitionId: undefined,
          transitionName: undefined,
          agreementReferences: [],
          transitionHistory: []
        },
        {
          sbi: 12345,
          id: 1234,
          subjectId: undefined,
          year: undefined,
          name: undefined,
          moduleCode: undefined,
          scheme: undefined,
          statusCodeP: undefined,
          statusCodeS: undefined,
          status: undefined,
          submissionDate: null,
          portalStatusP: undefined,
          portalStatusS: undefined,
          portalStatus: undefined,
          active: false,
          transitionId: undefined,
          transitionName: undefined,
          agreementReferences: [],
          transitionHistory: []
        }
      ])
    })
  })
})

describe('#transformBusinessDetailsToOrgDetailsUpdate', () => {
  test('transforms base input correctly', () => {
    const result = transformBusinessDetailsToOrgDetailsUpdate(baseInput)
    expect(result).toEqual({
      name: 'EXAMPLE FARMS LTD 2',
      address: {
        address1: 'line1',
        address2: 'line2',
        address3: 'line3',
        address4: 'line4',
        address5: 'line5',
        pafOrganisationName: 'pafOrganisationName',
        flatName: null,
        buildingNumberRange: 'buildingNumberRange',
        buildingName: 'EXAMPLE HALL',
        street: 'street',
        city: 'EXAMPLETOWN',
        county: null,
        postalCode: '12312312',
        country: 'United Kingdom',
        uprn: '123123123', // sfd-id-check: allow
        dependentLocality: 'EXAMPLE LOCALITY',
        doubleDependentLocality: null,
        addressTypeId: undefined
      },
      correspondenceAddress: {
        address1: 'c line1',
        address2: 'c line2',
        address3: 'c line3',
        address4: 'c line4',
        address5: 'c line5',
        dependentLocality: 'EXAMPLE LOCALITY',
        pafOrganisationName: 'c pafOrganisationName',
        doubleDependentLocality: 'doubleDependentLocality',
        buildingName: 'buildingName',
        buildingNumberRange: 'buildingNumberRange',
        city: 'city',
        country: 'USA',
        county: 'county',
        flatName: 'flatName',
        postalCode: '1231231',
        street: 'street',
        uprn: '12345678902',
        addressTypeId: undefined
      },
      isCorrespondenceAsBusinessAddr: false,
      email: 'examplefarmsltd@example.com.test',
      landline: '01632960001',
      mobile: '07700900001',
      correspondenceEmail: 'examplefarmsltd@example.com.123',
      correspondenceLandline: '01225111222',
      correspondenceMobile: '07111222333',
      taxRegistrationNumber: '123456789' // sfd-id-check: allow
    })
  })

  test('handles undefined and null in nested correspondence fields', () => {
    const input = {
      ...baseInput,
      correspondenceAddress: null,
      isCorrespondenceAsBusinessAddr: false,
      correspondenceEmail: { address: null },
      correspondencePhone: { mobile: null, landline: undefined }
    }
    const result = transformBusinessDetailsToOrgDetailsUpdate(input)
    expect(result.correspondenceAddress).toBeUndefined()
    expect(result.isCorrespondenceAsBusinessAddr).toBe(false)
    expect(result.correspondenceEmail).toBeNull()
    expect(result.correspondenceLandline).toBeUndefined()
    expect(result.correspondenceMobile).toBeNull()
  })

  test('handles missing address nested fields', () => {
    const input = {
      ...baseInput,
      address: {
        withoutUprn: {
          ...baseInput.address.withoutUprn,
          line3: undefined,
          line4: undefined,
          pafOrganisationName: undefined,
          typeId: undefined
        }
      }
    }
    const result = transformBusinessDetailsToOrgDetailsUpdate(input)
    expect(result.address.address3).toBeUndefined()
    expect(result.address.address4).toBeUndefined()
    expect(result.address.pafOrganisationName).toBeUndefined()
    expect(result.address.addressTypeId).toBeUndefined()
  })

  test('handles missing phone nested fields', () => {
    const input = {
      ...baseInput,
      phone: {
        mobile: undefined,
        landline: undefined
      }
    }
    const result = transformBusinessDetailsToOrgDetailsUpdate(input)
    expect(result.mobile).toBeUndefined()
    expect(result.landline).toBeUndefined()
  })
})

describe('#transformBusinessDetailsToOrgDetailsCreate', () => {
  const businessCreateInput = {
    name: 'Acme Farms Ltd',
    reference: undefined,
    vat: '123456789', // sfd-id-check: allow
    traderNumber: 'TR12345',
    vendorNumber: 'VN67890',
    address: {
      withoutUprn: {
        line1: '1 Farm Lane',
        line2: 'Rural Area',
        line3: undefined,
        line4: undefined,
        line5: undefined,
        pafOrganisationName: undefined,
        buildingNumberRange: undefined,
        buildingName: undefined,
        flatName: undefined,
        street: undefined,
        city: 'Farmville',
        county: undefined,
        postalCode: 'FV1 2AB',
        country: 'UK',
        uprn: undefined,
        dependentLocality: undefined,
        doubleDependentLocality: undefined,
        typeId: undefined
      }
    },
    correspondenceAddress: {
      withoutUprn: {
        line1: 'PO Box 123',
        line2: undefined,
        line3: undefined,
        line4: undefined,
        line5: undefined,
        pafOrganisationName: undefined,
        buildingNumberRange: undefined,
        buildingName: undefined,
        flatName: undefined,
        street: undefined,
        city: 'Farmville',
        county: undefined,
        postalCode: 'FV1 2AB',
        country: 'UK',
        uprn: undefined,
        dependentLocality: undefined,
        doubleDependentLocality: undefined,
        typeId: undefined
      }
    },
    phone: {
      mobile: '+441234567891',
      landline: '+441234567890',
      fax: undefined
    },
    correspondencePhone: {
      mobile: undefined,
      landline: '+441234567892',
      fax: undefined
    },
    email: {
      address: 'info@acmefarms.co.uk',
      validated: undefined
    },
    correspondenceEmail: {
      address: 'correspondence@acmefarms.co.uk',
      validated: false
    },
    legalStatus: {
      code: 1,
      type: undefined
    },
    type: {
      code: 2,
      type: undefined
    },
    registrationNumbers: {
      companiesHouse: '12345678',
      charityCommission: '87654321'
    },
    additionalSbis: [],
    isAccountablePeopleDeclarationCompleted: false,
    dateStartedFarming: new Date('2021-05-27T12:46:17.305Z'),
    lastUpdated: null,
    landConfirmed: true,
    isFinancialToBusinessAddress: false,
    isCorrespondenceAsBusinessAddress: false,
    hasLandInNorthernIreland: false,
    hasLandInScotland: false,
    hasLandInWales: false,
    hasAdditionalBusinessActivities: false,
    additionalBusinessActivities: [],
    status: {
      locked: false,
      deactivated: false,
      confirmed: false
    }
  }

  test('transforms base input correctly', () => {
    const result = transformBusinessDetailsToOrgDetailsCreate(businessCreateInput)
    expect(result).toEqual({
      name: 'Acme Farms Ltd',
      address: {
        address1: '1 Farm Lane',
        address2: 'Rural Area',
        address3: undefined,
        address4: undefined,
        address5: undefined,
        pafOrganisationName: undefined,
        buildingNumberRange: undefined,
        buildingName: undefined,
        flatName: undefined,
        street: undefined,
        city: 'Farmville',
        county: undefined,
        postalCode: 'FV1 2AB',
        country: 'UK',
        uprn: undefined,
        dependentLocality: undefined,
        doubleDependentLocality: undefined,
        addressTypeId: undefined
      },
      correspondenceAddress: {
        address1: 'PO Box 123',
        address2: undefined,
        address3: undefined,
        address4: undefined,
        address5: undefined,
        pafOrganisationName: undefined,
        buildingNumberRange: undefined,
        buildingName: undefined,
        flatName: undefined,
        street: undefined,
        city: 'Farmville',
        county: undefined,
        postalCode: 'FV1 2AB',
        country: 'UK',
        uprn: undefined,
        dependentLocality: undefined,
        doubleDependentLocality: undefined,
        addressTypeId: undefined
      },
      isCorrespondenceAsBusinessAddr: false,
      email: 'info@acmefarms.co.uk',
      landline: '+441234567890',
      mobile: '+441234567891',
      correspondenceEmail: 'correspondence@acmefarms.co.uk',
      correspondenceLandline: '+441234567892',
      companiesHouseRegistrationNumber: '12345678',
      charityCommissionRegistrationNumber: '87654321',
      dateStartedFarming: '2021-05-27T12:46:17.305Z',
      landConfirmed: true,
      traderNumber: 'TR12345',
      vendorNumber: 'VN67890',
      taxRegistrationNumber: '123456789' // sfd-id-check: allow
    })
  })
})

describe('#transformBankChangeInputToSubmission', () => {
  const baseIds = {
    organisationId: '5583781',
    personId: '5020949',
    frn: '10014489653'
  }

  const ukBusinessInput = {
    sbi: '810405990',
    crn: '9100209492',
    account: {
      ukBusiness: {
        accountHolderName: 'Acme Farms Ltd',
        accountNumber: '14345678',
        bankName: 'Acme Bank',
        sortCode: '123456',
        currency: 'GBP'
      }
    }
  }

  test('builds the upstream submission payload from a ukBusiness variant', () => {
    const now = new Date(Date.UTC(2026, 4, 2, 14, 12, 11))

    expect(transformBankChangeInputToSubmission(ukBusinessInput, baseIds, now)).toEqual({
      organisationId: '5583781',
      personId: '5020949',
      sbi: '810405990',
      frn: '10014489653',
      crn: '9100209492',
      submissionDateTime: '2026-05-02 14:12:11',
      account: {
        accountType: 'UK_BUSINESS',
        name: 'Acme Farms Ltd',
        number: '14345678',
        iban: undefined,
        buildingSocietyRollNumber: undefined,
        bank: {
          name: 'Acme Bank',
          sortCode: '123456',
          swiftCode: undefined
        }
      },
      country: {
        code: undefined,
        currency: 'GBP'
      }
    })
  })

  test('composes name from forename and surname for personal variants', () => {
    const submission = transformBankChangeInputToSubmission(
      {
        sbi: '810405990',
        crn: '9100209492',
        account: {
          ukPersonal: {
            forename: 'John',
            surname: 'Doe',
            accountNumber: '14345678',
            bankName: 'Acme Bank',
            sortCode: '123456',
            currency: 'GBP'
          }
        }
      },
      baseIds,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
    )

    expect(submission.account).toMatchObject({
      accountType: 'UK_PERSONAL',
      name: 'John Doe'
    })
  })

  test('passes building society roll number through for ukBusinessBuildingSociety', () => {
    const submission = transformBankChangeInputToSubmission(
      {
        sbi: '810405990',
        crn: '9100209492',
        account: {
          ukBusinessBuildingSociety: {
            accountHolderName: 'Acme Farms Ltd',
            accountNumber: '14345678',
            rollNumber: '2123414',
            bankName: 'Nationwide',
            sortCode: '123456',
            currency: 'GBP'
          }
        }
      },
      baseIds,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
    )

    expect(submission.account).toMatchObject({
      accountType: 'UK_BUSINESS',
      buildingSocietyRollNumber: '2123414'
    })
  })

  test('populates iban, country code and swift for EU variants', () => {
    const submission = transformBankChangeInputToSubmission(
      {
        sbi: '810405990',
        crn: '9100209492',
        account: {
          euPersonal: {
            forename: 'John',
            surname: 'Doe',
            accountNumber: '14345678',
            iban: 'PT392831273127334616',
            countryCode: 'IRL',
            currency: 'EUR',
            bankName: 'Banco Acme',
            sortCode: '12345678',
            swiftCode: 'BARCGB22'
          }
        }
      },
      baseIds,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
    )

    expect(submission.account).toMatchObject({
      accountType: 'EU',
      name: 'John Doe',
      iban: 'PT392831273127334616',
      bank: { swiftCode: 'BARCGB22' }
    })
    expect(submission.country).toEqual({ code: 'IRL', currency: 'EUR' })
  })

  test.each([
    ['ukBusiness', 'UK_BUSINESS'],
    ['ukPersonal', 'UK_PERSONAL'],
    ['ukBusinessBuildingSociety', 'UK_BUSINESS'],
    ['ukPersonalBuildingSociety', 'UK_PERSONAL'],
    ['euBusiness', 'EU'],
    ['euPersonal', 'EU']
  ])('maps %s variant to upstream account type %s', (variant, upstreamType) => {
    const variantInput = {
      accountHolderName: 'Acme Farms Ltd',
      forename: 'John',
      surname: 'Doe',
      accountNumber: '14345678',
      iban: 'PT392831273127334616',
      countryCode: 'IRL',
      currency: 'GBP',
      bankName: 'Acme Bank',
      sortCode: '123456'
    }
    const submission = transformBankChangeInputToSubmission(
      {
        sbi: '810405990',
        crn: '9100209492',
        account: { [variant]: variantInput }
      },
      baseIds,
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
    )

    expect(submission.account.accountType).toBe(upstreamType)
  })

  test('throws when the account variant is not recognised', () => {
    expect(() =>
      transformBankChangeInputToSubmission(
        {
          sbi: '810405990',
          crn: '9100209492',
          account: { martianBusiness: { accountHolderName: 'Acme Farms Ltd' } }
        },
        baseIds,
        new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
      )
    ).toThrow('Unknown bank account variant: martianBusiness')
  })

  test('coerces sbi, crn and frn to strings', () => {
    const submission = transformBankChangeInputToSubmission(
      { ...ukBusinessInput, sbi: 810405990, crn: 9100209492 },
      { organisationId: '5583781', personId: '5020949', frn: 10014489653 },
      new Date(Date.UTC(2026, 0, 1, 0, 0, 0))
    )

    expect(submission).toMatchObject({
      sbi: '810405990',
      crn: '9100209492',
      frn: '10014489653'
    })
  })
})

describe('#transformOrganisationSearchResult', () => {
  test('transforms a full organisation search result', () => {
    const result = transformOrganisationSearchResult({
      id: 5565448,
      name: 'EXAMPLE FARMS LTD',
      sbi: 890000004,
      additionalSbiIds: [890000003],
      confirmed: true,
      lastUpdatedOn: 1614108764000,
      landConfirmed: true,
      deactivated: false,
      locked: true,
      address: { address1: 'line 1', postalCode: 'AB12 3CD' },
      correspondenceAddress: { address1: 'c line 1', postalCode: 'CD34 5EF' },
      isFinancialToBusinessAddr: null,
      isCorrespondenceAsBusinessAddr: false
    })

    expect(result).toEqual({
      organisationId: '5565448',
      sbi: '890000004',
      name: 'EXAMPLE FARMS LTD',
      additionalSbis: [890000003],
      address: expect.objectContaining({ line1: 'line 1', postalCode: 'AB12 3CD' }),
      correspondenceAddress: expect.objectContaining({
        line1: 'c line 1',
        postalCode: 'CD34 5EF'
      }),
      isFinancialToBusinessAddress: false,
      isCorrespondenceAsBusinessAddress: false,
      landConfirmed: true,
      lastUpdated: new Date(1614108764000),
      status: { locked: true, deactivated: false, confirmed: true }
    })
  })

  test('handles null/missing optional fields', () => {
    const result = transformOrganisationSearchResult({
      id: 1,
      name: 'Farm',
      sbi: 823456789,
      additionalSbiIds: null,
      address: null,
      correspondenceAddress: null,
      lastUpdatedOn: null
    })

    expect(result).toMatchObject({
      organisationId: '1',
      sbi: '823456789',
      additionalSbis: [],
      address: null,
      correspondenceAddress: null,
      lastUpdated: null,
      status: { locked: false, deactivated: false, confirmed: false }
    })
  })

  test('handles undefined data', () => {
    expect(transformOrganisationSearchResult(undefined)).toEqual({
      organisationId: undefined,
      sbi: undefined,
      name: undefined,
      additionalSbis: [],
      address: null,
      correspondenceAddress: null,
      isFinancialToBusinessAddress: false,
      isCorrespondenceAsBusinessAddress: false,
      landConfirmed: false,
      lastUpdated: null,
      status: { locked: false, deactivated: false, confirmed: false }
    })
  })

  test('handles defined data with all fields undefined', () => {
    expect(transformOrganisationSearchResult({})).toEqual({
      organisationId: undefined,
      sbi: undefined,
      name: undefined,
      additionalSbis: [],
      address: null,
      correspondenceAddress: null,
      isFinancialToBusinessAddress: false,
      isCorrespondenceAsBusinessAddress: false,
      landConfirmed: false,
      lastUpdated: null,
      status: { locked: false, deactivated: false, confirmed: false }
    })
  })
})
