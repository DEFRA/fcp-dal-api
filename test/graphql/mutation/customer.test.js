import nock from 'nock'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../app/config.js'
import { mockDefraIdJwks, signDefraIdToken } from '../helpers.js'

const mockCustomerCommonModule = {
  retrievePersonIdByCRN: vi.fn().mockResolvedValue('personId'),
  upsertPersonIdByCRN: vi.fn().mockResolvedValue('personId')
}

vi.doMock('../../../app/graphql/resolvers/customer/common.js', () => mockCustomerCommonModule)

const { makeTestQuery } = await import('../makeTestQuery.js')

beforeEach(() => {
  mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
  mockCustomerCommonModule.upsertPersonIdByCRN.mockResolvedValue('personId')
  nock.disableNetConnect()
})

afterEach(() => {
  nock.cleanAll()
  nock.enableNetConnect()
})

function setupNock (update = {}) {
  const kits = nock(config.get('kits.internal.gatewayUrl'))

  // Pre update
  kits
    .post('/person/search', {
      searchFieldType: 'CUSTOMER_REFERENCE',
      primarySearchPhrase: '9234567890',
      offset: 0,
      limit: 1
    })
    .reply(200, {
      _data: [
        {
          id: 'personId'
        }
      ]
    })

  const person = {
    id: 'personId',
    title: 'currentTitle',
    otherTitle: 'currentOtherTitle',
    firstName: 'currentFirstName',
    middleName: 'currentMiddleName',
    lastName: 'currentLastName',
    dateOfBirth: 1735732800000,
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

  kits.get('/person/personId/summary').reply(200, {
    _data: person
  })

  // Update - nock expects the milliseconds value the resolver now sends
  const updatedPerson = {
    ...person,
    ...update,
    dateOfBirth: update.dateOfBirth || 1735732800000,
    address: {
      ...person.address,
      ...(update?.address || {})
    }
  }

  kits.put('/person/personId', updatedPerson).reply(201)

  kits
    .post('/person/search', {
      searchFieldType: 'CUSTOMER_REFERENCE',
      primarySearchPhrase: '9234567890',
      offset: 0,
      limit: 1
    })
    .reply(200, {
      _data: [{ id: 'personId' }]
    })

  kits.get('/person/personId/summary').reply(200, {
    _data: {
      ...updatedPerson,
      dateOfBirth: updatedPerson.dateOfBirth
    }
  })
}

describe('customer mutations', () => {
  describe('updateLockCustomer', () => {
    test('locks a customer through the GraphQL mutation', async () => {
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/lock', {
          reason: 'my reason',
          partyNoteType: 'LockPerson'
        })
        .reply(204)

      nock(config.get('kits.internal.gatewayUrl'))
        .get('/person/personId/summary')
        .reply(200, {
          _data: { id: 'personId', locked: true, customerReferenceNumber: 'crn' }
        })

      const result = await makeTestQuery(`#graphql
        mutation {
          updateLockCustomer(input: { crn: "9234567890", reason: "my reason" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result).toEqual({
        data: {
          updateLockCustomer: {
            success: true,
            customer: {
              info: {
                status: {
                  locked: true
                }
              }
            }
          }
        }
      })
    })

    test('throws an error if no reason or note is provided', async () => {
      const result = await makeTestQuery(`#graphql
        mutation {
          updateLockCustomer(input: { crn: "9234567890" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result.errors[0].message).toBe('At least one of reason or note must be provided')
    })

    test('throws 404 if the person is not found', async () => {
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/lock', {
          reason: 'my reason',
          partyNoteType: 'LockPerson'
        })
        .reply(204)

      nock(config.get('kits.internal.gatewayUrl'))
        .get('/person/personId/summary')
        .reply(404, { message: 'Person not found' })

      const result = await makeTestQuery(`#graphql
        mutation {
          updateLockCustomer(input: { crn: "9234567890", reason: "my reason" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result.errors[0].message).toBe('Not Found')
    })
  })
  describe('updateUnlockCustomer', () => {
    test('unlocks a customer through the GraphQL mutation', async () => {
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/unlock', {
          reason: 'my reason',
          partyNoteType: 'UnlockPerson'
        })
        .reply(204)

      nock(config.get('kits.internal.gatewayUrl'))
        .get('/person/personId/summary')
        .reply(200, {
          _data: { id: 'personId', locked: true, customerReferenceNumber: 'crn' }
        })

      const result = await makeTestQuery(`#graphql
        mutation {
          updateUnlockCustomer(input: { crn: "9234567890", reason: "my reason" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result).toEqual({
        data: {
          updateUnlockCustomer: {
            success: true,
            customer: {
              info: {
                status: {
                  locked: true
                }
              }
            }
          }
        }
      })
    })

    test('throws an error if no reason or note is provided', async () => {
      const result = await makeTestQuery(`#graphql
        mutation {
          updateUnlockCustomer(input: { crn: "9234567890" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result.errors[0].message).toBe('At least one of reason or note must be provided')
    })

    test('throws 404 if the person is not found', async () => {
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/unlock', {
          reason: 'my reason',
          partyNoteType: 'UnlockPerson'
        })
        .reply(204)

      nock(config.get('kits.internal.gatewayUrl'))
        .get('/person/personId/summary')
        .reply(404, { message: 'Person not found' })

      const result = await makeTestQuery(`#graphql
        mutation {
          updateUnlockCustomer(input: { crn: "9234567890", reason: "my reason" }) {
            success
            customer {
              info {
                status {
                  locked
                }
              }
            }
          }
        }
      `)

      expect(result.errors[0].message).toBe('Not Found')
    })
  })

  describe.each([
    ['updateLockCustomer', 'UpdateLockCustomerInput', 'lock', 'LockPerson'],
    ['updateUnlockCustomer', 'UpdateUnlockCustomerInput', 'unlock', 'UnlockPerson']
  ])('%s access', (mutationName, inputType, action, partyNoteType) => {
    const mutation = `#graphql
      mutation ($input: ${inputType}!) {
        ${mutationName}(input: $input) {
          success
        }
      }
    `
    const input = { crn: '9234567890', reason: 'my reason' }
    let configMockPath

    beforeEach(() => {
      configMockPath = { 'auth.disabled': false }
      const originalConfig = { ...config }
      vi.spyOn(config, 'get').mockImplementation((path) =>
        configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const nockAction = (gateway) =>
      nock(config.get(`kits.${gateway}.gatewayUrl`))
        .post(`/person/personId/${action}`, { reason: 'my reason', partyNoteType })
        .reply(204)

    const externalHeaders = () => {
      mockDefraIdJwks()
      return { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9234567890' }) }
    }

    test('allows an internal user in the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      const kits = nockAction('internal')

      // act
      const result = await makeTestQuery(
        mutation,
        { email: 'test@defra.gov.uk' },
        false,
        { input },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result).toEqual({ data: { [mutationName]: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test.each([
      ['SINGLE_FRONT_DOOR', 'auth.entities.SINGLE_FRONT_DOOR.entityId'],
      ['ADMIN', 'auth.entities.ADMIN.entityId']
    ])('blocks an external user calling as %s', async (_, group) => {
      // arrange
      const internalKits = nockAction('internal')
      const externalKits = nockAction('external')

      // act
      const result = await makeTestQuery(mutation, externalHeaders(), false, { input }, [
        config.get(group)
      ])

      // assert
      expect(result.data[mutationName]).toBeNull()
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to this user type'
      )
      expect(internalKits.isDone()).toBe(false)
      expect(externalKits.isDone()).toBe(false)
    })
  })

  describe('updateDeactivateCustomer', () => {
    const deactivateMutation = `#graphql
      mutation Deactivate($input: UpdateDeactivateCustomerInput!) {
        updateDeactivateCustomer(input: $input) {
          success
        }
      }
    `
    const validInput = { crn: '9234567890', reason: 'my reason', note: 'my note' }
    let configMockPath

    beforeEach(() => {
      configMockPath = {}
      const originalConfig = { ...config }
      vi.spyOn(config, 'get').mockImplementation((path) =>
        configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const nockDeactivate = (status = 204) =>
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/deactivate', {
          reason: 'my reason',
          note: 'my note',
          partyNoteType: 'DeactivatePerson'
        })
        .reply(status)

    test('deactivates the customer in KITS', async () => {
      // arrange
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, { input: validInput })

      // assert
      expect(result).toEqual({ data: { updateDeactivateCustomer: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test.each([
      ['a reason', { reason: 'my reason' }],
      ['a note', { note: 'my note' }]
    ])('deactivates with only %s, sending only that to KITS', async (_, fields) => {
      // arrange
      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/deactivate', { partyNoteType: 'DeactivatePerson', ...fields })
        .reply(204)

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, {
        input: { crn: '9234567890', ...fields }
      })

      // assert
      expect(result).toEqual({ data: { updateDeactivateCustomer: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test.each([
      ['neither reason nor note is given', {}],
      ['reason and note are only spaces', { reason: '  ', note: ' ' }]
    ])('refuses with REASON_OR_NOTE_REQUIRED when %s', async (_, fields) => {
      // arrange
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, {
        input: { crn: '9234567890', ...fields }
      })

      // assert
      expect(result.errors[0].message).toBe('At least one of reason or note must be provided')
      expect(result.errors[0].extensions.code).toBe('REASON_OR_NOTE_REQUIRED')
      expect(kits.isDone()).toBe(false)
    })

    test.each([
      ['reason', 101, '^.{0,100}$'],
      ['note', 4001, '^.{0,4000}$']
    ])('refuses a %s of %i characters', async (field, length, pattern) => {
      // arrange
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, {
        input: { ...validInput, [field]: 'x'.repeat(length) }
      })

      // assert
      expect(result.errors[0].message).toBe(
        `variable 'input.${field}' must match pattern ${pattern}`
      )
      expect(kits.isDone()).toBe(false)
    })

    test('accepts a note of 4000 characters', async () => {
      // arrange
      const note = 'x'.repeat(4000)
      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/personId/deactivate', { partyNoteType: 'DeactivatePerson', note })
        .reply(204)

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, {
        input: { crn: '9234567890', note }
      })

      // assert
      expect(result.errors).toBeUndefined()
      expect(kits.isDone()).toBe(true)
    })

    test('returns Not Found when KITS cannot find the person', async () => {
      // arrange
      nockDeactivate(404)

      // act
      const result = await makeTestQuery(deactivateMutation, null, true, { input: validInput })

      // assert
      expect(result.errors[0].message).toBe('Not Found')
      expect(result.data.updateDeactivateCustomer).toBeNull()
    })

    test('allows callers in the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(deactivateMutation, null, false, { input: validInput }, [
        config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
      ])

      // assert
      expect(result.errors).toBeUndefined()
      expect(kits.isDone()).toBe(true)
    })

    test('blocks callers outside the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(deactivateMutation, null, false, { input: validInput }, [
        config.get('auth.entities.CONSOLIDATED_VIEW.entityId')
      ])

      // assert
      expect(result.errors[0].message).toBe(
        'Authorization failed, requester is not able to access this part of the schema'
      )
      expect(kits.isDone()).toBe(false)
    })

    test('blocks service accounts', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kits = nockDeactivate()

      // act
      const result = await makeTestQuery(
        deactivateMutation,
        { 'service-account': 'service@defra.gov.uk' },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to service accounts'
      )
      expect(kits.isDone()).toBe(false)
    })

    test('blocks external users', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      mockDefraIdJwks()
      const kits = nock(config.get('kits.external.gatewayUrl'))
        .post(/\/person\/.*\/deactivate/)
        .reply(204)

      // act
      const result = await makeTestQuery(
        deactivateMutation,
        { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9234567890' }) },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result.data.updateDeactivateCustomer).toBeNull()
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to this user type'
      )
      expect(kits.isDone()).toBe(false)
    })
  })

  describe('updateCustomerAuthenticationQuestions', () => {
    const authenticationQuestionsMutation = `#graphql
      mutation UpdateAuthenticationQuestions($input: UpdateCustomerAuthenticationQuestionsInput!) {
        updateCustomerAuthenticationQuestions(input: $input) {
          success
          customer {
            crn
            authenticationQuestions {
              memorableDate
              memorableEvent
              memorableLocation
            }
          }
        }
      }
    `
    const validInput = {
      crn: '9234567890',
      memorableDate: 'my date',
      memorableEvent: 'my event',
      memorableLocation: 'my location'
    }
    let configMockPath

    beforeEach(() => {
      configMockPath = {}
      const originalConfig = { ...config }
      vi.spyOn(config, 'get').mockImplementation((path) =>
        configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const nockSaveAnswers = (status = 200) =>
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/external-auth/security-answers/9234567890', {
          date: 'my date',
          event: 'my event',
          location: 'my location'
        })
        .reply(status)

    test('saves the answers in KITS and returns the updated customer', async () => {
      // arrange
      const kits = nockSaveAnswers()
      kits.get('/external-auth/security-answers/9234567890').reply(200, {
        customerReference: '9234567890',
        memorableDate: 'my date',
        memorableEvent: 'my event',
        memorableLocation: 'my location',
        lastUpdatedOn: '2026-10-12T09:00:00.000Z'
      })

      // act
      const result = await makeTestQuery(authenticationQuestionsMutation, null, true, {
        input: validInput
      })

      // assert
      expect(result).toEqual({
        data: {
          updateCustomerAuthenticationQuestions: {
            success: true,
            customer: {
              crn: '9234567890',
              authenticationQuestions: {
                memorableDate: 'my date',
                memorableEvent: 'my event',
                memorableLocation: 'my location'
              }
            }
          }
        }
      })
      expect(kits.isDone()).toBe(true)
    })

    test.each(['memorableDate', 'memorableEvent', 'memorableLocation'])(
      'refuses an empty %s',
      async (field) => {
        // arrange
        const kits = nockSaveAnswers()

        // act
        const result = await makeTestQuery(authenticationQuestionsMutation, null, true, {
          input: { ...validInput, [field]: '' }
        })

        // assert
        expect(result.errors[0].message).toBe(
          `variable 'input.${field}' must match pattern ^.{1,256}$`
        )
        expect(kits.isDone()).toBe(false)
      }
    )

    test.each([
      ['null', { memorableDate: null, memorableEvent: null, memorableLocation: null }],
      ['not given', {}]
    ])('clears the answers in KITS when they are %s', async (_, answers) => {
      // arrange
      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/external-auth/security-answers/9234567890', {})
        .reply(200)

      // act
      const result = await makeTestQuery(
        `#graphql
          mutation UpdateAuthenticationQuestions($input: UpdateCustomerAuthenticationQuestionsInput!) {
            updateCustomerAuthenticationQuestions(input: $input) {
              success
            }
          }
        `,
        null,
        true,
        { input: { crn: '9234567890', ...answers } }
      )

      // assert
      expect(result).toEqual({ data: { updateCustomerAuthenticationQuestions: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test('refuses an answer longer than 256 characters', async () => {
      // arrange
      const kits = nockSaveAnswers()

      // act
      const result = await makeTestQuery(authenticationQuestionsMutation, null, true, {
        input: { ...validInput, memorableEvent: 'x'.repeat(257) }
      })

      // assert
      expect(result.errors[0].message).toBe(
        "variable 'input.memorableEvent' must match pattern ^.{1,256}$"
      )
      expect(kits.isDone()).toBe(false)
    })

    test('accepts an answer of 256 characters', async () => {
      // arrange
      const memorableEvent = 'x'.repeat(256)
      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/external-auth/security-answers/9234567890', {
          date: 'my date',
          event: memorableEvent,
          location: 'my location'
        })
        .reply(200)

      // act
      const result = await makeTestQuery(
        `#graphql
          mutation UpdateAuthenticationQuestions($input: UpdateCustomerAuthenticationQuestionsInput!) {
            updateCustomerAuthenticationQuestions(input: $input) {
              success
            }
          }
        `,
        null,
        true,
        { input: { ...validInput, memorableEvent } }
      )

      // assert
      expect(result).toEqual({ data: { updateCustomerAuthenticationQuestions: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test('returns Not Found when KITS cannot find the person', async () => {
      // arrange
      nockSaveAnswers(404)

      // act
      const result = await makeTestQuery(authenticationQuestionsMutation, null, true, {
        input: validInput
      })

      // assert
      expect(result.errors[0].message).toBe('Not Found')
      expect(result.data.updateCustomerAuthenticationQuestions).toBeNull()
    })

    test('blocks callers outside the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kits = nockSaveAnswers()

      // act
      const result = await makeTestQuery(
        authenticationQuestionsMutation,
        null,
        false,
        { input: validInput },
        [config.get('auth.entities.CONSOLIDATED_VIEW.entityId')]
      )

      // assert
      expect(result.errors[0].message).toBe(
        'Authorization failed, requester is not able to access this part of the schema'
      )
      expect(kits.isDone()).toBe(false)
    })

    test('allows an external user to update their own answers', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      mockDefraIdJwks()
      const kits = nock(config.get('kits.external.gatewayUrl'))
        .post('/external-auth/security-answers/9234567890', {
          date: 'my date',
          event: 'my event',
          location: 'my location'
        })
        .reply(200)

      // act
      const result = await makeTestQuery(
        `#graphql
          mutation UpdateAuthenticationQuestions($input: UpdateCustomerAuthenticationQuestionsInput!) {
            updateCustomerAuthenticationQuestions(input: $input) {
              success
            }
          }
        `,
        { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9234567890' }) },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result).toEqual({ data: { updateCustomerAuthenticationQuestions: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test("refuses an external user updating another customer's answers", async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      mockDefraIdJwks()
      const kits = nock(config.get('kits.external.gatewayUrl'))
        .post(/\/external-auth\/security-answers\/.*/)
        .reply(200)

      // act
      const result = await makeTestQuery(
        authenticationQuestionsMutation,
        { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9111111111' }) },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result.data.updateCustomerAuthenticationQuestions).toBeNull()
      expect(result.errors[0].message).toBe('Defra ID token is not valid for the provided CRN')
      expect(result.errors[0].extensions.code).toBe('FORBIDDEN')
      expect(kits.isDone()).toBe(false)
    })
  })

  test('updateCustomerAddress', async () => {
    setupNock({
      address: {
        address1: 'newLine1',
        address2: 'newLine2',
        address3: 'newLine3',
        address4: 'newLine4',
        address5: 'newLine5',
        pafOrganisationName: 'newPafOrganisationName',
        flatName: 'newFlatName',
        buildingNumberRange: 'newBuildingNumberRange',
        buildingName: 'newBuildingName',
        street: 'newStreet',
        city: 'newCity',
        county: 'newCounty',
        postalCode: 'NE1 2PC',
        country: 'newCountry',
        uprn: '123456789022',
        dependentLocality: 'newDependentLocality',
        doubleDependentLocality: 'newDoubleDependentLocality'
      }
    })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerAddress(
          input: {
            crn: "9234567890"
            address: {
              buildingName: "newBuildingName"
              buildingNumberRange: "newBuildingNumberRange"
              city: "newCity"
              country: "newCountry"
              county: "newCounty"
              dependentLocality: "newDependentLocality"
              doubleDependentLocality: "newDoubleDependentLocality"
              flatName: "newFlatName"
              line1: "newLine1"
              line2: "newLine2"
              line3: "newLine3"
              line4: "newLine4"
              line5: "newLine5"
              pafOrganisationName: "newPafOrganisationName"
              postalCode: "NE1 2PC"
              street: "newStreet"
              uprn: "123456789022"
            }
          }
        ) {
          success
          customer {
            info {
              address {
                pafOrganisationName
                line1
                line2
                line3
                line4
                line5
                buildingNumberRange
                buildingName
                flatName
                street
                city
                county
                postalCode
                country
                uprn
                dependentLocality
                doubleDependentLocality
              }
            }
          }
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerAddress: {
          success: true,
          customer: {
            info: {
              address: {
                pafOrganisationName: 'newPafOrganisationName',
                line1: 'newLine1',
                line2: 'newLine2',
                line3: 'newLine3',
                line4: 'newLine4',
                line5: 'newLine5',
                buildingNumberRange: 'newBuildingNumberRange',
                buildingName: 'newBuildingName',
                flatName: 'newFlatName',
                street: 'newStreet',
                city: 'newCity',
                county: 'newCounty',
                postalCode: 'NE1 2PC',
                country: 'newCountry',
                uprn: '123456789022',
                dependentLocality: 'newDependentLocality',
                doubleDependentLocality: 'newDoubleDependentLocality'
              }
            }
          }
        }
      }
    })
  })

  test('updateCustomerDateOfBirth', async () => {
    setupNock({
      dateOfBirth: 1735689600000
    })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerDateOfBirth(input: { crn: "9234567890", dateOfBirth: "2025-01-01" }) {
          customer {
            info {
              dateOfBirth
            }
          }
          success
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerDateOfBirth: {
          success: true,
          customer: {
            info: {
              dateOfBirth: '2025-01-01'
            }
          }
        }
      }
    })
  })

  test('updateCustomerEmail', async () => {
    setupNock({
      email: 'new.email@example.com'
    })

    nock(config.get('kits.internal.gatewayUrl'))
      .get('/person/new.email%40example.com/validateEmail')
      .reply(200, { _data: { emailDuplicated: false } })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerEmail(input: { crn: "9234567890", email: { address: "new.email@example.com" } }) {
          success
          customer {
            info {
              email {
                address
              }
            }
          }
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerEmail: {
          success: true,
          customer: {
            info: {
              email: {
                address: 'new.email@example.com'
              }
            }
          }
        }
      }
    })
  })

  test('updateCustomerName', async () => {
    setupNock({
      title: 'newTitle',
      otherTitle: 'newOtherTitle',
      firstName: 'newFirst',
      middleName: 'newMiddle',
      lastName: 'newLast'
    })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerName(
          input: {
            crn: "9234567890"
            first: "newFirst"
            last: "newLast"
            middle: "newMiddle"
            otherTitle: "newOtherTitle"
            title: "newTitle"
          }
        ) {
          success
          customer {
            info {
              name {
                title
                otherTitle
                first
                middle
                last
              }
            }
          }
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerName: {
          success: true,
          customer: {
            info: {
              name: {
                title: 'newTitle',
                otherTitle: 'newOtherTitle',
                first: 'newFirst',
                middle: 'newMiddle',
                last: 'newLast'
              }
            }
          }
        }
      }
    })
  })

  test('updateCustomerPhone', async () => {
    setupNock({
      landline: '(01234) 567890',
      mobile: '+44 7123 456789'
    })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerPhone(
          input: { crn: "9234567890", phone: { landline: "(01234) 567890", mobile: "+44 7123 456789" } }
        ) {
          success
          customer {
            info {
              phone {
                mobile
                landline
              }
            }
          }
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerPhone: {
          success: true,
          customer: { info: { phone: { mobile: '+44 7123 456789', landline: '(01234) 567890' } } }
        }
      }
    })
  })

  describe('sendConfirmEmailAddressEmail', () => {
    const sendConfirmEmailAddressEmailMutation = `#graphql
      mutation SendConfirmEmailAddressEmail($input: SendConfirmEmailAddressEmailInput) {
        sendConfirmEmailAddressEmail(input: $input) {
          success
        }
      }
    `
    const sfdGroups = () => [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]

    const makeExternalQuery = (variables = {}) => {
      mockDefraIdJwks()
      return makeTestQuery(
        sendConfirmEmailAddressEmailMutation,
        { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9234567890' }) },
        false,
        variables,
        sfdGroups()
      )
    }

    // External requests resolve the person identified by the Defra ID token via personIdOverride
    const mockExternalPerson = (kits, email, emailValidated = false) =>
      kits
        .get(`/person/${config.get('kits.external.personIdOverride')}/summary`)
        .reply(200, { _data: { id: 'personId', email, emailValidated } })

    beforeEach(() => {
      const originalConfig = { ...config }
      vi.spyOn(config, 'get').mockImplementation((path) =>
        path === 'auth.disabled' ? false : originalConfig.get(path)
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    test('sends the email for the external user identified by the Defra ID token', async () => {
      const kits = nock(config.get('kits.external.gatewayUrl'))
      mockExternalPerson(kits, 'currentEmail')

      kits.get('/person/personId/currentEmail/confirm').reply(200, {
        _data: { id: 'digitalContactPartyId', validated: false }
      })

      kits
        .post('/external-auth/email-validation', (body) => {
          expect(body).toEqual({
            customerReference: '9234567890',
            partyDigitalContactId: 'digitalContactPartyId',
            email: 'currentEmail',
            linkSentDate: expect.any(String)
          })
          return true
        })
        .reply(200)

      kits
        .post('/verify-email/digitalContactPartyId', 'currentEmail')
        .reply(200, { _data: 'Success' })

      const result = await makeExternalQuery()
      expect(result).toEqual({
        data: {
          sendConfirmEmailAddressEmail: {
            success: true
          }
        }
      })
    })

    test('sends the email to the given email address', async () => {
      const kits = nock(config.get('kits.external.gatewayUrl'))
      mockExternalPerson(kits, 'currentEmail', true)

      kits.get('/person/personId/new%40example.com/confirm').reply(200, {
        _data: { id: 'digitalContactPartyId', validated: false }
      })

      kits
        .post('/external-auth/email-validation', (body) => {
          expect(body).toEqual({
            customerReference: '9234567890',
            partyDigitalContactId: 'digitalContactPartyId',
            email: 'new@example.com',
            linkSentDate: expect.any(String)
          })
          return true
        })
        .reply(200)

      kits
        .post('/verify-email/digitalContactPartyId', 'new@example.com')
        .reply(200, { _data: 'Success' })

      const result = await makeExternalQuery({ input: { email: 'new@example.com' } })

      expect(result).toEqual({ data: { sendConfirmEmailAddressEmail: { success: true } } })
      expect(kits.isDone()).toBe(true)
    })

    test.each([
      '',
      'a@b.c',
      'no-at-sign.com',
      'two@@example.com',
      'has space@example.com',
      'no@dot'
    ])('refuses an invalid email address %p', async (email) => {
      const kits = nock(config.get('kits.external.gatewayUrl'))
      mockExternalPerson(kits, 'currentEmail')

      const result = await makeExternalQuery({ input: { email } })

      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toBe(
        "variable 'input.email' must match pattern ^(?=.{6,254}$)[^@\\s]+@[^@\\s]+[.][^@\\s]+$"
      )
      expect(kits.isDone()).toBe(false)
    })

    test('returns CUSTOMER_MISSING_EMAIL when the customer has no email address', async () => {
      const kits = nock(config.get('kits.external.gatewayUrl'))
      mockExternalPerson(kits, null)

      const result = await makeExternalQuery()

      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toBe('Customer has no email address')
      expect(result.errors[0].extensions.code).toBe('CUSTOMER_MISSING_EMAIL')
      expect(result.errors[0].extensions.http.status).toBe(400)
    })

    test('returns EMAIL_ALREADY_VERIFIED when the customer email is already verified', async () => {
      const kits = nock(config.get('kits.external.gatewayUrl'))
      mockExternalPerson(kits, 'currentEmail', true)

      const result = await makeExternalQuery()

      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toBe('Customer email address is already verified')
      expect(result.errors[0].extensions.code).toBe('EMAIL_ALREADY_VERIFIED')
      expect(result.errors[0].extensions.http.status).toBe(400)
    })

    test('denies an internal user', async () => {
      const result = await makeTestQuery(
        sendConfirmEmailAddressEmailMutation,
        { email: 'test@defra.gov.uk' },
        false,
        {},
        sfdGroups()
      )

      expect(result.data.sendConfirmEmailAddressEmail).toBeNull()
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to this user type'
      )
    })
  })

  test('updateCustomerDoNotContact', async () => {
    setupNock({
      doNotContact: true
    })

    const result = await makeTestQuery(`#graphql
      mutation {
        updateCustomerDoNotContact(
          input: { crn: "9234567890", doNotContact: true }
        ) {
          success
          customer {
            info {
              doNotContact
            }
          }
        }
      }
    `)

    expect(result).toEqual({
      data: {
        updateCustomerDoNotContact: {
          success: true,
          customer: { info: { doNotContact: true } }
        }
      }
    })
  })

  describe('createCustomer', () => {
    const createMutation = `#graphql
      mutation Create($input: CreateCustomerInput!) {
        createCustomer(input: $input) {
          success
          customer {
            personId
            crn
          }
        }
      }
    `
    const validInput = {
      title: 'Mr',
      first: 'John',
      middle: 'James',
      last: 'Doe',
      dateOfBirth: '2000-01-02',
      email: { address: 'john.doe@example.com' },
      phone: { mobile: '07123456789', landline: '01234567890' },
      doNotContact: false,
      address: { line1: '1 Main Street', city: 'Leeds', postalCode: 'LS1 1AA' }
    }
    const expectedPerson = {
      title: 'Mr',
      firstName: 'John',
      middleName: 'James',
      lastName: 'Doe',
      dateOfBirth: 946771200000,
      email: 'john.doe@example.com',
      mobile: '07123456789',
      landline: '01234567890',
      doNotContact: false,
      address: { address1: '1 Main Street', city: 'Leeds', postalCode: 'LS1 1AA' }
    }
    let configMockPath

    beforeEach(() => {
      configMockPath = {}
      const originalConfig = { ...config }
      vi.spyOn(config, 'get').mockImplementation((path) =>
        configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
      )
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    const nockCreate = (person = expectedPerson, status = 200) =>
      nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/create', person)
        .reply(status, { _data: '9234567890' })

    test('creates the customer in KITS and returns its personId and crn', async () => {
      // arrange
      const kitsCreate = nockCreate()
      mockCustomerCommonModule.upsertPersonIdByCRN.mockResolvedValueOnce('newPersonId')

      // act
      const result = await makeTestQuery(createMutation, null, true, { input: validInput })

      // assert
      expect(result).toEqual({
        data: {
          createCustomer: {
            success: true,
            customer: { personId: 'newPersonId', crn: '9234567890' }
          }
        }
      })
      expect(kitsCreate.isDone()).toBe(true)
      expect(mockCustomerCommonModule.upsertPersonIdByCRN).toHaveBeenCalledWith(
        '9234567890',
        expect.objectContaining({ mongoCustomer: expect.anything() })
      )
    })

    test('creates a customer with only the required fields', async () => {
      // arrange
      const kitsCreate = nockCreate({ firstName: 'John', lastName: 'Doe', address: {} })

      // act
      const result = await makeTestQuery(createMutation, null, true, {
        input: { first: 'John', last: 'Doe' }
      })

      // assert
      expect(result.errors).toBeUndefined()
      expect(kitsCreate.isDone()).toBe(true)
    })

    test.each(['first', 'last'])('refuses when %s is missing', async (field) => {
      // arrange
      const kitsCreate = nockCreate()
      const { [field]: _, ...input } = validInput

      // act
      const result = await makeTestQuery(createMutation, null, true, { input })

      // assert
      expect(result.errors[0].message).toContain(`Field "${field}" of required type "String!"`)
      expect(kitsCreate.isDone()).toBe(false)
    })

    test.each([
      ['first', 0],
      ['first', 101],
      ['last', 0],
      ['last', 101]
    ])('refuses when %s is %i characters long', async (field, length) => {
      // arrange
      const kitsCreate = nockCreate()

      // act
      const result = await makeTestQuery(createMutation, null, true, {
        input: { ...validInput, [field]: 'a'.repeat(length) }
      })

      // assert
      expect(result.errors[0].message).toBe(
        `variable 'input.${field}' must match pattern ^.{1,100}$`
      )
      expect(result.errors[0].extensions.code).toBe('BAD_USER_INPUT')
      expect(result.data.createCustomer).toBeNull()
      expect(kitsCreate.isDone()).toBe(false)
    })

    test('returns an error and does not look up the person when KITS fails to create it', async () => {
      // arrange
      nockCreate(expectedPerson, 500)

      // act
      const result = await makeTestQuery(createMutation, null, true, { input: validInput })

      // assert
      expect(result.data.createCustomer).toBeNull()
      expect(result.errors).toHaveLength(1)
      expect(mockCustomerCommonModule.upsertPersonIdByCRN).not.toHaveBeenCalled()
    })

    test('allows callers in the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kitsCreate = nockCreate()

      // act
      const result = await makeTestQuery(createMutation, null, false, { input: validInput }, [
        config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
      ])

      // assert
      expect(result.errors).toBeUndefined()
      expect(kitsCreate.isDone()).toBe(true)
    })

    test('blocks callers outside the SINGLE_FRONT_DOOR group', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kitsCreate = nockCreate()

      // act
      const result = await makeTestQuery(createMutation, null, false, { input: validInput }, [
        config.get('auth.entities.CONSOLIDATED_VIEW.entityId')
      ])

      // assert
      expect(result.errors[0].message).toBe(
        'Authorization failed, requester is not able to access this part of the schema'
      )
      expect(kitsCreate.isDone()).toBe(false)
    })

    test('blocks service accounts', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      const kitsCreate = nockCreate()

      // act
      const result = await makeTestQuery(
        createMutation,
        { 'service-account': 'service@defra.gov.uk' },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to service accounts'
      )
      expect(kitsCreate.isDone()).toBe(false)
    })

    test('blocks external users', async () => {
      // arrange
      configMockPath['auth.disabled'] = false
      mockDefraIdJwks()
      const kitsCreate = nock(config.get('kits.external.gatewayUrl'))
        .post('/person/create')
        .reply(200, { _data: '9234567890' })

      // act
      const result = await makeTestQuery(
        createMutation,
        { 'x-forwarded-authorization': signDefraIdToken({ contactId: '9234567890' }) },
        false,
        { input: validInput },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      // assert
      expect(result.data.createCustomer).toBeNull()
      expect(result.errors[0].message).toBe(
        'Authorization failed, this field is not available to this user type'
      )
      expect(kitsCreate.isDone()).toBe(false)
    })
  })
})
