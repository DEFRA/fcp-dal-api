import { beforeEach, describe, expect, test, vi } from 'vitest'
import { Permissions } from '../../../../app/data-sources/static/permissions.js'
import { Customer, CustomerBusiness } from '../../../../app/graphql/resolvers/customer/customer.js'
import { Query } from '../../../../app/graphql/resolvers/customer/query.js'

import { buildPermissionsFromIdsAndLevels } from '../../../test-helpers/permissions.js'
import { withServices } from '../../../test-helpers/services.js'

const orgId = '5565448'
const personFixture = {
  id: 11111111,
  title: 'Mrs.',
  otherTitle: 'I',
  firstName: 'Lauren',
  middleName: 'Daryl',
  lastName: 'Sanford',
  dateOfBirth: 108901578380,
  landline: '055 4582 4488',
  mobile: '056 8967 5108',
  email: 'lauren.sanford@immaculate-shark.info',
  doNotContact: false,
  emailValidated: false,
  address: {
    address1: '65',
    address2: '1 McCullough Path',
    address3: 'Newton Ratkedon',
    address4: 'MS9 8BJ',
    address5: 'North Macedonia',
    pafOrganisationName: null,
    flatName: null,
    buildingNumberRange: null,
    buildingName: null,
    street: null,
    city: 'Newton Bruen',
    county: null,
    postalCode: 'TC2 8KP',
    country: 'Wales',
    uprn: '790214962932',
    dependentLocality: null,
    doubleDependentLocality: null,
    addressTypeId: null
  },
  locked: false,
  confirmed: false,
  customerReferenceNumber: 'crn-11111111',
  personalIdentifiers: ['9568845788', '370030956', '7899566034'], // sfd-id-check: allow
  deactivated: false
}
const personBusinessesFixture = [
  {
    id: '5625145',
    name: 'Sam Example T/As Example Farm',
    sbi: 890000004,
    additionalSbiIds: [],
    confirmed: true,
    lastUpdatedOn: null,
    landConfirmed: null,
    deactivated: false,
    locked: false
  }
]

const dataSources = {
  ruralPaymentsCustomer: {
    getPersonIdByCRN: vi.fn(),
    getExternalPerson: vi.fn(),
    getCustomerByCRN: vi.fn(),
    getPersonByPersonId: vi.fn(),
    getPersonBusinessesByPersonId: vi.fn(),
    getNotificationsByOrganisationIdAndPersonId: vi.fn(),
    getAuthenticateAnswersByCRN () {
      return {
        memorableDate: 'some date',
        memorableEvent: 'some event',
        memorableLocation: 'some location'
      }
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
    }
  },
  mongoCustomer: {
    findPersonIdByCRN: vi.fn()
  },
  mongoBusiness: {
    getOrgIdBySbi: vi.fn()
  },
  permissions: new Permissions()
}

describe('Customer', () => {
  test('Query.customer.personId', async () => {
    dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('internal person id')
    const response = await Query.customer(
      undefined,
      { crn: personFixture.customerReferenceNumber },
      withServices({ dataSources })
    )

    expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(
      personFixture.customerReferenceNumber
    )

    expect(response).toEqual({ crn: 'crn-11111111', personId: 'internal person id' })
  })

  test('Customer.info', async () => {
    dataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(personFixture)
    const response = await Customer.info(
      { personId: personFixture.id },
      undefined,
      withServices({
        dataSources
      })
    )

    expect(dataSources.ruralPaymentsCustomer.getPersonByPersonId).toHaveBeenCalledWith(
      personFixture.id
    )
    expect(response).toEqual({
      name: {
        title: 'Mrs.',
        otherTitle: 'I',
        first: 'Lauren',
        middle: 'Daryl',
        last: 'Sanford'
      },
      dateOfBirth: '1973-06-14',
      phone: { landline: '055 4582 4488', mobile: '056 8967 5108' },
      email: { address: 'lauren.sanford@immaculate-shark.info', validated: false },
      doNotContact: false,
      address: {
        line1: '65',
        line2: '1 McCullough Path',
        line3: 'Newton Ratkedon',
        line4: 'MS9 8BJ',
        line5: 'North Macedonia',
        pafOrganisationName: null,
        flatName: null,
        buildingNumberRange: null,
        buildingName: null,
        street: null,
        city: 'Newton Bruen',
        county: null,
        postalCode: 'TC2 8KP',
        country: 'Wales',
        uprn: '790214962932',
        dependentLocality: null,
        doubleDependentLocality: null,
        typeId: null
      },
      status: { locked: false, confirmed: false, deactivated: false },
      personalIdentifiers: ['9568845788', '370030956', '7899566034'] // sfd-id-check: allow
    })
  })

  test('Customer.business - returns null if no business', async () => {
    dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
      personBusinessesFixture
    )
    const response = await Customer.business(
      { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
      { sbi: 890000001 },
      withServices({ dataSources })
    )
    expect(response).toEqual(null)
  })

  test('Customer.business - returns business', async () => {
    dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
      personBusinessesFixture
    )
    const response = await Customer.business(
      { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
      { sbi: 890000004 },
      withServices({ dataSources })
    )

    expect(dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId).toHaveBeenCalledWith(
      personFixture.id
    )
    expect(response).toEqual({
      crn: 'crn-11111111',
      organisationId: '5625145',
      personId: 11111111,
      name: 'Sam Example T/As Example Farm',
      sbi: 890000004
    })
  })

  test('Customer.businesses', async () => {
    dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
      personBusinessesFixture
    )
    const response = await Customer.businesses(
      { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
      undefined,
      withServices({
        dataSources
      })
    )

    expect(dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId).toHaveBeenCalledWith(
      personFixture.id
    )
    expect(response).toEqual([
      {
        name: 'Sam Example T/As Example Farm',
        sbi: 890000004,
        organisationId: '5625145',
        personId: 11111111,
        crn: 'crn-11111111'
      }
    ])
  })

  test('Customer.authenticationQuestions', async () => {
    const response = await Customer.authenticationQuestions(
      { crn: 'mockCustomerCRN' },
      undefined,
      withServices({
        dataSources
      })
    )
    expect(response).toEqual({
      isFound: true,
      memorableDate: 'some date',
      memorableEvent: 'some event',
      memorableLocation: 'some location',
      updatedAt: undefined
    })
  })

  test('Customer.authenticationQuestions - error', async () => {
    await expect(
      Customer.authenticationQuestions({ id: 'mockCustomerId' }, withServices({ dataSources }))
    ).rejects.toThrow(Error)
  })

  describe('audit trail', () => {
    const info = { path: { key: 'customer', typename: 'Query', prev: undefined } }

    test('info records a person entity keyed by the resolved customer reference number', async () => {
      dataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(personFixture)
      const auditTrail = { recordEntity: vi.fn() }

      await Customer.info(
        { personId: personFixture.id },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'read',
        entityid: personFixture.customerReferenceNumber
      })
    })

    test('info still records an attempted person entity when the person lookup itself fails', async () => {
      dataSources.ruralPaymentsCustomer.getPersonByPersonId.mockRejectedValue(
        new Error('upstream failure')
      )
      const auditTrail = { recordEntity: vi.fn() }

      await expect(
        Customer.info(
          { personId: personFixture.id },
          undefined,
          withServices({ dataSources, auditTrail }),
          info
        )
      ).rejects.toThrow('upstream failure')

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'read',
        entityid: undefined
      })
    })

    test('businesses records a business-list entity keyed by crn', async () => {
      dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
        personBusinessesFixture
      )
      const auditTrail = { recordEntity: vi.fn() }

      await Customer.businesses(
        { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'business-list',
        action: 'read',
        entityid: personFixture.customerReferenceNumber
      })
    })

    test('business records sbi/organisationId accounts and a business-list entity keyed by crn', async () => {
      dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
        personBusinessesFixture
      )
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await Customer.business(
        { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
        { sbi: 890000004 },
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', 890000004)
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'business-list',
        action: 'read',
        entityid: personFixture.customerReferenceNumber
      })
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', '5625145')
    })

    test('business returns null without throwing when the customer is not linked to the sbi', async () => {
      dataSources.ruralPaymentsCustomer.getPersonBusinessesByPersonId.mockResolvedValue(
        personBusinessesFixture
      )
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      const response = await Customer.business(
        { crn: personFixture.customerReferenceNumber, personId: personFixture.id },
        { sbi: 890000001 },
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(response).toBeNull()
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', 890000001)
      expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
        info,
        'organisationId',
        expect.anything()
      )
    })

    test('authenticationQuestions records an authenticate-question entity keyed by crn', async () => {
      const auditTrail = { recordEntity: vi.fn() }

      await Customer.authenticationQuestions(
        { crn: 'mockCustomerCRN' },
        undefined,
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'authenticate-question',
        action: 'read',
        entityid: 'mockCustomerCRN'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      dataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(personFixture)

      await expect(
        Customer.info(
          { personId: personFixture.id },
          undefined,
          withServices({ dataSources }),
          info
        )
      ).resolves.not.toThrow()
    })
  })
})

describe('CustomerBusiness', () => {
  test('CustomerBusiness.role', async () => {
    const response = await CustomerBusiness.role(
      { organisationId: '4309257', crn: '9638563942' },
      undefined,
      withServices({ dataSources })
    )
    expect(response).toEqual('Business Partner')
  })

  test('CustomerBusiness.permissionGroups', async () => {
    const response = await CustomerBusiness.permissionGroups(
      { organisationId: '5625145', crn: '9638563942' },
      undefined,
      withServices({
        dataSources
      })
    )

    const permissions = buildPermissionsFromIdsAndLevels([
      [
        { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
        { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
        { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
        { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
        { id: 'ENTITLEMENTS', level: 'AMEND' },
        { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
        { id: 'LAND_DETAILS', level: 'AMEND' }
      ]
    ])[0]
    expect(response).toEqual(permissions)
  })

  test('CustomerBusiness.role does not record any audit trail (fully duplicative of Customer.business)', async () => {
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'customer', typename: 'Query', prev: undefined } }

    await CustomerBusiness.role(
      { organisationId: '4309257', sbi: 'mockSbi', crn: '9638563942' },
      undefined,
      withServices({ dataSources, auditTrail }),
      info
    )

    expect(auditTrail.recordAccount).not.toHaveBeenCalled()
    expect(auditTrail.recordEntity).not.toHaveBeenCalled()
  })

  test('CustomerBusiness.permissionGroups records a permission-list entity without duplicating account fields recorded by Customer.business', async () => {
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'customer', typename: 'Query', prev: undefined } }

    await CustomerBusiness.permissionGroups(
      { organisationId: '5625145', sbi: 'mockSbi', crn: '9638563942' },
      undefined,
      withServices({ dataSources, auditTrail }),
      info
    )

    expect(auditTrail.recordAccount).not.toHaveBeenCalled()
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission-list',
      action: 'read',
      entityid: '9638563942-mockSbi'
    })
  })

  describe('CustomerBusiness.messages', () => {
    const { getNotificationsByOrganisationIdAndPersonId } = dataSources.ruralPaymentsCustomer

    beforeEach(() => {
      getNotificationsByOrganisationIdAndPersonId.mockImplementation(() => [
        {
          id: 'mockId1',
          personId: 'mockPersonId1',
          organisationId: 'mockOrganisationId1',
          messageId: 'mockMessageId1',
          readAt: null,
          archivedAt: new Date(Date.parse('2024-01-01')),
          archive: null,
          createdAt: new Date(Date.parse('2024-01-01')),
          title: 'Mock Title 1',
          body: 'Mock Body 1',
          category: 'Mock Category 1',
          bespokeNotificationId: null
        },
        {
          id: 'mockId2',
          personId: 'mockPersonId2',
          organisationId: 'mockOrganisationId2',
          messageId: 'mockMessageId2',
          readAt: null,
          archivedAt: new Date(Date.parse('2025-01-01')),
          archive: null,
          createdAt: new Date(Date.parse('2025-01-01')),
          title: 'Mock Title 2',
          body: 'Mock Body 2',
          category: 'Mock Category 2',
          bespokeNotificationId: null
        }
      ])
    })

    test('get all messages', async () => {
      const response = await CustomerBusiness.messages(
        { organisationId: 'mockOrganisationId', personId: 'mockPersonId' },
        {},
        withServices({ dataSources })
      )

      expect(
        dataSources.ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId
      ).toHaveBeenCalledWith('mockOrganisationId', 'mockPersonId', undefined)

      expect(response).toEqual([
        {
          id: 'mockId1',
          subject: 'Mock Title 1',
          date: '2024-01-01T00:00:00.000Z',
          body: 'Mock Body 1',
          read: false,
          deleted: true
        },
        {
          id: 'mockId2',
          subject: 'Mock Title 2',
          date: '2025-01-01T00:00:00.000Z',
          body: 'Mock Body 2',
          read: false,
          deleted: true
        }
      ])
    })

    test('get messages fromDate', async () => {
      const response = await CustomerBusiness.messages(
        { organisationId: 'mockOrganisationId', personId: 'mockPersonId' },
        { fromDate: '2024-12-31' },
        withServices({ dataSources })
      )

      expect(
        dataSources.ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId
      ).toHaveBeenCalledWith(
        'mockOrganisationId',
        'mockPersonId',
        new Date(Date.parse('2024-12-31'))
      )

      expect(response).toEqual([
        {
          id: 'mockId1',
          subject: 'Mock Title 1',
          date: '2024-01-01T00:00:00.000Z',
          body: 'Mock Body 1',
          read: false,
          deleted: true
        },
        {
          id: 'mockId2',
          subject: 'Mock Title 2',
          date: '2025-01-01T00:00:00.000Z',
          body: 'Mock Body 2',
          read: false,
          deleted: true
        }
      ])
    })

    test('get messages fromDate; should fail if date is in the future', async () => {
      const futureDate = new Date(Date.now() + 24 * 60 * 60 * 1000 * 2).toISOString().slice(0, 10)

      await expect(
        CustomerBusiness.messages(
          { organisationId: 'mockOrganisationId', personId: 'mockPersonId' },
          { fromDate: futureDate },
          withServices({ dataSources })
        )
      ).rejects.toThrow(`Invalid date: "${futureDate}" must be in the past.`)
    })

    test('records a message-list entity without duplicating account fields recorded by Customer.business', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const info = { path: { key: 'customer', typename: 'Query', prev: undefined } }

      await CustomerBusiness.messages(
        {
          organisationId: 'mockOrganisationId',
          sbi: 'mockSbi',
          personId: 'mockPersonId',
          crn: 'mockCrn'
        },
        {},
        withServices({ dataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).not.toHaveBeenCalled()
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'message-list',
        action: 'read',
        entityid: 'mockCrn-mockSbi'
      })
    })
  })
})

describe('CustomerBusinessPermissionGroup', () => {
  test('CustomerBusinessPermissionGroup.level', async () => {
    const response = await CustomerBusiness.permissionGroups(
      {
        organisationId: orgId,
        crn: '9638563942',
        permissions: [
          {
            level: 'MOCK_PRIVILEGE_LEVEL',
            functions: [],
            privilegeNames: ['Full permission - business']
          }
        ]
      },
      undefined,
      withServices({ dataSources })
    )

    const permissions = buildPermissionsFromIdsAndLevels([
      [
        { id: 'BASIC_PAYMENT_SCHEME', level: 'SUBMIT' },
        { id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' },
        { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS' },
        { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS' },
        { id: 'ENTITLEMENTS', level: 'AMEND' },
        { id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS', level: 'NO_ACCESS' },
        { id: 'LAND_DETAILS', level: 'AMEND' }
      ]
    ])[0]
    expect(response).toEqual(permissions)
  })
})
