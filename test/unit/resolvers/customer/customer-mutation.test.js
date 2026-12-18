import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../../app/config.js'
import { HttpError, Unauthorized } from '../../../../app/errors/graphql.js'
import { Mutation } from '../../../../app/graphql/resolvers/customer/mutation.js'
import { fakeDefraIdContext } from '../../../test-helpers/defra-id.js'
import { withServices } from '../../../test-helpers/services.js'

describe('Customer Mutations', () => {
  let mockDataSources

  const mockPerson = {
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

  beforeEach(() => {
    mockDataSources = {
      mongoCustomer: {
        findPersonIdByCRN: vi.fn(),
        upsertPersonIdByCRN: vi.fn()
      },
      ruralPaymentsCustomer: {
        getPersonIdByCRN: vi.fn(),
        getPersonByPersonId: vi.fn(),
        getExternalPerson: vi.fn(),
        updatePersonDetails: vi.fn(),
        validateEmail: vi.fn(),
        lockPerson: vi.fn(),
        deactivatePerson: vi.fn(),
        saveAuthenticateAnswersByCRN: vi.fn(),
        unlockPerson: vi.fn(),
        logger: { warn: vi.fn() },
        gatewayType: 'ruralPayments',
        request: {},
        confirmEmail: vi.fn(),
        saveEmailValidation: vi.fn(),
        sendVerificationEmail: vi.fn(),
        createPerson: vi.fn()
      }
    }
  })

  afterEach(() => {
    vi.clearAllMocks()
  })

  describe('createCustomer', () => {
    const input = { first: 'John', last: 'Doe', address: { line1: '123 Main St' } }
    const transformedInput = {
      firstName: input.first,
      lastName: input.last,
      address: { address1: input.address.line1 }
    }

    beforeEach(() => {
      mockDataSources.mongoCustomer.upsertPersonIdByCRN.mockResolvedValue()
    })

    test('creates a customer when the required fields are available', async () => {
      mockDataSources.ruralPaymentsCustomer.createPerson.mockResolvedValue('crn')
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('newPersonId')

      const result = await Mutation.createCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources })
      )

      expect(mockDataSources.ruralPaymentsCustomer.createPerson).toHaveBeenCalledWith(
        transformedInput
      )
      expect(result).toEqual({ success: true, customer: { personId: 'newPersonId', crn: 'crn' } })
    })

    test('caches the new CRN to personId mapping in mongo without reading the cache first', async () => {
      mockDataSources.ruralPaymentsCustomer.createPerson.mockResolvedValue('crn')
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('newPersonId')

      await Mutation.createCustomer(null, { input }, withServices({ dataSources: mockDataSources }))

      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith('crn')
      expect(mockDataSources.mongoCustomer.upsertPersonIdByCRN).toHaveBeenCalledWith(
        'crn',
        'newPersonId'
      )
    })

    test('still returns the customer when caching the personId in mongo fails', async () => {
      mockDataSources.ruralPaymentsCustomer.createPerson.mockResolvedValue('crn')
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('newPersonId')
      mockDataSources.mongoCustomer.upsertPersonIdByCRN.mockRejectedValue(new Error('mongo down'))

      const result = await Mutation.createCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources })
      )

      expect(result).toEqual({ success: true, customer: { personId: 'newPersonId', crn: 'crn' } })
    })

    test('records the created person on the audit trail', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const info = { path: { key: 'createCustomer', typename: 'Mutation', prev: undefined } }
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('newPersonId')
      mockDataSources.ruralPaymentsCustomer.createPerson.mockResolvedValue('newPersonCrn')

      await Mutation.createCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'newPersonId')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'newPersonCrn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'created',
        entityid: 'newPersonCrn'
      })
    })

    test('records the created person on the audit trail when the person id lookup fails', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const info = { path: { key: 'createCustomer', typename: 'Mutation', prev: undefined } }
      const error = new Error('person search failed')
      mockDataSources.ruralPaymentsCustomer.createPerson.mockResolvedValue('newPersonCrn')
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(error)

      await expect(
        Mutation.createCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          info
        )
      ).rejects.toBe(error)

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'newPersonCrn')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', undefined)
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'created',
        entityid: 'newPersonCrn'
      })
    })

    test('records the attempted creation on the audit trail when creating the person fails', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const info = { path: { key: 'createCustomer', typename: 'Mutation', prev: undefined } }
      const error = new Error('create failed')
      mockDataSources.ruralPaymentsCustomer.createPerson.mockRejectedValue(error)

      await expect(
        Mutation.createCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          info
        )
      ).rejects.toBe(error)

      expect(mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN).not.toHaveBeenCalled()
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'created',
        entityid: undefined
      })
    })
  })

  const updateMutations = [
    'updateCustomerAddress',
    'updateCustomerDateOfBirth',
    'updateCustomerEmail',
    'updateCustomerName',
    'updateCustomerPhone'
  ]

  describe.each(updateMutations)('%s', (mutationName) => {
    test('should call getCustomerByCRN with correct CRN', async () => {
      const input = { crn: 'crn' }

      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('currentId')
      mockDataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(mockPerson)

      await Mutation[mutationName](null, { input }, withServices({ dataSources: mockDataSources }))

      expect(mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith('crn')
    })

    test('should call updatePersonDetails with correct parameters', async () => {
      const input = { crn: 'crn', first: 'newFirstName' }

      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('currentId')
      mockDataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(mockPerson)

      await Mutation[mutationName](null, { input }, withServices({ dataSources: mockDataSources }))

      expect(mockDataSources.ruralPaymentsCustomer.updatePersonDetails).toHaveBeenCalledWith(
        'currentId',
        {
          id: 'currentId',
          title: 'currentTitle',
          otherTitle: 'currentOtherTitle',
          firstName: 'newFirstName',
          middleName: 'currentMiddleName',
          lastName: 'currentLastName',
          dateOfBirth: 'currentDateOfBirth',
          landline: 'currentLandline',
          mobile: 'currentMobile',
          email: 'currentEmail',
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
      )
    })

    test('should return success and customer CRN', async () => {
      const input = { crn: 'crn' }

      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('currentId')
      mockDataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(mockPerson)

      const result = await Mutation[mutationName](
        null,
        { input },
        withServices({ dataSources: mockDataSources })
      )

      expect(result).toEqual({
        success: true,
        customer: { personId: 'currentId', crn: 'crn' }
      })
    })
  })

  describe.each(['updateCustomerEmail', 'updateCustomerAllFields'])(
    '%s email duplicate check',
    (mutationName) => {
      beforeEach(() => {
        config.set('featureFlags.emailDuplicateCheckEnabled', true)
        mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('currentId')
        mockDataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(mockPerson)
      })

      afterEach(() => {
        config.set('featureFlags.emailDuplicateCheckEnabled', false)
      })

      test('should not call validateEmail when the duplicate check is disabled', async () => {
        config.set('featureFlags.emailDuplicateCheckEnabled', false)
        const input = { crn: 'crn', email: { address: 'new@example.com' } }

        const result = await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.validateEmail).not.toHaveBeenCalled()
        expect(mockDataSources.ruralPaymentsCustomer.updatePersonDetails).toHaveBeenCalled()
        expect(result).toEqual({
          success: true,
          customer: { personId: 'currentId', crn: 'crn' }
        })
      })

      test('should call validateEmail with the new email address', async () => {
        const input = { crn: 'crn', email: { address: 'new@example.com' } }

        mockDataSources.ruralPaymentsCustomer.validateEmail.mockResolvedValue({
          emailDuplicated: false
        })

        await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.validateEmail).toHaveBeenCalledWith(
          'new@example.com'
        )
      })

      test('should not update the customer and should throw when the email is a duplicate', async () => {
        const input = { crn: 'crn', email: { address: 'new@example.com' } }

        mockDataSources.ruralPaymentsCustomer.validateEmail.mockResolvedValue({
          emailDuplicated: true
        })

        await expect(
          Mutation[mutationName](null, { input }, withServices({ dataSources: mockDataSources }))
        ).rejects.toMatchObject({
          message: 'Email address is already in use by another customer',
          extensions: { code: 'EMAIL_ALREADY_REGISTERED', http: { status: 400 } }
        })

        expect(mockDataSources.ruralPaymentsCustomer.updatePersonDetails).not.toHaveBeenCalled()
      })

      test('should update the customer when the email is not a duplicate', async () => {
        const input = { crn: 'crn', email: { address: 'new@example.com' } }

        mockDataSources.ruralPaymentsCustomer.validateEmail.mockResolvedValue({
          emailDuplicated: false
        })

        const result = await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.updatePersonDetails).toHaveBeenCalled()
        expect(result).toEqual({
          success: true,
          customer: { personId: 'currentId', crn: 'crn' }
        })
      })

      test('should not call validateEmail when the input has no email', async () => {
        const input = { crn: 'crn', first: 'newFirstName' }

        await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.validateEmail).not.toHaveBeenCalled()
      })

      test("should not call validateEmail when the email is unchanged from the customer's current email", async () => {
        const input = { crn: 'crn', email: { address: mockPerson.email } }

        const result = await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.validateEmail).not.toHaveBeenCalled()
        expect(mockDataSources.ruralPaymentsCustomer.updatePersonDetails).toHaveBeenCalled()
        expect(result).toEqual({
          success: true,
          customer: { personId: 'currentId', crn: 'crn' }
        })
      })

      test('should not call validateEmail when the email is unchanged except for casing', async () => {
        const input = { crn: 'crn', email: { address: mockPerson.email.toUpperCase() } }

        await Mutation[mutationName](
          null,
          { input },
          withServices({ dataSources: mockDataSources })
        )

        expect(mockDataSources.ruralPaymentsCustomer.validateEmail).not.toHaveBeenCalled()
      })
    }
  )

  describe.each(updateMutations)('%s audit trail', (mutationName) => {
    const info = { path: { key: mutationName, typename: 'Mutation', prev: undefined } }

    beforeEach(() => {
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('currentId')
      mockDataSources.ruralPaymentsCustomer.getPersonByPersonId.mockResolvedValue(mockPerson)
    })

    test('records the personId/crn accounts and an updated person entity', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn' }

      await Mutation[mutationName](
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'currentId')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'updated',
        entityid: 'crn'
      })
    })

    test('does not throw when no audit trail is supplied', async () => {
      const input = { crn: 'crn' }

      await Mutation[mutationName](
        null,
        { input },
        withServices({ dataSources: mockDataSources }),
        info
      )
    })
  })

  describe('updateLockCustomer', () => {
    test('locks a customer through the GraphQL mutation', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason', note: 'my note' }

      const result = await Mutation.updateLockCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        { path: { key: 'updateLockCustomer' } }
      )

      expect(result).toEqual({ success: true, customer: { personId: 'personId', crn: 'crn' } })
      expect(mockDataSources.ruralPaymentsCustomer.lockPerson).toHaveBeenCalledWith(
        'personId',
        'my reason',
        'my note'
      )
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith('crn')
    })

    test('throws an error if no reason or note is provided', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn' }

      await expect(
        Mutation.updateLockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateLockCustomer' } }
        )
      ).rejects.toThrow('At least one of reason or note must be provided')
    })

    test('throws an error if empty reason or note is provided', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', note: '', reason: '' }

      await expect(
        Mutation.updateLockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateLockCustomer' } }
        )
      ).rejects.toThrow('At least one of reason or note must be provided')
    })

    test('throws 404 if the person is not found', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockRejectedValue(new Error('Not Found'))
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason' }

      await expect(
        Mutation.updateLockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateLockCustomer' } }
        )
      ).rejects.toThrow('Not Found')
    })

    test('records the personId account and a locked person entity', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason', note: 'my note' }
      const info = { path: { key: 'updateLockCustomer' } }

      await Mutation.updateLockCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'personId')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'locked',
        entityid: 'crn'
      })
    })

    test('throws 404 and records undefined personId if the person is not found', async () => {
      const info = { path: { key: 'updateLockCustomer' } }
      const input = { crn: 'crn', reason: 'my reason' }
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockRejectedValue(new Error('Not Found'))
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await expect(
        Mutation.updateLockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateLockCustomer' } }
        )
      ).rejects.toThrow('Not Found')

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', undefined)
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'locked',
        entityid: 'crn'
      })
    })
  })

  describe('sendConfirmEmailAddressEmail', () => {
    const defraIdContext = { crn: () => 'crn' }

    beforeEach(() => {
      mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue(mockPerson)
      mockDataSources.ruralPaymentsCustomer.confirmEmail.mockResolvedValue({
        id: 'digitalContactPartyId'
      })
    })

    test('confirms the email to obtain the digitalContactPartyId, then sends the verification email', async () => {
      await Mutation.sendConfirmEmailAddressEmail(
        null,
        {},
        withServices({ dataSources: mockDataSources, defraIdContext })
      )

      expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).toHaveBeenCalledWith(
        'currentId',
        'currentEmail'
      )
      expect(mockDataSources.ruralPaymentsCustomer.sendVerificationEmail).toHaveBeenCalledWith(
        'digitalContactPartyId',
        'currentEmail'
      )
    })

    test('saves an email validation record before sending the verification email', async () => {
      await Mutation.sendConfirmEmailAddressEmail(
        null,
        {},
        withServices({ dataSources: mockDataSources, defraIdContext })
      )

      expect(mockDataSources.ruralPaymentsCustomer.saveEmailValidation).toHaveBeenCalledWith({
        customerReference: 'crn',
        partyDigitalContactId: 'digitalContactPartyId',
        email: 'currentEmail',
        linkSentDate: expect.any(String)
      })

      const [saveCallOrder, sendCallOrder] = [
        mockDataSources.ruralPaymentsCustomer.saveEmailValidation.mock.invocationCallOrder[0],
        mockDataSources.ruralPaymentsCustomer.sendVerificationEmail.mock.invocationCallOrder[0]
      ]
      expect(saveCallOrder).toBeLessThan(sendCallOrder)
    })

    test('returns success', async () => {
      const result = await Mutation.sendConfirmEmailAddressEmail(
        null,
        {},
        withServices({ dataSources: mockDataSources, defraIdContext })
      )

      expect(result).toEqual({
        success: true
      })
    })

    test('throws CUSTOMER_MISSING_EMAIL and does not attempt to send an email when the customer has no email address', async () => {
      mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue({
        ...mockPerson,
        email: null
      })

      await expect(
        Mutation.sendConfirmEmailAddressEmail(
          null,
          {},
          withServices({ dataSources: mockDataSources, defraIdContext })
        )
      ).rejects.toMatchObject({
        message: 'Customer has no email address',
        extensions: { code: 'CUSTOMER_MISSING_EMAIL', http: { status: 400 } }
      })

      expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer.saveEmailValidation).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer.sendVerificationEmail).not.toHaveBeenCalled()
    })

    test.each([true, 'true'])(
      'throws EMAIL_ALREADY_VERIFIED and does not attempt to send an email when emailValidated is %p',
      async (emailValidated) => {
        mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue({
          ...mockPerson,
          emailValidated
        })

        await expect(
          Mutation.sendConfirmEmailAddressEmail(
            null,
            {},
            withServices({ dataSources: mockDataSources, defraIdContext })
          )
        ).rejects.toMatchObject({
          message: 'Customer email address is already verified',
          extensions: { code: 'EMAIL_ALREADY_VERIFIED', http: { status: 400 } }
        })

        expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).not.toHaveBeenCalled()
        expect(mockDataSources.ruralPaymentsCustomer.saveEmailValidation).not.toHaveBeenCalled()
        expect(mockDataSources.ruralPaymentsCustomer.sendVerificationEmail).not.toHaveBeenCalled()
      }
    )

    test('throws EMAIL_ALREADY_REGISTERED and does not attempt to send an email when confirmEmail returns a 409', async () => {
      mockDataSources.ruralPaymentsCustomer.confirmEmail.mockRejectedValue(new HttpError(409))

      await expect(
        Mutation.sendConfirmEmailAddressEmail(
          null,
          { input: { email: 'new@example.com' } },
          withServices({ dataSources: mockDataSources, defraIdContext })
        )
      ).rejects.toMatchObject({
        message: 'Email address is already in use by another customer',
        extensions: { code: 'EMAIL_ALREADY_REGISTERED', http: { status: 400 } }
      })

      expect(mockDataSources.ruralPaymentsCustomer.saveEmailValidation).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer.sendVerificationEmail).not.toHaveBeenCalled()
    })

    test('rethrows other errors from confirmEmail', async () => {
      const error = new HttpError(500)
      mockDataSources.ruralPaymentsCustomer.confirmEmail.mockRejectedValue(error)

      await expect(
        Mutation.sendConfirmEmailAddressEmail(
          null,
          {},
          withServices({ dataSources: mockDataSources, defraIdContext })
        )
      ).rejects.toBe(error)
    })

    describe('when an email is given', () => {
      test('confirms and saves the email validation against the given email', async () => {
        await Mutation.sendConfirmEmailAddressEmail(
          null,
          { input: { email: 'new@example.com' } },
          withServices({ dataSources: mockDataSources, defraIdContext })
        )

        expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).toHaveBeenCalledWith(
          'currentId',
          'new@example.com'
        )
        expect(mockDataSources.ruralPaymentsCustomer.saveEmailValidation).toHaveBeenCalledWith({
          customerReference: 'crn',
          partyDigitalContactId: 'digitalContactPartyId',
          email: 'new@example.com',
          linkSentDate: expect.any(String)
        })
        expect(mockDataSources.ruralPaymentsCustomer.sendVerificationEmail).toHaveBeenCalledWith(
          'digitalContactPartyId',
          'new@example.com'
        )
      })

      test('throws CUSTOMER_MISSING_EMAIL when the customer has no current email address', async () => {
        mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue({
          ...mockPerson,
          email: null
        })

        await expect(
          Mutation.sendConfirmEmailAddressEmail(
            null,
            { input: { email: 'new@example.com' } },
            withServices({ dataSources: mockDataSources, defraIdContext })
          )
        ).rejects.toMatchObject({
          message: 'Customer has no email address',
          extensions: { code: 'CUSTOMER_MISSING_EMAIL', http: { status: 400 } }
        })

        expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).not.toHaveBeenCalled()
      })

      test('sends the email when the current email address is already verified', async () => {
        mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue({
          ...mockPerson,
          emailValidated: true
        })

        const result = await Mutation.sendConfirmEmailAddressEmail(
          null,
          { input: { email: 'new@example.com' } },
          withServices({ dataSources: mockDataSources, defraIdContext })
        )

        expect(result).toEqual({ success: true })
      })

      test('throws EMAIL_ALREADY_VERIFIED when it matches the verified current email address', async () => {
        mockDataSources.ruralPaymentsCustomer.getExternalPerson.mockResolvedValue({
          ...mockPerson,
          emailValidated: true
        })

        await expect(
          Mutation.sendConfirmEmailAddressEmail(
            null,
            { input: { email: 'CURRENTEMAIL' } },
            withServices({ dataSources: mockDataSources, defraIdContext })
          )
        ).rejects.toMatchObject({ extensions: { code: 'EMAIL_ALREADY_VERIFIED' } })

        expect(mockDataSources.ruralPaymentsCustomer.confirmEmail).not.toHaveBeenCalled()
      })
    })

    test('records the customer and digital contact accounts and an entity for the audit trail', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const info = {
        path: { key: 'sendConfirmEmailAddressEmail', typename: 'Mutation', prev: undefined }
      }

      await Mutation.sendConfirmEmailAddressEmail(
        null,
        {},
        withServices({ dataSources: mockDataSources, auditTrail, defraIdContext }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'currentId')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(
        info,
        'digitalContactPartyId',
        'digitalContactPartyId'
      )
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'verification-email-sent',
        entityid: 'crn'
      })
    })

    test('throws Unauthorized and does not look up the customer when there is no Defra ID context', async () => {
      await expect(
        Mutation.sendConfirmEmailAddressEmail(
          null,
          {},
          withServices({ dataSources: mockDataSources })
        )
      ).rejects.toBeInstanceOf(Unauthorized)

      expect(mockDataSources.ruralPaymentsCustomer.getExternalPerson).not.toHaveBeenCalled()
    })

    test('does not throw when no audit trail is supplied', async () => {
      await Mutation.sendConfirmEmailAddressEmail(
        null,
        {},
        withServices({ dataSources: mockDataSources, defraIdContext })
      )
    })
  })

  describe('updateUnlockCustomer', () => {
    test('unlocks a customer through the GraphQL mutation', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason', note: 'my note' }

      const result = await Mutation.updateUnlockCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        { path: { key: 'updateUnlockCustomer' } }
      )

      expect(result).toEqual({ success: true, customer: { personId: 'personId', crn: 'crn' } })
      expect(mockDataSources.ruralPaymentsCustomer.unlockPerson).toHaveBeenCalledWith(
        'personId',
        'my reason',
        'my note'
      )
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith('crn')
    })

    test('throws an error if no reason or note is provided', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn' }

      await expect(
        Mutation.updateUnlockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateUnlockCustomer' } }
        )
      ).rejects.toThrow('At least one of reason or note must be provided')
    })

    test('throws an error if empty reason or note is provided', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', note: '', reason: '' }

      await expect(
        Mutation.updateUnlockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateUnlockCustomer' } }
        )
      ).rejects.toThrow('At least one of reason or note must be provided')
    })

    test('throws 404 if the person is not found', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockRejectedValue(new Error('Not Found'))
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason' }

      await expect(
        Mutation.updateUnlockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateUnlockCustomer' } }
        )
      ).rejects.toThrow('Not Found')
    })

    test('records the personId account and a unlocked person entity', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
      const input = { crn: 'crn', reason: 'my reason', note: 'my note' }
      const info = { path: { key: 'updateUnlockCustomer' } }

      await Mutation.updateUnlockCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'personId')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'unlocked',
        entityid: 'crn'
      })
    })

    test('throws 404 and records undefined personId if the person is not found', async () => {
      const info = { path: { key: 'updateUnlockCustomer' } }
      const input = { crn: 'crn', reason: 'my reason' }
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockRejectedValue(new Error('Not Found'))
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await expect(
        Mutation.updateUnlockCustomer(
          null,
          { input },
          withServices({ dataSources: mockDataSources, auditTrail }),
          { path: { key: 'updateUnlockCustomer' } }
        )
      ).rejects.toThrow('Not Found')

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', undefined)
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: 'unlocked',
        entityid: 'crn'
      })
    })
  })

  describe('updateDeactivateCustomer', () => {
    const info = { path: { key: 'updateDeactivateCustomer' } }
    let auditTrail

    beforeEach(() => {
      auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    })

    const deactivate = (input) =>
      Mutation.updateDeactivateCustomer(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

    test('deactivates the person found for the crn', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      const result = await deactivate({ crn: 'crn', reason: 'my reason', note: 'my note' })

      // assert
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith('crn')
      expect(mockDataSources.ruralPaymentsCustomer.deactivatePerson).toHaveBeenCalledWith(
        'personId',
        'my reason',
        'my note'
      )
      expect(result).toEqual({ success: true, customer: { personId: 'personId', crn: 'crn' } })
    })

    test.each([
      ['only a reason is given', { reason: 'my reason' }, ['my reason', undefined]],
      ['only a note is given', { note: 'my note' }, [undefined, 'my note']],
      ['the note is only spaces', { reason: 'my reason', note: '  ' }, ['my reason', undefined]],
      ['the reason is empty', { reason: '', note: 'my note' }, [undefined, 'my note']]
    ])('deactivates when %s, sending only what was given', async (_, fields, expected) => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      await deactivate({ crn: 'crn', ...fields })

      // assert
      expect(mockDataSources.ruralPaymentsCustomer.deactivatePerson).toHaveBeenCalledWith(
        'personId',
        ...expected
      )
    })

    test.each([
      ['neither is given', {}],
      ['both are empty', { reason: '', note: '' }],
      ['both are only spaces', { reason: '   ', note: '  ' }]
    ])('refuses without calling upstream when %s', async (_, fields) => {
      // arrange / act
      const error = await deactivate({ crn: 'crn', ...fields }).catch((e) => e)

      // assert
      expect(error.message).toBe('At least one of reason or note must be provided')
      expect(error.extensions.code).toBe('REASON_OR_NOTE_REQUIRED')
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer.deactivatePerson).not.toHaveBeenCalled()
    })

    test('sends the reason and note without surrounding spaces', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      await deactivate({ crn: 'crn', reason: '  my reason ', note: ' my note  ' })

      // assert
      expect(mockDataSources.ruralPaymentsCustomer.deactivatePerson).toHaveBeenCalledWith(
        'personId',
        'my reason',
        'my note'
      )
    })

    const deactivatedPersonEntity = { entity: 'person', action: 'deactivated', entityid: 'crn' }

    test('audits the crn, the personId and a deactivated person', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      await deactivate({ crn: 'crn', reason: 'my reason', note: 'my note' })

      // assert
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'personId')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, deactivatedPersonEntity)
    })

    test('audits the crn when the reason or note is refused', async () => {
      // arrange / act
      await deactivate({ crn: 'crn', reason: '', note: '' }).catch(() => {})

      // assert
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, deactivatedPersonEntity)
    })

    test('audits the crn but no personId when the person is not found', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue(null)
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      // act
      const error = await deactivate({ crn: 'crn', reason: 'r', note: 'n' }).catch((e) => e)

      // assert
      expect(error.message).toBe('Not Found')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(info, 'personId', expect.anything())
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, deactivatedPersonEntity)
      expect(mockDataSources.ruralPaymentsCustomer.deactivatePerson).not.toHaveBeenCalled()
    })

    test('audits the crn and personId when the upstream deactivate fails', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')
      mockDataSources.ruralPaymentsCustomer.deactivatePerson.mockRejectedValue(
        new Error('Upstream error')
      )

      // act
      const error = await deactivate({ crn: 'crn', reason: 'r', note: 'n' }).catch((e) => e)

      // assert
      expect(error.message).toBe('Upstream error')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'personId')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, deactivatedPersonEntity)
    })
  })

  describe('updateCustomerAuthenticationQuestions', () => {
    const info = { path: { key: 'updateCustomerAuthenticationQuestions' } }
    const answers = {
      memorableDate: 'my date',
      memorableEvent: 'my event',
      memorableLocation: 'my location'
    }
    let auditTrail

    beforeEach(() => {
      auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    })

    // As in app/graphql/context.js, the Defra ID context is on both the GraphQL context and the
    // RuralPaymentsCustomer data source
    const updateAuthenticationQuestions = (input, defraIdContext) => {
      mockDataSources.ruralPaymentsCustomer.defraIdContext = defraIdContext
      return Mutation.updateCustomerAuthenticationQuestions(
        null,
        { input },
        withServices({ dataSources: mockDataSources, auditTrail, defraIdContext }),
        info
      )
    }

    test('saves the answers for the crn and returns the customer', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      const result = await updateAuthenticationQuestions({ crn: 'crn', ...answers })

      // assert
      expect(
        mockDataSources.ruralPaymentsCustomer.saveAuthenticateAnswersByCRN
      ).toHaveBeenCalledWith('crn', answers)
      expect(result).toEqual({ success: true, customer: { crn: 'crn', personId: 'personId' } })
    })

    test('audits the crn, the personId and an updated authenticate question', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      // act
      await updateAuthenticationQuestions({ crn: 'crn', ...answers })

      // assert
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'personId')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'authenticate-question',
        action: 'updated',
        entityid: 'crn'
      })
    })

    test('saves the answers when an external user gives the crn in their token', async () => {
      // arrange
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')
      const defraIdContext = fakeDefraIdContext('crn')

      // act
      const result = await updateAuthenticationQuestions({ crn: 'crn', ...answers }, defraIdContext)

      // assert
      expect(
        mockDataSources.ruralPaymentsCustomer.saveAuthenticateAnswersByCRN
      ).toHaveBeenCalledWith('crn', answers)
      expect(result).toEqual({ success: true, customer: { crn: 'crn', personId: 'personId' } })
    })

    test('refuses an external user giving a crn other than the one in their token', async () => {
      // arrange
      const defraIdContext = fakeDefraIdContext('own-crn')

      // act
      const error = await updateAuthenticationQuestions(
        { crn: 'crn', ...answers },
        defraIdContext
      ).catch((e) => e)

      // assert
      expect(error.message).toBe('Defra ID token is not valid for the provided CRN')
      expect(error.extensions.code).toBe('FORBIDDEN')
      expect(error.extensions.http).toEqual({ status: 403 })
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).not.toHaveBeenCalled()
      expect(
        mockDataSources.ruralPaymentsCustomer.saveAuthenticateAnswersByCRN
      ).not.toHaveBeenCalled()
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
    })

    test('does not save the answers when the customer is not found', async () => {
      // arrange
      mockDataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockRejectedValue(
        new Error('Not Found')
      )

      // act / assert
      await expect(updateAuthenticationQuestions({ crn: 'crn', ...answers })).rejects.toThrow(
        'Not Found'
      )
      expect(
        mockDataSources.ruralPaymentsCustomer.saveAuthenticateAnswersByCRN
      ).not.toHaveBeenCalled()
      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', 'crn')
    })
  })

  describe.each([
    ['updateLockCustomer', 'lockPerson', 'locked'],
    ['updateUnlockCustomer', 'unlockPerson', 'unlocked'],
    ['updateDeactivateCustomer', 'deactivatePerson', 'deactivated']
  ])('%s with protected CRNs', (mutationName, dataSourceMethod, auditAction) => {
    const protectedCrnsKey = 'customer.protectedCrns'
    let originalProtectedCrns

    beforeEach(() => {
      originalProtectedCrns = config.get(protectedCrnsKey)
      config.set(protectedCrnsKey, '9100000001, 9100000002')
    })

    afterEach(() => {
      config.set(protectedCrnsKey, originalProtectedCrns)
    })

    const info = { path: { key: mutationName } }

    const run = (crn, auditTrail) =>
      Mutation[mutationName](
        null,
        { input: { crn, reason: 'my reason', note: 'my note' } },
        withServices({ dataSources: mockDataSources, auditTrail }),
        info
      )

    test('throws Forbidden and does not call Rural Payments for a protected CRN', async () => {
      await expect(run('9100000002')).rejects.toMatchObject({
        extensions: { code: 'FORBIDDEN' }
      })
      expect(mockDataSources.mongoCustomer.findPersonIdByCRN).not.toHaveBeenCalled()
      expect(mockDataSources.ruralPaymentsCustomer[dataSourceMethod]).not.toHaveBeenCalled()
    })

    test('still audits the attempt for a protected CRN', async () => {
      const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }

      await expect(run('9100000002', auditTrail)).rejects.toThrow()

      expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9100000002')
      expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
        entity: 'person',
        action: auditAction,
        entityid: '9100000002'
      })
    })

    test('proceeds for a CRN that is not protected', async () => {
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      await run('9100000003')

      expect(mockDataSources.ruralPaymentsCustomer[dataSourceMethod]).toHaveBeenCalledWith(
        'personId',
        'my reason',
        'my note'
      )
    })

    test('proceeds when no protected CRNs are configured', async () => {
      config.set(protectedCrnsKey, null)
      mockDataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('personId')

      await run('9100000002')

      expect(mockDataSources.ruralPaymentsCustomer[dataSourceMethod]).toHaveBeenCalled()
    })
  })
})
