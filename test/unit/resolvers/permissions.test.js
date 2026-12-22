import { beforeEach, describe, expect, test, vi } from 'vitest'
import {
  InternalUser,
  Permission,
  Query
} from '../../../app/graphql/resolvers/permissions/query.js'
import { withServices } from '../../test-helpers/services.js'

const organisationPeopleData = {
  _data: [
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
      customerReference: '9477368293',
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
}

const organisationBySbiData = {
  _data: [
    {
      id: 5565448,
      name: 'EXAMPLE, AN',
      sbi: 890000001,
      additionalSbiIds: [805179439],
      confirmed: true,
      lastUpdatedOn: 1689694700448,
      landConfirmed: true,
      deactivated: false,
      locked: false,
      address: {
        address1: '1 Example Road',
        address2: 'EXAMPLE VILLAGE',
        address3: 'Example Parish',
        address4: null,
        address5: null,
        pafOrganisationName: 'EXAMPLE ESTATES',
        flatName: 'EXAMPLE FLAT',
        buildingNumberRange: '7',
        buildingName: 'EXAMPLE HALL',
        street: 'EXAMPLE AVENUE',
        city: 'EXAMPLETOWN',
        county: 'Exampleshire',
        postalCode: 'ZZ99 9ZZ',
        country: 'United Kingdom',
        uprn: '99999999999',
        dependentLocality: 'EXAMPLE LOCALITY',
        doubleDependentLocality: 'EXAMPLE SUBLOCALITY',
        addressTypeId: null
      },
      correspondenceAddress: null,
      isFinancialToBusinessAddr: null,
      isCorrespondenceAsBusinessAddr: null
    }
  ],
  _page: { number: 0, size: 1, totalPages: 1, numberOfElements: 1, totalElements: 1 }
}

const personByIdData = {
  _data: {
    title: 'Miss',
    otherTitle: null,
    firstName: 'Nicholas',
    middleName: 'SANGSTER',
    lastName: 'SANGSTER',
    dateOfBirth: '1994-05-08T15:04:30.330Z',
    landline: null,
    fax: null,
    mobile: '7235317560', // sfd-id-check: allow
    email: 'Lonnie75@hotmail.com',
    doNotContact: false,
    emailValidated: false,
    address: {
      pafOrganisationName: null,
      flatName: null,
      buildingNumberRange: null,
      buildingName: '68',
      street: 'Leif End',
      city: 'East Wisoky Cross',
      county: 'Somerset',
      postalCode: 'LN22 2II',
      country: 'United Kingdom',
      uprn: null,
      dependentLocality: null,
      doubleDependentLocality: null,
      addressTypeId: null
    },
    locked: false,
    id: 5263421,
    confirmed: null,
    customerReferenceNumber: '9638563942',
    personalIdentifiers: null,
    deactivated: false
  }
}

const dataSources = {
  ruralPaymentsBusiness: {
    getOrganisationCustomersByOrganisationId (_organisationId) {
      return organisationPeopleData._data
    },
    organisationSearchBySbi (_sbi) {
      return organisationBySbiData._data[0]
    }
  },
  mongoBusiness: {
    getOrgIdBySbi (_sbi) {
      return undefined
    },
    upsertMappingBySbi () {}
  },
  ruralPaymentsCustomer: {
    getCustomerByCRN () {
      return personByIdData._data
    }
  },
  permissions: {
    getPermissionGroups () {
      return [
        {
          id: 'MOCK_PERMISSION_GROUP_ID',
          permissions: [
            {
              permissionGroupId: 'MOCK_PERMISSION_GROUP_ID',
              level: 'MOCK_PRIVILEGE_LEVEL',
              functions: [],
              privilegeNames: ['Mock privilege']
            }
          ]
        }
      ]
    }
  }
}

test('Query.permissionGroups', async () => {
  const response = await Query.permissionGroups(
    undefined,
    undefined,
    withServices({
      dataSources
    })
  )
  expect(response).toEqual([
    {
      id: 'MOCK_PERMISSION_GROUP_ID',
      permissions: [
        {
          functions: [],
          level: 'MOCK_PRIVILEGE_LEVEL',
          permissionGroupId: 'MOCK_PERMISSION_GROUP_ID',
          privilegeNames: ['Mock privilege']
        }
      ]
    }
  ])
})

test('Permission.active', async () => {
  const response = await Permission.active(
    {
      privilegeNames: ['Amend - land']
    },
    { crn: '9102634220', sbi: '890000001' },
    withServices({
      dataSources
    })
  )
  expect(response).toEqual(true)
})

describe('Permission.active organisation id lookup', () => {
  const permissionGroup = { id: 'MOCK_PERMISSION_GROUP_ID', level: 'MOCK_PRIVILEGE_LEVEL' }
  const args = { crn: '9102634220', sbi: '890000001' }
  let lookupDataSources

  beforeEach(() => {
    lookupDataSources = {
      ...dataSources,
      ruralPaymentsBusiness: {
        organisationSearchBySbi: vi.fn().mockResolvedValue({ id: 'upstreamOrgId' }),
        getOrganisationById: vi.fn(),
        getOrganisationCustomersByOrganisationId: vi.fn().mockResolvedValue([])
      },
      mongoBusiness: {
        getOrgIdBySbi: vi.fn(),
        upsertMappingBySbi: vi.fn()
      }
    }
  })

  test('uses the cached orgId without searching or fetching the organisation upstream', async () => {
    lookupDataSources.mongoBusiness.getOrgIdBySbi.mockResolvedValue('cachedOrgId')

    await Permission.active(permissionGroup, args, withServices({ dataSources: lookupDataSources }))

    expect(lookupDataSources.mongoBusiness.getOrgIdBySbi).toHaveBeenCalledWith('890000001')
    expect(lookupDataSources.ruralPaymentsBusiness.organisationSearchBySbi).not.toHaveBeenCalled()
    expect(lookupDataSources.ruralPaymentsBusiness.getOrganisationById).not.toHaveBeenCalled()
    expect(
      lookupDataSources.ruralPaymentsBusiness.getOrganisationCustomersByOrganisationId
    ).toHaveBeenCalledWith('cachedOrgId')
  })

  test('searches upstream and caches the orgId on a cache miss', async () => {
    await Permission.active(permissionGroup, args, withServices({ dataSources: lookupDataSources }))

    expect(lookupDataSources.ruralPaymentsBusiness.organisationSearchBySbi).toHaveBeenCalledWith(
      '890000001'
    )
    expect(lookupDataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('890000001', {
      orgId: 'upstreamOrgId'
    })
    expect(
      lookupDataSources.ruralPaymentsBusiness.getOrganisationCustomersByOrganisationId
    ).toHaveBeenCalledWith('upstreamOrgId')
  })

  test('uses the orgId from the Defra ID token without touching mongo, when a defraIdContext is present', async () => {
    const defraIdContext = { orgId: vi.fn().mockReturnValue('orgIdFromToken') }

    await Permission.active(
      permissionGroup,
      args,
      withServices({
        dataSources: lookupDataSources,
        defraIdContext
      })
    )

    expect(defraIdContext.orgId).toHaveBeenCalledWith('890000001')
    expect(lookupDataSources.mongoBusiness.getOrgIdBySbi).not.toHaveBeenCalled()
    expect(
      lookupDataSources.ruralPaymentsBusiness.getOrganisationCustomersByOrganisationId
    ).toHaveBeenCalledWith('orgIdFromToken')
  })

  test("does not fetch the organisation customers when the SBI is not in the caller's Defra ID token", async () => {
    const defraIdContext = {
      orgId: vi.fn(() => {
        throw new Error('Defra ID token is not valid for the provided SBI')
      })
    }

    await expect(
      Permission.active(
        permissionGroup,
        args,
        withServices({ dataSources: lookupDataSources, defraIdContext })
      )
    ).rejects.toThrow('Defra ID token is not valid for the provided SBI')
    expect(
      lookupDataSources.ruralPaymentsBusiness.getOrganisationCustomersByOrganisationId
    ).not.toHaveBeenCalled()
  })
})

test('Query.internalUser', () => {
  expect(Query.internalUser()).toEqual({})
})

describe('InternalUser.permittedFunctions', () => {
  const getInternalUserAuthorisedFunctions = vi.fn()
  const internalUserDataSources = {
    ruralPaymentsCustomer: { getInternalUserAuthorisedFunctions }
  }

  test('maps each requested function to its upstream authorisation flag, in order', async () => {
    getInternalUserAuthorisedFunctions.mockResolvedValueOnce({
      viewLand: true,
      amendBusinessDetails: false
    })

    const result = await InternalUser.permittedFunctions(
      {},
      { functions: ['viewLand', 'amendBusinessDetails'] },
      withServices({ dataSources: internalUserDataSources })
    )

    expect(getInternalUserAuthorisedFunctions).toHaveBeenCalledWith([
      'viewLand',
      'amendBusinessDetails'
    ])
    expect(result).toEqual([
      { name: 'viewLand', permitted: true },
      { name: 'amendBusinessDetails', permitted: false }
    ])
  })

  test('defaults to not permitted when the upstream omits a requested function', async () => {
    getInternalUserAuthorisedFunctions.mockResolvedValueOnce({
      viewLand: true
    })

    const result = await InternalUser.permittedFunctions(
      {},
      { functions: ['viewLand', 'someUnknownFunction'] },
      withServices({ dataSources: internalUserDataSources })
    )

    expect(result).toEqual([
      { name: 'viewLand', permitted: true },
      { name: 'someUnknownFunction', permitted: false }
    ])
  })

  describe('audit trail', () => {
    const info = { path: { key: 'internalUser', typename: 'Query', prev: undefined } }

    test('records a permitted-function-list entity', async () => {
      const auditTrail = { recordEntity: vi.fn() }
      getInternalUserAuthorisedFunctions.mockResolvedValueOnce({ viewLand: true })

      await InternalUser.permittedFunctions(
        {},
        { functions: ['viewLand'] },
        withServices({ dataSources: internalUserDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'permitted-function-list',
        action: 'read'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      getInternalUserAuthorisedFunctions.mockResolvedValueOnce({ viewLand: true })

      await InternalUser.permittedFunctions(
        {},
        { functions: ['viewLand'] },
        withServices({ dataSources: internalUserDataSources }),
        info
      )
    })
  })
})
