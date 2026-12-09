import nock from 'nock'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../app/config.js'
import { HitachiPayments } from '../../app/data-sources/hitachi/HitachiPayments.js'
import { MongoBusiness } from '../../app/data-sources/mongo/Business.js'
import { mockDefraIdJwks, signDefraIdToken } from './helpers.js'
import { makeTestQuery } from './makeTestQuery.js'

const paymentsQuery = `#graphql
  query BusinessPayments {
    business(sbi: "823456789") {
      sbi
      payments(userIP: "127.0.0.1") {
        onHold
        payments {
          reference
        }
      }
    }
  }
`

describe('Business.payments userType authorisation', () => {
  let getSupplierPayments

  beforeAll(() => {
    nock.disableNetConnect()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  beforeEach(() => {
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      path === 'auth.disabled' ? false : originalConfig.get(path)
    )

    // Avoid upstream lookups for the SBI -> orgId / FRN mappings
    vi.spyOn(MongoBusiness.prototype, 'getOrgIdBySbi').mockResolvedValue('organisationId')
    vi.spyOn(MongoBusiness.prototype, 'getFrnBySbi').mockResolvedValue('9034567890')
    getSupplierPayments = vi
      .spyOn(HitachiPayments.prototype, 'getSupplierPayments')
      .mockResolvedValue({ parmSupplierInfo: { parmHoldCodes: [] }, parmPayments: [] })
  })

  afterEach(() => {
    vi.restoreAllMocks()
    nock.cleanAll()
  })

  const consolidatedView = () => [config.get('auth.entities.CONSOLIDATED_VIEW.entityId')]

  test('allows an internal user to query payments', async () => {
    const result = await makeTestQuery(
      paymentsQuery,
      { email: 'test@defra.gov.uk' },
      false,
      {},
      consolidatedView()
    )

    expect(result.errors).toBeUndefined()
    expect(result.data.business).toEqual({
      sbi: '823456789',
      payments: { onHold: false, payments: [] }
    })
    expect(getSupplierPayments).toHaveBeenCalledTimes(1)
  })

  test.each(['external user', 'service account', 'no end-user context'])(
    'rejects a request with %s',
    async (userType) => {
      let headers = {}

      if (userType === 'external user') {
        mockDefraIdJwks()
        headers = {
          'x-forwarded-authorization': signDefraIdToken({
            contactId: '9234567890',
            relationships: ['organisationId:823456789']
          })
        }
      } else if (userType === 'service account') {
        headers = { 'service-account': 'robot-account.test@defra.gov.uk' }
      }

      const result = await makeTestQuery(paymentsQuery, headers, false, {}, consolidatedView())

      expect(result.data.business).toEqual({ sbi: '823456789', payments: null })
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0]).toMatchObject({
        message: 'Authorization failed, this field is not available to this user type',
        path: ['business', 'payments'],
        extensions: {
          code: 'UNAUTHORIZED',
          http: { status: 401 }
        }
      })
      expect(getSupplierPayments).not.toHaveBeenCalled()
    }
  )
})
