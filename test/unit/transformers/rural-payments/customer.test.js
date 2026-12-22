import { describe, expect, test } from 'vitest'
import { Permissions } from '../../../../app/data-sources/static/permissions.js'
import {
  ruralPaymentsPortalCustomerTransformer,
  transformBusinessCustomerToCustomerPermissionGroups,
  transformBusinessCustomerToCustomerRole,
  transformCustomerDuplicateInputToPersonDuplicateRequest,
  transformCustomerUpdateInputToPersonUpdate,
  transformPersonDuplicateToCustomerDuplicate,
  transformPersonSearchResult,
  transformPersonSummaryToCustomerAuthorisedBusinesses
} from '../../../../app/transformers/rural-payments/customer.js'

import {
  buildPermissionsFromIdsAndLevels,
  getPermissionFunctionsFromIdAndLevel
} from '../../../test-helpers/permissions.js'

describe('Customer transformer', () => {
  test('#transformBusinessCustomerToCustomerRole', () => {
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

    const customer = customers[0]

    const transformedRole = transformBusinessCustomerToCustomerRole(
      customer.customerReference,
      customers
    )

    expect(transformedRole).toEqual('Business Partner')
  })

  test('#transformPersonSummaryToCustomerAuthorisedBusinesses', () => {
    const data = [
      {
        id: '5625145',
        name: 'Sam Example Farm',
        sbi: 890000004,
        additionalSbiIds: [],
        confirmed: true,
        lastUpdatedOn: null,
        landConfirmed: null,
        deactivated: false,
        locked: false,
        unreadNotificationCount: 3,
        readNotificationCount: 0
      }
    ]

    const personId = '5302028'
    const crn = '9866159801'

    const transformed = transformPersonSummaryToCustomerAuthorisedBusinesses(
      { personId, crn },
      data
    )

    expect(transformed).toEqual([
      {
        name: data[0].name,
        sbi: data[0].sbi,
        organisationId: data[0].id,
        personId,
        crn
      }
    ])
  })

  describe('#transformBusinessCustomerToCustomerPermissionGroups', () => {
    const permissionGroups = new Permissions().getPermissionGroups()

    test('should fail with NO_ACCESS if no customers', () => {
      const transformedPermissionGroups = transformBusinessCustomerToCustomerPermissionGroups(
        'crn',
        [],
        permissionGroups
      )

      const [permissions] = buildPermissionsFromIdsAndLevels([
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS' },
          { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'ENTITLEMENTS', level: 'NO_ACCESS' },
          { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'LAND_DETAILS', level: 'NO_ACCESS' }
        ]
      ])
      expect(transformedPermissionGroups).toEqual(permissions)
    })

    test('should fail with NO_ACCESS if customers with no privileges', () => {
      const transformedPermissionGroups = transformBusinessCustomerToCustomerPermissionGroups(
        'crn',
        [{ customerReference: 'crn' }],
        permissionGroups
      )

      const [permissions] = buildPermissionsFromIdsAndLevels([
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS' },
          { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'ENTITLEMENTS', level: 'NO_ACCESS' },
          { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'LAND_DETAILS', level: 'NO_ACCESS' }
        ]
      ])
      expect(transformedPermissionGroups).toEqual(permissions)
    })

    test('should return correct privilege', () => {
      const transformedPermissionGroups = transformBusinessCustomerToCustomerPermissionGroups(
        'crn',
        [{ customerReference: 'crn', privileges: ['VIEW - BPS - SA'] }],
        permissionGroups
      )

      const [permissions] = buildPermissionsFromIdsAndLevels([
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'VIEW' },
          { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'ENTITLEMENTS', level: 'NO_ACCESS' },
          { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'LAND_DETAILS', level: 'NO_ACCESS' }
        ]
      ])
      expect(transformedPermissionGroups).toEqual(permissions)
    })

    test('should return highest privilege when two in same group', () => {
      const permissionGroups = new Permissions().getPermissionGroups()

      const transformedPermissionGroups = transformBusinessCustomerToCustomerPermissionGroups(
        'crn',
        [
          {
            customerReference: 'crn',
            privileges: ['AMEND - BPS - SA', 'VIEW - BPS - SA']
          }
        ],
        permissionGroups
      )

      const [permissions] = buildPermissionsFromIdsAndLevels([
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'AMEND' },
          { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'ENTITLEMENTS', level: 'NO_ACCESS' },
          { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'LAND_DETAILS', level: 'NO_ACCESS' }
        ]
      ])
      expect(transformedPermissionGroups).toEqual(permissions)
    })

    test('should be case insensitive', () => {
      const permissionGroups = new Permissions().getPermissionGroups()

      const transformedPermissionGroups = transformBusinessCustomerToCustomerPermissionGroups(
        'crn',
        [{ customerReference: 'crn', privileges: ['aMenD - bPS - sA'] }],
        permissionGroups
      )

      const [permissions] = buildPermissionsFromIdsAndLevels([
        [
          { id: 'BASIC_PAYMENT_SCHEME', level: 'AMEND' },
          { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
          { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'ENTITLEMENTS', level: 'NO_ACCESS' },
          { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
          { id: 'LAND_DETAILS', level: 'NO_ACCESS' }
        ]
      ])
      expect(transformedPermissionGroups).toEqual(permissions)
    })

    const cases = [
      ['NO ACCESS - BPS - SA', { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS' }],
      ['NO ACCESS - BPS', { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS' }],
      ['VIEW - BPS - SA', { id: 'BASIC_PAYMENT_SCHEME', level: 'VIEW' }],
      ['View - bps', { id: 'BASIC_PAYMENT_SCHEME', level: 'VIEW' }],
      ['AMEND - BPS - SA', { id: 'BASIC_PAYMENT_SCHEME', level: 'AMEND' }],
      ['Amend - bps', { id: 'BASIC_PAYMENT_SCHEME', level: 'AMEND' }],
      ['SUBMIT - BPS - SA', { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' }],
      ['Submit - bps', { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' }],
      ['View - business', { id: 'BUSINESS_DETAILS', level: 'VIEW' }],
      ['Amend - business', { id: 'BUSINESS_DETAILS', level: 'AMEND' }],
      ['Make legal changes - business', { id: 'BUSINESS_DETAILS', level: 'MAKE_LEGAL_CHANGES' }],
      ['Full permission - business', { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' }],
      [
        'NO ACCESS - CS AGREE - SA',
        { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' }
      ],
      ['NO ACCESS - CS AGREE', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' }],
      ['VIEW - CS AGREE - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'VIEW' }],
      ['View - cs agree', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'VIEW' }],
      ['AMEND - CS AGREE - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'AMEND' }],
      ['Amend - cs agree', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'AMEND' }],
      ['SUBMIT - CS AGREE - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' }],
      ['Submit - cs agree', { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'SUBMIT' }],
      [
        'NO ACCESS - CS APP - SA',
        { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' }
      ],
      ['NO ACCESS - CS APP', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' }],
      ['VIEW - CS APP - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'VIEW' }],
      ['VIEW - CS APP', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'VIEW' }],
      ['AMEND - CS APP - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'AMEND' }],
      ['Amend - cs app', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'AMEND' }],
      ['SUBMIT - CS APP - SA', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' }],
      ['Submit - cs app', { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'SUBMIT' }],
      ['NO ACCESS - ENTITLEMENT - SA', { id: 'ENTITLEMENTS', level: 'NO_ACCESS' }],
      ['NO ACCESS - ENTITLEMENT', { id: 'ENTITLEMENTS', level: 'NO_ACCESS' }],
      ['VIEW - ENTITLEMENT - SA', { id: 'ENTITLEMENTS', level: 'VIEW' }],
      ['View - entitlement', { id: 'ENTITLEMENTS', level: 'VIEW' }],
      ['AMEND - ENTITLEMENT - SA', { id: 'ENTITLEMENTS', level: 'AMEND' }],
      ['Amend - entitlement', { id: 'ENTITLEMENTS', level: 'AMEND' }],
      [
        'ELM_APPLICATION_NO_ACCESS',
        { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' }
      ],
      ['ELM_APPLICATION_VIEW', { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'VIEW' }],
      [
        'ELM_APPLICATION_AMEND',
        { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'AMEND' }
      ],
      [
        'ELM_APPLICATION_SUBMIT',
        { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'SUBMIT' }
      ],
      ['NO ACCESS - LAND - SA', { id: 'LAND_DETAILS', level: 'NO_ACCESS' }],
      ['NO ACCESS - LAND', { id: 'LAND_DETAILS', level: 'NO_ACCESS' }],
      ['VIEW - LAND - SA', { id: 'LAND_DETAILS', level: 'VIEW' }],
      ['View - land', { id: 'LAND_DETAILS', level: 'VIEW' }],
      ['AMEND - LAND - SA', { id: 'LAND_DETAILS', level: 'AMEND' }],
      ['Amend - land', { id: 'LAND_DETAILS', level: 'AMEND' }]
    ]

    test.each(cases)(
      'given %p in customer.privileges, should return %p',
      (privilegeName, expectedResult) => {
        expect(
          transformBusinessCustomerToCustomerPermissionGroups(
            'crn',
            [{ customerReference: 'crn', privileges: [privilegeName] }],
            permissionGroups
          )
        ).toContainEqual(getPermissionFunctionsFromIdAndLevel(expectedResult))
      }
    )

    test('should cover all privilege names', () => {
      const privilegeNames = permissionGroups
        .flatMap(({ permissions }) => permissions)
        .flatMap(({ privilegeNames }) => privilegeNames)
      const privilegeNameCases = cases.map(([privilegeName]) => privilegeName)
      expect(privilegeNames).toEqual(privilegeNameCases)
    })
  })

  describe('#ruralPaymentsPortalCustomerTransformer', () => {
    test('should transform customer data', () => {
      const input = {
        title: 'Mr',
        otherTitle: 'Sir',
        firstName: 'John',
        middleName: 'Alan',
        lastName: 'Doe',
        dateOfBirth: new Date('1980-01-31T00:00:00Z').getTime(),
        mobile: '07123456789',
        landline: '01234567890',
        email: 'jad@defra.test.gov.uk',
        emailValidated: true,
        doNotContact: true,
        personalIdentifiers: ['some-id'],
        address: { uprn: '100023336956' },
        locked: true,
        deactivated: true,
        confirmed: true
      }
      const transformed = {
        name: {
          title: 'Mr',
          otherTitle: 'Sir',
          first: 'John',
          middle: 'Alan',
          last: 'Doe'
        },
        dateOfBirth: '1980-01-31',
        phone: {
          mobile: '07123456789',
          landline: '01234567890'
        },
        email: {
          address: 'jad@defra.test.gov.uk',
          validated: true
        },
        doNotContact: true,
        personalIdentifiers: ['some-id'],
        address: {
          uprn: '100023336956'
        },
        status: {
          locked: true,
          deactivated: true,
          confirmed: true
        }
      }

      expect(ruralPaymentsPortalCustomerTransformer(input)).toEqual(transformed)
    })

    test('should handle nullable fields', () => {
      const input = {
        title: null,
        otherTitle: null,
        firstName: 'Jane',
        middleName: null,
        lastName: 'Smith',
        dateOfBirth: null,
        mobile: null,
        landline: null,
        email: null,
        emailValidated: null,
        doNotContact: null,
        personalIdentifiers: null,
        address: { uprn: null },
        locked: null,
        deactivated: null,
        confirmed: null
      }
      const transformed = {
        name: {
          title: null,
          otherTitle: null,
          first: 'Jane',
          middle: null,
          last: 'Smith'
        },
        dateOfBirth: null,
        phone: {
          mobile: null,
          landline: null
        },
        email: {
          address: null,
          validated: false
        },
        doNotContact: false,
        personalIdentifiers: null,
        address: {
          uprn: null
        },
        status: {
          locked: false,
          deactivated: false,
          confirmed: false
        }
      }

      expect(ruralPaymentsPortalCustomerTransformer(input)).toEqual(transformed)
    })

    test('should transform incorrect date of birth to nearest day', () => {
      expect(
        ruralPaymentsPortalCustomerTransformer({
          dateOfBirth: new Date('25 Jul 2003').getTime() // BST date
        })
      ).toEqual(expect.objectContaining({ dateOfBirth: '2003-07-25' }))

      expect(
        ruralPaymentsPortalCustomerTransformer({
          // this is actually 2003-12-12T12:47:59.123Z in UTC)
          dateOfBirth: new Date('31 Dec 2003 13:47:59.123GMT+1').getTime() // full strange GMT+1 date
        })
      ).toEqual(expect.objectContaining({ dateOfBirth: '2004-01-01' })) // "corrects" to nearest day
    })
  })

  describe('transformCustomerUpdateInputToPersonUpdate', () => {
    const currentPerson = {
      id: 'currentId',
      title: 'currentTitle',
      otherTitle: 'currentOtherTitle',
      firstName: 'currentFirstName',
      middleName: 'currentMiddleName',
      lastName: 'currentLastName',
      dateOfBirth: 'currentDateOfBirth',
      landline: 'currentLandline',
      mobile: 'currentMobile',
      email: 'currentEmail',
      doNotContact: 'currentDoNotContact',
      address: {
        address1: 'currentAddress1',
        address2: 'currentAddress2',
        address3: 'currentAddress3',
        address4: 'currentAddress4',
        address5: 'currentAddress5',
        pafOrganisationName: 'currentPafOrganisationName',
        flatName: 'currentFlatName',
        buildingNumberRange: 'currentBuildingNumberRange',
        buildingName: 'currentBuildingName',
        street: 'currentStreet',
        city: 'currentCity',
        county: 'currentCounty',
        postalCode: 'currentPostalCode',
        country: 'currentCountry',
        uprn: 'currentUprn',
        dependentLocality: 'currentDependentLocality',
        doubleDependentLocality: 'currentDoubleDependentLocality',
        addressTypeId: 'currentAddressTypeId'
      }
    }

    test('transforms full input correctly', () => {
      const newPerson = {
        id: currentPerson.id,
        title: 'newTitle',
        otherTitle: 'newOtherTitle',
        firstName: 'newFirstName',
        middleName: 'newMiddleName',
        lastName: 'newLastName',
        dateOfBirth: 1672617600000,
        landline: 'newLandline',
        mobile: 'newMobile',
        email: 'newEmail',
        doNotContact: 'newDoNotContact',
        address: {
          address1: 'newAddress1',
          address2: 'newAddress2',
          address3: 'newAddress3',
          address4: 'newAddress4',
          address5: 'newAddress5',
          pafOrganisationName: 'newPafOrganisationName',
          flatName: 'newFlatName',
          buildingNumberRange: 'newBuildingNumberRange',
          buildingName: 'newBuildingName',
          street: 'newStreet',
          city: 'newCity',
          county: 'newCounty',
          postalCode: 'newPostalCode',
          country: 'newCountry',
          uprn: 'newUprn',
          dependentLocality: 'newDependentLocality',
          doubleDependentLocality: 'newDoubleDependentLocality',
          addressTypeId: 'newAddressTypeId'
        }
      }

      const input = {
        title: newPerson.title,
        otherTitle: newPerson.otherTitle,
        first: newPerson.firstName,
        middle: newPerson.middleName,
        last: newPerson.lastName,
        dateOfBirth: '2023-01-02',
        doNotContact: newPerson.doNotContact,
        phone: {
          landline: newPerson.landline,
          mobile: newPerson.mobile
        },
        email: {
          address: newPerson.email
        },
        address: {
          line1: newPerson.address.address1,
          line2: newPerson.address.address2,
          line3: newPerson.address.address3,
          line4: newPerson.address.address4,
          line5: newPerson.address.address5,
          ...newPerson.address
        }
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual(newPerson)
    })

    test('handles partial input', () => {
      const input = {
        first: 'newFirstName',
        address: {
          line1: 'newAddress1',
          city: 'newCity'
        }
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual({
        ...currentPerson,
        firstName: 'newFirstName',
        address: {
          ...currentPerson.address,
          address1: 'newAddress1',
          city: 'newCity'
        }
      })
    })

    test('handles undefined nested fields', () => {
      const input = {
        first: 'newFirstName',
        phone: {},
        email: {},
        address: {}
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual({
        ...currentPerson,
        firstName: 'newFirstName'
      })
    })

    test('preserves original person fields not in input', () => {
      const input = {
        first: 'newFirstName'
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual({
        ...currentPerson,
        firstName: 'newFirstName'
      })
    })

    test('handles empty input', () => {
      const input = {}

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual(currentPerson)
    })

    test('handles empty current person', () => {
      const input = {
        title: 'title',
        otherTitle: 'otherTitle',
        first: 'firstName',
        middle: 'middleName',
        last: 'lastName',
        dateOfBirth: '2023-01-02',
        phone: {
          landline: 'newLandline',
          mobile: 'newMobile'
        },
        email: { address: 'newEmail' },
        doNotContact: 'newDoNotContact',
        address: {
          line1: 'addressLine1',
          line2: 'addressLine2',
          line3: 'addressLine3',
          line4: 'addressLine4',
          line5: 'addressLine5',
          pafOrganisationName: 'pafOrganisationName',
          flatName: 'flatName',
          buildingNumberRange: 'buildingNumberRange',
          buildingName: 'buildingName',
          street: 'street',
          city: 'city',
          county: 'county',
          postalCode: 'postalCode',
          country: 'country',
          uprn: 'uprn',
          dependentLocality: 'dependentLocality',
          doubleDependentLocality: 'doubleDependentLocality',
          addressTypeId: 'addressTypeId'
        }
      }

      const transformedPerson = {
        title: 'title',
        otherTitle: 'otherTitle',
        firstName: 'firstName',
        middleName: 'middleName',
        lastName: 'lastName',
        landline: 'newLandline',
        mobile: 'newMobile',
        doNotContact: 'newDoNotContact',
        email: input.email.address,
        dateOfBirth: 1672617600000,
        address: {
          address1: input.address?.line1,
          address2: input.address?.line2,
          address3: input.address?.line3,
          address4: input.address?.line4,
          address5: input.address?.line5,
          pafOrganisationName: 'pafOrganisationName',
          flatName: 'flatName',
          buildingNumberRange: 'buildingNumberRange',
          buildingName: 'buildingName',
          street: 'street',
          city: 'city',
          county: 'county',
          postalCode: 'postalCode',
          country: 'country',
          uprn: 'uprn',
          dependentLocality: 'dependentLocality',
          doubleDependentLocality: 'doubleDependentLocality',
          addressTypeId: 'addressTypeId'
        }
      }
      const result = transformCustomerUpdateInputToPersonUpdate({}, input)

      expect(result).toEqual(transformedPerson)
    })

    test('handles date', () => {
      const input = {
        dateOfBirth: '2025-01-01'
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual({ ...currentPerson, dateOfBirth: 1735689600000 })
    })

    test('handles null values in input', () => {
      const input = {
        first: 'newFirstName',
        middle: null,
        address: {
          line1: 'newAddress1',
          line2: null,
          city: 'newCity'
        }
      }

      const result = transformCustomerUpdateInputToPersonUpdate(currentPerson, input)

      expect(result).toEqual({
        ...currentPerson,
        firstName: 'newFirstName',
        middleName: null,
        address: {
          ...currentPerson.address,
          address1: 'newAddress1',
          address2: null,
          city: 'newCity'
        }
      })
    })
  })

  describe('#transformPersonSearchResult', () => {
    test('transforms a full person search result', () => {
      const result = transformPersonSearchResult({
        id: 5263421,
        fullName: 'John Smith',
        primaryAddress: { address1: 'line 1', postalCode: 'AB12 3CD' },
        personalIdentifiers: ['999999999'], // sfd-id-check: allow
        nationalInsuranceNumber: 'AB123456C',
        customerReference: '9638563942',
        email: 'john.smith@example.com',
        locked: true,
        deactivated: false
      })

      expect(result).toEqual({
        personId: '5263421',
        crn: '9638563942',
        fullName: 'John Smith',
        address: expect.objectContaining({ line1: 'line 1', postalCode: 'AB12 3CD' }),
        personalIdentifiers: ['999999999'], // sfd-id-check: allow
        nationalInsuranceNumber: 'AB123456C',
        email: 'john.smith@example.com',
        status: { locked: true, deactivated: false, confirmed: false }
      })
    })

    test('handles null primary address and missing optional fields', () => {
      const result = transformPersonSearchResult({
        id: 1,
        fullName: 'John Smith',
        primaryAddress: null,
        personalIdentifiers: [],
        nationalInsuranceNumber: null,
        customerReference: '9638563942',
        email: null,
        locked: false,
        deactivated: true
      })

      expect(result).toMatchObject({
        personId: '1',
        crn: '9638563942',
        address: null,
        nationalInsuranceNumber: null,
        email: null,
        status: { locked: false, deactivated: true, confirmed: false }
      })
    })

    test('handles undefined data', () => {
      expect(transformPersonSearchResult(undefined)).toEqual({
        personId: undefined,
        crn: undefined,
        fullName: undefined,
        address: null,
        personalIdentifiers: undefined,
        nationalInsuranceNumber: undefined,
        email: undefined,
        status: { locked: false, deactivated: false, confirmed: false }
      })
    })

    test('handles defined data with all fields undefined', () => {
      expect(transformPersonSearchResult({})).toEqual({
        personId: undefined,
        crn: undefined,
        fullName: undefined,
        address: null,
        personalIdentifiers: undefined,
        nationalInsuranceNumber: undefined,
        email: undefined,
        status: { locked: false, deactivated: false, confirmed: false }
      })
    })
  })

  describe('#transformCustomerDuplicateInputToPersonDuplicateRequest', () => {
    test('maps the input and person ID to the upstream request', () => {
      expect(
        transformCustomerDuplicateInputToPersonDuplicateRequest(
          {
            crn: '9123456789',
            first: 'Jon',
            last: 'Doe',
            dateOfBirth: '1980-06-10',
            phone: { mobile: '07123456789', landline: '01234567890' }
          },
          123
        )
      ).toEqual({
        id: 123,
        firstName: 'Jon',
        lastName: 'Doe',
        dateOfBirth: Date.UTC(1980, 5, 10),
        landline: '01234567890',
        mobile: '07123456789'
      })
    })

    test('sends null for a missing person ID, date of birth and phone numbers', () => {
      expect(
        transformCustomerDuplicateInputToPersonDuplicateRequest({ first: 'Jon', last: 'Doe' })
      ).toEqual({
        id: null,
        firstName: 'Jon',
        lastName: 'Doe',
        dateOfBirth: null,
        landline: null,
        mobile: null
      })
    })

    test('treats blank phone numbers as missing', () => {
      expect(
        transformCustomerDuplicateInputToPersonDuplicateRequest({
          first: 'Jon',
          last: 'Doe',
          phone: { mobile: '', landline: '  ' }
        })
      ).toMatchObject({ landline: null, mobile: null })
    })

    test('throws a BadRequest for an invalid date of birth', () => {
      expect(() =>
        transformCustomerDuplicateInputToPersonDuplicateRequest({
          first: 'Jon',
          last: 'Doe',
          dateOfBirth: 'not-a-date'
        })
      ).toThrow('Invalid date format')
    })
  })

  describe('#transformPersonDuplicateToCustomerDuplicate', () => {
    const oneHour = 60 * 60 * 1000

    test('maps the upstream duplicate to a CustomerDuplicate', () => {
      expect(
        transformPersonDuplicateToCustomerDuplicate({
          id: 123,
          customerReferenceNumber: '9123456789',
          firstName: 'Jon',
          lastName: 'Doe',
          // upstream dates of birth can be off midnight UTC, e.g. midnight BST
          dateOfBirth: Date.UTC(1980, 5, 10) - oneHour,
          landline: null,
          mobile: '07123456789'
        })
      ).toEqual({
        crn: '9123456789',
        personId: '123',
        first: 'Jon',
        last: 'Doe',
        dateOfBirth: '1980-06-10',
        phone: { mobile: '07123456789', landline: null }
      })
    })

    test('returns a null date of birth when upstream has none', () => {
      expect(
        transformPersonDuplicateToCustomerDuplicate({
          id: 123,
          customerReferenceNumber: '9123456789',
          dateOfBirth: null
        }).dateOfBirth
      ).toBeNull()
    })
  })
})
