import { beforeEach, describe, expect, vi, test } from 'vitest'
import { Permissions } from '../../../../app/data-sources/static/permissions.js'
import { transformBusinessDetailsToOrgDetailsCreate } from '../../../../app/transformers/rural-payments/business.js'

const mockBusinessCommonModule = {
  businessDetailsUpdateResolver: vi.fn(),
  businessAdditionalDetailsUpdateResolver: vi.fn(),
  businessAllFieldsUpdateResolver: vi.fn(),
  retrieveOrgIdBySbi: vi.fn(),
  businessLockResolver: vi.fn(),
  businessUnlockResolver: vi.fn(),
  businessReactivateResolver: vi.fn(),
  businessDeactivateResolver: vi.fn(),
  retrieveFrnBySbi: vi.fn(),
  validatePhoneHasNumber: vi.fn()
}
const mockCustomerCommonModule = {
  retrievePersonIdByCRN: vi.fn()
}
vi.doMock('../../../../app/graphql/resolvers/business/common.js', () => mockBusinessCommonModule)
vi.doMock('../../../../app/graphql/resolvers/customer/common.js', () => mockCustomerCommonModule)
const { Mutation, UpdateBusinessResponse } =
  await import('../../../../app/graphql/resolvers/business/mutation.js')

describe('Business Details Mutation resolvers', () => {
  const mockArgs = { input: { name: 'Test Business' } }
  const mockContext = { user: { id: 'user1' } }
  const mockInfo = {}

  test('updateBusinessName calls businessDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessName({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessPhone calls businessDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessPhone({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessEmail calls businessDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessEmail({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessAddress calls businessDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessAddress({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessVAT calls businessAdditionalDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessVAT({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })
})

describe('Business Additional Details Mutation resolvers', () => {
  const mockArgs = { input: { name: 'Test Business' } }
  const mockContext = { user: { id: 'user1' } }
  const mockInfo = {}

  test('updateBusinessLegalStatus calls businessAdditionalDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessLegalStatus({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessAdditionalDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessType calls businessAdditionalDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessType({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessAdditionalDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessDateStartedFarming calls businessAdditionalDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessDateStartedFarming({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessAdditionalDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessRegistrationNumbers calls businessAdditionalDetailsUpdateResolver', async () => {
    await Mutation.updateBusinessRegistrationNumbers({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessAdditionalDetailsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })

  test('updateBusinessAllFields calls businessAllFieldsUpdateResolver', async () => {
    await Mutation.updateBusinessAllFields({}, mockArgs, mockContext, mockInfo)
    expect(mockBusinessCommonModule.businessAllFieldsUpdateResolver).toHaveBeenCalledWith(
      {},
      mockArgs,
      mockContext,
      mockInfo
    )
  })
})

describe('Business Mutation UpdateBusinessResponse', () => {
  let dataSources

  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {
        updateBusinessBySBI: vi.fn(),
        getOrganisationById: vi.fn()
      },
      mongoBusiness: {
        getOrgIdBySbi: vi.fn(),
        upsertMappingBySbi: vi.fn()
      }
    }
  })

  test('updateBusinessName returns true when updateBusinessBySBI returns a response', async () => {
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('123')
    dataSources.ruralPaymentsBusiness.getOrganisationById.mockResolvedValue({
      some: 'response'
    })

    const result = await UpdateBusinessResponse.business(
      { business: { sbi: '123' } },
      {},
      { dataSources }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('123', { dataSources })
    expect(result).toEqual({
      land: {
        sbi: '123'
      },
      organisationId: '123',
      sbi: '123',
      payments: {
        sbi: '123'
      }
    })
  })
})

describe('Business Mutation createBusiness', () => {
  let dataSources

  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {
        createOrganisationByPersonId: vi.fn()
      },
      ruralPaymentsCustomer: {
        getPersonIdByCRN: vi.fn()
      },
      mongoBusiness: {
        upsertMappingBySbi: vi.fn()
      }
    }
  })

  test('createBusiness returns business details and success', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
    const mockArgs = {
      input: {
        crn: '123',
        name: 'Acme Farms Ltd',
        vat: '123456789', // sfd-id-check: allow
        traderNumber: 'TR12345',
        vendorNumber: 'VN67890',
        address: {
          withoutUprn: {
            line1: '1 Farm Lane',
            line2: 'Rural Area',
            city: 'Farmville',
            postalCode: 'FV1 2AB',
            country: 'UK'
          }
        },
        correspondenceAddress: {
          withoutUprn: {
            line1: 'PO Box 123',
            city: 'Farmville',
            postalCode: 'FV1 2AB',
            country: 'UK'
          }
        },
        isCorrespondenceAsBusinessAddress: false,
        email: {
          address: 'info@acmefarms.co.uk'
        },
        correspondenceEmail: {
          address: 'correspondence@acmefarms.co.uk'
        },
        phone: {
          landline: '+441234567890',
          mobile: '+441234567891'
        },
        correspondencePhone: {
          landline: '+441234567892'
        },
        legalStatusCode: 1,
        typeCode: 2,
        registrationNumbers: {
          companiesHouse: '12345678',
          charityCommission: '87654321'
        },
        landConfirmed: true,
        hasAdditionalBusinessActivities: false,
        dateStartedFarming: new Date('2021-05-27T12:46:17.305Z')
      }
    }
    const mockInfo = {}
    const { crn: _, ...businessDetails } = mockArgs.input
    const orgDetailsInput = transformBusinessDetailsToOrgDetailsCreate(businessDetails)
    // Some additional values are returned beyond the input
    const orgDetails = {
      ...orgDetailsInput,
      sbi: 'sbi',
      id: 'orgId'
    }

    dataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue('personId')
    dataSources.ruralPaymentsBusiness.createOrganisationByPersonId.mockResolvedValue(orgDetails)

    const response = await Mutation.createBusiness({}, mockArgs, { dataSources }, mockInfo)

    expect(mockBusinessCommonModule.validatePhoneHasNumber).toHaveBeenCalledWith(
      mockArgs.input.phone
    )
    expect(mockCustomerCommonModule.retrievePersonIdByCRN).toHaveBeenCalledWith('123', dataSources)
    expect(dataSources.ruralPaymentsBusiness.createOrganisationByPersonId).toHaveBeenCalledWith(
      'personId',
      orgDetailsInput
    )
    expect(response).toEqual({
      // Response is nearly identical to the input just with undefined in unprovided values and
      // typeCode and legalStatusCode are mapped to return objects
      success: true,
      business: {
        info: {
          name: 'Acme Farms Ltd',
          reference: undefined,
          vat: '123456789', // sfd-id-check: allow
          traderNumber: 'TR12345',
          vendorNumber: 'VN67890',
          address: {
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
          },
          correspondenceAddress: {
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
        },
        organisationId: 'orgId',
        sbi: 'sbi'
      }
    })
  })

  test('records the sbi/organisationId accounts and a created business entity on the audit trail', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
    dataSources.ruralPaymentsBusiness.createOrganisationByPersonId.mockResolvedValue({
      sbi: 'sbi',
      id: 'orgId'
    })
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'createBusiness', typename: 'Mutation', prev: undefined } }

    await Mutation.createBusiness(
      {},
      { input: { crn: '123', name: 'Acme Farms Ltd' } },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', 'sbi')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', 'orgId')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'business',
      action: 'created',
      entityid: 'sbi'
    })
  })

  test('still records a created business entity, but no accounts, when the organisation creation fails', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
    dataSources.ruralPaymentsBusiness.createOrganisationByPersonId.mockRejectedValue(
      new Error('upstream failure')
    )
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'createBusiness', typename: 'Mutation', prev: undefined } }

    await expect(
      Mutation.createBusiness(
        {},
        { input: { crn: '123', name: 'Acme Farms Ltd' } },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('upstream failure')

    expect(auditTrail.recordAccount).not.toHaveBeenCalled()
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'business',
      action: 'created',
      entityid: undefined
    })
    expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
  })

  test('caches the new organisation orgId and frn against its sbi', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
    dataSources.ruralPaymentsBusiness.createOrganisationByPersonId.mockResolvedValue({
      sbi: 'sbi',
      id: 'orgId',
      businessReference: 'frn'
    })

    await Mutation.createBusiness(
      {},
      { input: { crn: '123', name: 'Acme Farms Ltd' } },
      { dataSources },
      {}
    )

    expect(dataSources.mongoBusiness.upsertMappingBySbi).toHaveBeenCalledWith('sbi', {
      orgId: 'orgId',
      frn: 'frn'
    })
  })

  test('caches nothing when the created organisation has no sbi', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('personId')
    dataSources.ruralPaymentsBusiness.createOrganisationByPersonId.mockResolvedValue({
      id: 'orgId'
    })

    const result = await Mutation.createBusiness(
      {},
      { input: { crn: '123', name: 'Acme Farms Ltd' } },
      { dataSources },
      {}
    )

    expect(result.success).toBe(true)
    expect(dataSources.mongoBusiness.upsertMappingBySbi).not.toHaveBeenCalled()
  })
})

describe('Business Mutation createBusinessCustomerBankDetails', () => {
  let dataSources

  const baseInput = {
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

  beforeEach(() => {
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue(5583781)
    mockBusinessCommonModule.retrieveFrnBySbi.mockResolvedValue('10014489653')
    dataSources = {
      ruralPaymentsBusiness: {
        getBankChangeLockedStatus: vi.fn().mockResolvedValue({ locked: false }),
        getBankChangeAccountStatus: vi.fn().mockResolvedValue({
          editable: true,
          submitted: false,
          updatedRecently: false,
          new: false
        }),
        validateBankChange: vi.fn().mockResolvedValue({
          status: 'MATCH',
          message: 'All good',
          attemptsRemaining: 0,
          account: { bank: { name: 'Acme Bank', sortCode: '123456' } }
        }),
        submitBankChange: vi.fn().mockResolvedValue({})
      }
    }
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue(5020949)
  })

  test('passes the defraIdContext to the org id and FRN lookups so external callers are checked against their token', async () => {
    const defraIdContext = { orgId: vi.fn() }

    await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources, defraIdContext }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext
    })
    expect(mockBusinessCommonModule.retrieveFrnBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext
    })
  })

  test("does not continue when the SBI is not in the caller's Defra ID token", async () => {
    const defraIdContext = { orgId: vi.fn() }
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(
      new Error('Defra ID token is not valid for the provided SBI')
    )

    await expect(
      Mutation.createBusinessCustomerBankDetails(
        {},
        { input: baseInput },
        { dataSources, defraIdContext }
      )
    ).rejects.toThrow('Defra ID token is not valid for the provided SBI')

    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('checks locked and account status before validating', async () => {
    await Mutation.createBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })

    expect(dataSources.ruralPaymentsBusiness.getBankChangeLockedStatus).toHaveBeenCalledWith(
      '5583781',
      '5020949'
    )
    expect(dataSources.ruralPaymentsBusiness.getBankChangeAccountStatus).toHaveBeenCalledWith(
      '5583781'
    )
  })

  test('returns BankDetailsLocked when the locked-status endpoint reports locked', async () => {
    dataSources.ruralPaymentsBusiness.getBankChangeLockedStatus.mockResolvedValue({ locked: true })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsLocked',
      message: 'Bank details are locked for changes'
    })
    expect(dataSources.ruralPaymentsBusiness.getBankChangeAccountStatus).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsNotEditable when the account-status endpoint reports not editable', async () => {
    dataSources.ruralPaymentsBusiness.getBankChangeAccountStatus.mockResolvedValue({
      editable: false,
      submitted: true,
      updatedRecently: true,
      new: false
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsNotEditable',
      message: 'Bank details are not currently editable',
      submitted: true,
      updatedRecently: true,
      new: false
    })
    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('validates then submits the bank change', async () => {
    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext: undefined
    })
    expect(mockBusinessCommonModule.retrieveFrnBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext: undefined
    })
    expect(dataSources.ruralPaymentsBusiness.validateBankChange).toHaveBeenCalledWith(
      expect.objectContaining({
        organisationId: '5583781',
        personId: '5020949',
        sbi: '810405990',
        frn: '10014489653',
        crn: '9100209492'
      })
    )
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).toHaveBeenCalledWith(
      dataSources.ruralPaymentsBusiness.validateBankChange.mock.calls[0][0]
    )
    expect(response).toEqual({ __typename: 'BankDetailsSubmitted', success: true })
  })

  test('submits when validation returns PARTIAL_MATCH', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'PARTIAL_MATCH',
      message: 'Some details did not match',
      attemptsRemaining: 0,
      account: { bank: { name: 'Acme Bank' } }
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(dataSources.ruralPaymentsBusiness.submitBankChange).toHaveBeenCalled()
    expect(response).toEqual({ __typename: 'BankDetailsSubmitted', success: true })
  })

  test('propagates the error when validateBankChange fails and does not submit', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockRejectedValue(
      new Error('Internal Server Error')
    )

    await expect(
      Mutation.createBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })
    ).rejects.toThrow('Internal Server Error')

    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('throws and does not submit when validation returns an unexpected status', async () => {
    // arrange
    const logger = { error: vi.fn() }
    dataSources.ruralPaymentsBusiness.logger = logger
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'UNEXPECTED_STATUS',
      attemptsRemaining: 0
    })

    // act / assert
    await expect(
      Mutation.createBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })
    ).rejects.toThrow('Internal Server Error')
    expect(logger.error).toHaveBeenCalledWith(
      'Unexpected bank change validation status',
      expect.objectContaining({ status: 'UNEXPECTED_STATUS' })
    )
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('propagates NotFound when the organisation has no FRN', async () => {
    mockBusinessCommonModule.retrieveFrnBySbi.mockRejectedValue(
      new Error('FRN not found for business')
    )

    await expect(
      Mutation.createBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })
    ).rejects.toThrow('FRN not found for business')

    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('still records the sbi account and an attempted bank-account entity when a lookup fails', async () => {
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(new Error('upstream failure'))
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: { key: 'createBusinessCustomerBankDetails', typename: 'Mutation', prev: undefined }
    }

    await expect(
      Mutation.createBusinessCustomerBankDetails(
        {},
        { input: baseInput },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('upstream failure')

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', baseInput.sbi)
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'bank-account',
      action: 'updated',
      entityid: undefined
    })
  })

  test('returns BankDetailsValidationFailed ', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      message: "Details don't match",
      attemptsRemaining: 2,
      account: { bank: { sortCode: '123456' } }
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsValidationFailed',
      message: "Details don't match",
      attemptsRemaining: 2
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('falls back to a default message', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      attemptsRemaining: 1
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsValidationFailed',
      message: 'Bank details failed validation',
      attemptsRemaining: 1
    })
  })

  test('returns BankDetailsLocked', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      message: "Details don't match",
      attemptsRemaining: 0,
      account: { bank: { sortCode: '123456' } }
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsLocked',
      message: "Details don't match"
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsLocked with default message when none provided', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      attemptsRemaining: 0
    })

    const response = await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsLocked',
      message: 'Bank details failed validation'
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('records sbi/organisationId/frn accounts and an updated bank-account entity on the audit trail', async () => {
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: { key: 'createBusinessCustomerBankDetails', typename: 'Mutation', prev: undefined }
    }

    await Mutation.createBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', baseInput.sbi)
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', '5583781')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'frn', '10014489653')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'bank-account',
      action: 'updated',
      entityid: '10014489653'
    })
  })
})

describe('Business Mutation validateBusinessCustomerBankDetails', () => {
  let dataSources

  const baseInput = {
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

  beforeEach(() => {
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue(5583781)
    mockBusinessCommonModule.retrieveFrnBySbi.mockResolvedValue('10014489653')
    dataSources = {
      ruralPaymentsBusiness: {
        getBankChangeLockedStatus: vi.fn().mockResolvedValue({ locked: false }),
        getBankChangeAccountStatus: vi.fn().mockResolvedValue({
          editable: true,
          submitted: false,
          updatedRecently: false,
          new: false
        }),
        validateBankChange: vi.fn().mockResolvedValue({
          status: 'MATCH',
          message: 'All good',
          attemptsRemaining: 0,
          account: { bank: { name: 'Acme Bank', sortCode: '123456' } }
        }),
        submitBankChange: vi.fn().mockResolvedValue({})
      }
    }
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue(5020949)
  })

  test('passes the defraIdContext to the org id and FRN lookups so external callers are checked against their token', async () => {
    const defraIdContext = { orgId: vi.fn() }

    await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources, defraIdContext }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext
    })
    expect(mockBusinessCommonModule.retrieveFrnBySbi).toHaveBeenCalledWith('810405990', {
      dataSources,
      defraIdContext
    })
  })

  test("does not continue when the SBI is not in the caller's Defra ID token", async () => {
    const defraIdContext = { orgId: vi.fn() }
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(
      new Error('Defra ID token is not valid for the provided SBI')
    )

    await expect(
      Mutation.validateBusinessCustomerBankDetails(
        {},
        { input: baseInput },
        { dataSources, defraIdContext }
      )
    ).rejects.toThrow('Defra ID token is not valid for the provided SBI')

    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsMatched on a full match without submitting', async () => {
    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(dataSources.ruralPaymentsBusiness.validateBankChange).toHaveBeenCalledWith(
      expect.objectContaining({
        organisationId: '5583781',
        personId: '5020949',
        sbi: '810405990',
        frn: '10014489653',
        crn: '9100209492'
      })
    )
    expect(response).toEqual({
      __typename: 'BankDetailsMatched',
      message: 'All good'
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsMatched with default message when none provided', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'MATCH',
      attemptsRemaining: 0
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsMatched',
      message: 'Bank details match'
    })
  })

  test('returns BankDetailsPartialMatch on a partial match without submitting', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'PARTIAL_MATCH',
      message: 'Some details did not match',
      attemptsRemaining: 0,
      account: { bank: { name: 'Acme Bank' } }
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsPartialMatch',
      message: 'Some details did not match'
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsPartialMatch with default message when none provided', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'PARTIAL_MATCH',
      attemptsRemaining: 0
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsPartialMatch',
      message: 'Bank details partially match'
    })
  })

  test('throws when validation returns an unexpected status, logging it on the data source logger', async () => {
    // arrange
    const logger = { error: vi.fn() }
    dataSources.ruralPaymentsBusiness.logger = logger
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'UNEXPECTED_STATUS',
      attemptsRemaining: 0
    })

    // act / assert
    await expect(
      Mutation.validateBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })
    ).rejects.toThrow('Internal Server Error')
    expect(logger.error).toHaveBeenCalledWith('Unexpected bank change validation status', {
      status: 'UNEXPECTED_STATUS',
      code: 'RURALPAYMENTS_API_ERROR_001'
    })
  })

  test('returns BankDetailsValidationFailed when the details do not match', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      message: "Details don't match",
      attemptsRemaining: 2,
      account: { bank: { sortCode: '123456' } }
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsValidationFailed',
      message: "Details don't match",
      attemptsRemaining: 2
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsLocked when no validation attempts remain', async () => {
    dataSources.ruralPaymentsBusiness.validateBankChange.mockResolvedValue({
      status: 'FAILED',
      message: "Details don't match",
      attemptsRemaining: 0
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsLocked',
      message: "Details don't match"
    })
    expect(dataSources.ruralPaymentsBusiness.submitBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsLocked when the locked-status endpoint reports locked', async () => {
    dataSources.ruralPaymentsBusiness.getBankChangeLockedStatus.mockResolvedValue({ locked: true })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsLocked',
      message: 'Bank details are locked for changes'
    })
    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
  })

  test('returns BankDetailsNotEditable when the account-status endpoint reports not editable', async () => {
    dataSources.ruralPaymentsBusiness.getBankChangeAccountStatus.mockResolvedValue({
      editable: false,
      submitted: true,
      updatedRecently: true,
      new: false
    })

    const response = await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources }
    )

    expect(response).toEqual({
      __typename: 'BankDetailsNotEditable',
      message: 'Bank details are not currently editable',
      submitted: true,
      updatedRecently: true,
      new: false
    })
    expect(dataSources.ruralPaymentsBusiness.validateBankChange).not.toHaveBeenCalled()
  })

  test('propagates NotFound when the organisation has no FRN', async () => {
    mockBusinessCommonModule.retrieveFrnBySbi.mockRejectedValue(
      new Error('FRN not found for business')
    )

    await expect(
      Mutation.validateBusinessCustomerBankDetails({}, { input: baseInput }, { dataSources })
    ).rejects.toThrow('FRN not found for business')
  })

  test('still records the sbi account and an attempted bank-account entity when a lookup fails', async () => {
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(new Error('upstream failure'))
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: { key: 'validateBusinessCustomerBankDetails', typename: 'Mutation', prev: undefined }
    }

    await expect(
      Mutation.validateBusinessCustomerBankDetails(
        {},
        { input: baseInput },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('upstream failure')

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', baseInput.sbi)
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'bank-account',
      action: 'validate',
      entityid: undefined
    })
  })

  test('records sbi/organisationId/frn accounts and a validate bank-account entity on the audit trail', async () => {
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: { key: 'validateBusinessCustomerBankDetails', typename: 'Mutation', prev: undefined }
    }

    await Mutation.validateBusinessCustomerBankDetails(
      {},
      { input: baseInput },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', baseInput.sbi)
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', '5583781')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'frn', '10014489653')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'bank-account',
      action: 'validate',
      entityid: '10014489653'
    })
  })
})

describe('Business Mutation updateBusinessLockStatus', () => {
  const mockArgs = { input: { sbi: '123', reason: 'test' } }

  let dataSources
  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {}
    }
  })

  test('updateBusinessLock', async () => {
    await Mutation.updateBusinessLock({}, mockArgs, { dataSources })
    expect(mockBusinessCommonModule.businessLockResolver).toHaveBeenCalledWith({}, mockArgs, {
      dataSources
    })
  })
})

describe('Business Mutation updateBusinessUnlockStatus', () => {
  const mockArgs = { input: { sbi: '123', reason: 'test' } }

  let dataSources
  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {}
    }
  })

  test('updateBusinessUnlock', async () => {
    await Mutation.updateBusinessUnlock({}, mockArgs, { dataSources })
    expect(mockBusinessCommonModule.businessUnlockResolver).toHaveBeenCalledWith({}, mockArgs, {
      dataSources
    })
  })
})

const mutateCustomerPermissionsAndRelationshipToBusinessInput = {
  sbi: '811111111',
  crn: '9111111100',
  role: 'Agent',
  permissions: [{ id: 'BUSINESS_DETAILS', level: 'FULL_PERMISSION' }]
}

const expectedMutateCustomerPermissionsAndRelationshipToBusinessBody = {
  personRoles: [
    {
      role: 'Agent',
      personId: 'person-1'
    }
  ],
  personPrivileges: [
    {
      privilegeNames: ['Full permission - business'],
      personId: 'person-1'
    }
  ]
}

describe('Business Mutation addCustomerToBusiness', () => {
  test('transforms permissions to privilege names for the upstream request', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        createAuthorisationForOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }

    const response = await Mutation.addCustomerToBusiness(
      {},
      { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
      { dataSources }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('811111111', {
      dataSources,
      defraIdContext: undefined
    })
    expect(mockCustomerCommonModule.retrievePersonIdByCRN).toHaveBeenCalledWith(
      '9111111100',
      dataSources
    )
    expect(
      dataSources.ruralPaymentsBusiness.createAuthorisationForOrganisation
    ).toHaveBeenCalledWith('org-1', expectedMutateCustomerPermissionsAndRelationshipToBusinessBody)
    expect(response).toEqual({ success: true })
  })

  test('records audit entity and accounts', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        createAuthorisationForOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'addCustomerToBusiness', typename: 'Mutation', prev: undefined } }

    await Mutation.addCustomerToBusiness(
      {},
      { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', 'org-1')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'person-1')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'created',
      entityid: '811111111-9111111100'
    })
  })

  test('records audit entity even when organisation lookup fails', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(new Error('not found'))
    const dataSources = {
      ruralPaymentsBusiness: {
        createAuthorisationForOrganisation: vi.fn()
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = { path: { key: 'addCustomerToBusiness', typename: 'Mutation', prev: undefined } }

    await expect(
      Mutation.addCustomerToBusiness(
        {},
        { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('not found')

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'created',
      entityid: '811111111-9111111100'
    })
  })
})

describe('Business Mutation updateCustomerPermissionsAndRelationshipToBusiness', () => {
  test('transforms permissions to privilege names for the upstream request', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }

    const response = await Mutation.updateCustomerPermissionsAndRelationshipToBusiness(
      {},
      { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
      { dataSources }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('811111111', {
      dataSources,
      defraIdContext: undefined
    })
    expect(mockCustomerCommonModule.retrievePersonIdByCRN).toHaveBeenCalledWith(
      '9111111100',
      dataSources
    )
    expect(
      dataSources.ruralPaymentsBusiness.updateAuthorisationForPersonOnOrganisation
    ).toHaveBeenCalledWith(
      'org-1',
      'person-1',
      expectedMutateCustomerPermissionsAndRelationshipToBusinessBody
    )
    expect(response).toEqual({ success: true })
  })

  test('records audit entity and accounts', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: {
        key: 'updateCustomerPermissionsAndRelationshipToBusiness',
        typename: 'Mutation',
        prev: undefined
      }
    }

    await Mutation.updateCustomerPermissionsAndRelationshipToBusiness(
      {},
      { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', 'org-1')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'person-1')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'updated',
      entityid: '811111111-9111111100'
    })
  })

  test('records audit entity even when organisation lookup fails', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(new Error('not found'))
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn()
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: {
        key: 'updateCustomerPermissionsAndRelationshipToBusiness',
        typename: 'Mutation',
        prev: undefined
      }
    }

    await expect(
      Mutation.updateCustomerPermissionsAndRelationshipToBusiness(
        {},
        { input: mutateCustomerPermissionsAndRelationshipToBusinessInput },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('not found')

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'updated',
      entityid: '811111111-9111111100'
    })
  })
})

describe('Business Mutation deleteCustomerFromBusiness', () => {
  test('sends empty roles and privileges to the update endpoint to unlink the customer', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }

    const response = await Mutation.deleteCustomerFromBusiness(
      {},
      { input: { sbi: '811111111', crn: '9111111100' } },
      { dataSources }
    )

    expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('811111111', {
      dataSources,
      defraIdContext: undefined
    })
    expect(mockCustomerCommonModule.retrievePersonIdByCRN).toHaveBeenCalledWith(
      '9111111100',
      dataSources
    )
    expect(
      dataSources.ruralPaymentsBusiness.updateAuthorisationForPersonOnOrganisation
    ).toHaveBeenCalledWith('org-1', 'person-1', {
      personRoles: [],
      personPrivileges: []
    })
    expect(response).toEqual({ success: true })
  })

  test('records audit entity and accounts', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: {
        key: 'deleteCustomerFromBusiness',
        typename: 'Mutation',
        prev: undefined
      }
    }

    await Mutation.deleteCustomerFromBusiness(
      {},
      { input: { sbi: '811111111', crn: '9111111100' } },
      { dataSources, auditTrail },
      info
    )

    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'organisationId', 'org-1')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'personId', 'person-1')
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'deleted',
      entityid: '811111111-9111111100'
    })
  })

  test('records audit entity even when organisation lookup fails', async () => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(new Error('not found'))
    const dataSources = {
      ruralPaymentsBusiness: {
        updateAuthorisationForPersonOnOrganisation: vi.fn()
      },
      permissions: new Permissions()
    }
    const auditTrail = { recordAccount: vi.fn(), recordEntity: vi.fn() }
    const info = {
      path: {
        key: 'deleteCustomerFromBusiness',
        typename: 'Mutation',
        prev: undefined
      }
    }

    await expect(
      Mutation.deleteCustomerFromBusiness(
        {},
        { input: { sbi: '811111111', crn: '9111111100' } },
        { dataSources, auditTrail },
        info
      )
    ).rejects.toThrow('not found')

    expect(
      dataSources.ruralPaymentsBusiness.updateAuthorisationForPersonOnOrganisation
    ).not.toHaveBeenCalled()
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'sbi', '811111111')
    expect(auditTrail.recordAccount).toHaveBeenCalledWith(info, 'crn', '9111111100')
    expect(auditTrail.recordAccount).not.toHaveBeenCalledWith(
      info,
      'organisationId',
      expect.anything()
    )
    expect(auditTrail.recordEntity).toHaveBeenCalledWith(info, {
      entity: 'permission',
      action: 'deleted',
      entityid: '811111111-9111111100'
    })
  })
})

describe('Business Mutation updateBusinessReactivate', () => {
  const mockArgs = { input: { sbi: '123', reason: 'test' } }

  let dataSources
  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {}
    }
  })

  test('updateBusinessReactivate', async () => {
    // act
    await Mutation.updateBusinessReactivate({}, mockArgs, { dataSources })

    // assert
    expect(mockBusinessCommonModule.businessReactivateResolver).toHaveBeenCalledWith({}, mockArgs, {
      dataSources
    })
  })
})

describe('Business Mutation updateBusinessDeactivate', () => {
  const mockArgs = { input: { sbi: '123', reason: 'test' } }

  let dataSources
  beforeEach(() => {
    dataSources = {
      ruralPaymentsBusiness: {}
    }
  })

  test('updateBusinessDeactivate', async () => {
    await Mutation.updateBusinessDeactivate({}, mockArgs, { dataSources })

    expect(mockBusinessCommonModule.businessDeactivateResolver).toHaveBeenCalledWith({}, mockArgs, {
      dataSources
    })
  })
})

describe('Business Mutation customer permission mutations with a defraIdContext', () => {
  const cases = [
    {
      name: 'addCustomerToBusiness',
      input: mutateCustomerPermissionsAndRelationshipToBusinessInput,
      upstream: 'createAuthorisationForOrganisation'
    },
    {
      name: 'updateCustomerPermissionsAndRelationshipToBusiness',
      input: mutateCustomerPermissionsAndRelationshipToBusinessInput,
      upstream: 'updateAuthorisationForPersonOnOrganisation'
    },
    {
      name: 'deleteCustomerFromBusiness',
      input: { sbi: '811111111', crn: '9111111100' },
      upstream: 'updateAuthorisationForPersonOnOrganisation'
    }
  ]

  let dataSources
  const defraIdContext = { orgId: vi.fn() }

  beforeEach(() => {
    mockCustomerCommonModule.retrievePersonIdByCRN.mockResolvedValue('person-1')
    dataSources = {
      ruralPaymentsBusiness: {
        createAuthorisationForOrganisation: vi.fn().mockResolvedValue({ success: true }),
        updateAuthorisationForPersonOnOrganisation: vi.fn().mockResolvedValue({ success: true })
      },
      permissions: new Permissions()
    }
  })

  test.each(cases)(
    '$name passes the defraIdContext to retrieveOrgIdBySbi so external callers are checked against their token',
    async ({ name, input, upstream }) => {
      mockBusinessCommonModule.retrieveOrgIdBySbi.mockResolvedValue('org-1')

      await Mutation[name]({}, { input }, { dataSources, defraIdContext })

      expect(mockBusinessCommonModule.retrieveOrgIdBySbi).toHaveBeenCalledWith('811111111', {
        dataSources,
        defraIdContext
      })
      expect(dataSources.ruralPaymentsBusiness[upstream]).toHaveBeenCalledWith(
        'org-1',
        ...(upstream === 'createAuthorisationForOrganisation' ? [] : ['person-1']),
        expect.any(Object)
      )
    }
  )

  test.each(cases)(
    "$name does not call upstream when the SBI is not in the caller's Defra ID token",
    async ({ name, input, upstream }) => {
      mockBusinessCommonModule.retrieveOrgIdBySbi.mockRejectedValue(
        new Error('Defra ID token is not valid for the provided SBI')
      )

      await expect(Mutation[name]({}, { input }, { dataSources, defraIdContext })).rejects.toThrow(
        'Defra ID token is not valid for the provided SBI'
      )

      expect(dataSources.ruralPaymentsBusiness[upstream]).not.toHaveBeenCalled()
    }
  )
})
