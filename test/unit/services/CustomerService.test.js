import { beforeEach, describe, expect, vi, test } from 'vitest'
import { CRN_MISMATCH_MESSAGE } from '../../../app/auth/defra-id.js'
import { Forbidden } from '../../../app/errors/graphql.js'
import { CustomerService } from '../../../app/services/CustomerService.js'
import { fakeDefraIdContext } from '../../test-helpers/defra-id.js'

describe('CustomerService.retrievePersonIdByCRN', () => {
  let dataSources
  let defraIdContext

  const retrievePersonIdByCRN = (crn) =>
    new CustomerService({ dataSources, defraIdContext }).retrievePersonIdByCRN(crn)

  beforeEach(() => {
    defraIdContext = undefined
    dataSources = {
      ruralPaymentsCustomer: {
        getPersonIdByCRN: vi.fn(),
        logger: { warn: vi.fn() }
      },
      mongoCustomer: {
        findPersonIdByCRN: vi.fn(),
        upsertPersonIdByCRN: vi.fn()
      }
    }
  })

  test('returns personId from Mongo when found', async () => {
    dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('mongoPersonId')

    const crn = '9234567890'
    const result = await retrievePersonIdByCRN(crn)

    expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(result).toBe('mongoPersonId')
  })

  test('falls back to return personId from upstream request when not found in Mongo', async () => {
    const crn = '9234567890'
    const personId = 'rpPersonId'
    dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue(undefined)
    dataSources.mongoCustomer.upsertPersonIdByCRN.mockResolvedValue(undefined)
    dataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue(personId)

    const result = await retrievePersonIdByCRN(crn)

    expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(dataSources.mongoCustomer.upsertPersonIdByCRN).toHaveBeenCalledWith(crn, personId)
    expect(dataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(result).toBe('rpPersonId')
  })

  test('handles MongoDB fetch error by logging and falling back to upstream request', async () => {
    const crn = '9234567890'
    const personId = 'rpPersonId'
    const mongoError = new Error('MongoDB error')
    dataSources.mongoCustomer.findPersonIdByCRN.mockRejectedValue(mongoError)
    dataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue(personId)

    const result = await retrievePersonIdByCRN(crn)

    expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(dataSources.ruralPaymentsCustomer.logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('Error retrieving personId from MongoDB for CRN: ******7890'),
      expect.objectContaining({
        crn,
        error: mongoError
      })
    )
    expect(dataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(result).toBe(personId)
  })

  test('logs and returns personId if there is a problem inserting into Mongo', async () => {
    const crn = '9234567890'
    const personId = 'rpPersonId'
    const mongoError = new Error('MongoDB error')
    dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue(undefined)
    dataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue(personId)
    dataSources.mongoCustomer.upsertPersonIdByCRN.mockRejectedValue(mongoError)

    const result = await retrievePersonIdByCRN(crn)

    expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(dataSources.mongoCustomer.upsertPersonIdByCRN).toHaveBeenCalledWith(crn, personId)
    expect(dataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith(crn)
    expect(result).toBe(personId)
  })

  describe('with a Defra ID token', () => {
    const externalUserCrn = '9234567890'
    const otherCustomerCrn = '9111111111'

    beforeEach(() => {
      defraIdContext = fakeDefraIdContext(externalUserCrn)
    })

    test('rejects another CRN before reading the Mongo cache', async () => {
      // A cached personId would otherwise be returned without reaching the data source's own check
      dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('otherPersonId')

      await expect(retrievePersonIdByCRN(otherCustomerCrn)).rejects.toEqual(
        new Forbidden(CRN_MISMATCH_MESSAGE)
      )

      expect(dataSources.mongoCustomer.findPersonIdByCRN).not.toHaveBeenCalled()
      expect(dataSources.ruralPaymentsCustomer.getPersonIdByCRN).not.toHaveBeenCalled()
    })

    test('returns the cached personId for the external user CRN', async () => {
      dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue('mongoPersonId')

      await expect(retrievePersonIdByCRN(externalUserCrn)).resolves.toBe('mongoPersonId')
    })

    test('falls back to return personId from upstream request when not found in Mongo', async () => {
      const personId = 'rpPersonId'
      dataSources.mongoCustomer.findPersonIdByCRN.mockResolvedValue(undefined)
      dataSources.mongoCustomer.upsertPersonIdByCRN.mockResolvedValue(undefined)
      dataSources.ruralPaymentsCustomer.getPersonIdByCRN.mockResolvedValue(personId)

      await expect(retrievePersonIdByCRN(externalUserCrn)).resolves.toBe(personId)

      expect(dataSources.mongoCustomer.findPersonIdByCRN).toHaveBeenCalledWith(externalUserCrn)
      expect(dataSources.ruralPaymentsCustomer.getPersonIdByCRN).toHaveBeenCalledWith(
        externalUserCrn
      )
      expect(dataSources.mongoCustomer.upsertPersonIdByCRN).toHaveBeenCalledWith(
        externalUserCrn,
        personId
      )
    })
  })
})
