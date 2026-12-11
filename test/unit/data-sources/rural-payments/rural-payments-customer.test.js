import jwt from 'jsonwebtoken'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { CRN_MISMATCH_MESSAGE } from '../../../../app/auth/defra-id.js'
import { upstreamAuth } from '../../../../app/auth/upstream-auth.js'
import { RuralPaymentsCustomer } from '../../../../app/data-sources/rural-payments/RuralPaymentsCustomer.js'
import { BadRequest, Forbidden, HttpError, NotFound } from '../../../../app/errors/graphql.js'
import { SENSITIVE_PATH_SEGMENTS } from '../../../../app/data-sources/BaseRESTDataSource.js'
import { fakeDefraIdContext } from '../../../test-helpers/defra-id.js'
import { withUpstreamAuth } from '../../../test-helpers/rural-payments.js'

describe('Rural Payments Customer', () => {
  const logger = {
    error: vi.fn(),
    warn: vi.fn(),
    debug: vi.fn()
  }
  const datasourceOptions = [
    { logger },
    withUpstreamAuth({
      request: { headers: { email: 'test@test.test' } }
    })
  ]
  const ruralPaymentsCustomer = new RuralPaymentsCustomer(...datasourceOptions)
  const ruralPaymentsCustomerExt = new RuralPaymentsCustomer(
    { logger },
    withUpstreamAuth({
      request: {
        headers: {
          'x-forwarded-authorization': jwt.sign({ contactId: '11111111' }, 'secret', {
            expiresIn: '1h'
          })
        }
      },
      defraIdContext: fakeDefraIdContext('11111111')
    })
  )
  const httpGet = vi.spyOn(ruralPaymentsCustomer, 'get')
  const httpPost = vi.spyOn(ruralPaymentsCustomer, 'post')
  const httpGetExt = vi.spyOn(ruralPaymentsCustomerExt, 'get')

  beforeEach(() => {
    // mockReset vitest config already restores the real method before each test, so default to
    // rejecting to make a test that forgets to mock the HTTP call fail instead of hitting the
    // network
    for (const spy of [httpGet, httpPost, httpGetExt]) {
      spy.mockRejectedValue(new Error('unmocked HTTP call'))
    }
  })

  test('should create a person', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: 'personCrn' }))

    const result = await ruralPaymentsCustomer.createPerson({ email: 'test@test.test' })

    expect(result).toEqual('personCrn')
    expect(httpPost).toHaveBeenCalledWith('person/create', {
      body: { email: 'test@test.test' },
      headers: { 'Content-Type': 'application/json' }
    })
  })

  describe('checkPersonDuplicates', () => {
    const request = {
      id: null,
      firstName: 'Jon',
      lastName: 'Doe',
      dateOfBirth: 0,
      landline: null,
      mobile: '07123456789'
    }

    test('should post the request and return the matching person', async () => {
      const duplicate = { id: 123, customerReferenceNumber: '9123456789' }
      httpPost.mockImplementationOnce(async () => ({ _data: duplicate }))

      const result = await ruralPaymentsCustomer.checkPersonDuplicates(request)

      expect(result).toEqual(duplicate)
      expect(httpPost).toHaveBeenCalledWith('person/check/duplicates', {
        body: request,
        headers: { 'Content-Type': 'application/json' }
      })
    })

    test('should return null when upstream returns no data', async () => {
      httpPost.mockImplementationOnce(async () => ({ _data: null }))

      expect(await ruralPaymentsCustomer.checkPersonDuplicates(request)).toBeNull()
    })

    test('should rethrow an upstream error', async () => {
      const error = new HttpError(500)
      httpPost.mockRejectedValueOnce(error)

      await expect(ruralPaymentsCustomer.checkPersonDuplicates(request)).rejects.toBe(error)
    })
  })

  test('should return emailDuplicated from validateEmail', async () => {
    httpGet.mockImplementationOnce(async () => ({ _data: { emailDuplicated: true } }))

    const result = await ruralPaymentsCustomer.validateEmail('test@test.test')

    expect(result).toEqual({ emailDuplicated: true })
    expect(httpGet).toHaveBeenCalledWith('person/test%40test.test/validateEmail', {
      [SENSITIVE_PATH_SEGMENTS]: [-2]
    })
  })

  test('should return false when validateEmail response reports no duplicate', async () => {
    httpGet.mockImplementationOnce(async () => ({ _data: { emailDuplicated: false } }))

    const result = await ruralPaymentsCustomer.validateEmail('unique@test.test')

    expect(result).toEqual({ emailDuplicated: false })
  })

  test('should URL-encode special characters in the email passed to validateEmail', async () => {
    httpGet.mockImplementationOnce(async () => ({ _data: { emailDuplicated: false } }))

    await ruralPaymentsCustomer.validateEmail('foo/bar+baz@example.com')

    expect(httpGet).toHaveBeenCalledWith('person/foo%2Fbar%2Bbaz%40example.com/validateEmail', {
      [SENSITIVE_PATH_SEGMENTS]: [-2]
    })
  })

  test('should return the PartyDigitalContact from confirmEmail', async () => {
    const partyDigitalContact = { id: 'digitalContactPartyId', validated: true }
    httpGet.mockImplementationOnce(async () => ({ _data: partyDigitalContact }))

    const result = await ruralPaymentsCustomer.confirmEmail('personId', 'test@test.test')

    expect(result).toEqual(partyDigitalContact)
    expect(httpGet).toHaveBeenCalledWith('person/personId/test%40test.test/confirm', {
      [SENSITIVE_PATH_SEGMENTS]: [-2]
    })
  })

  test('should URL-encode special characters in the email passed to confirmEmail', async () => {
    httpGet.mockImplementationOnce(async () => ({ _data: {} }))

    await ruralPaymentsCustomer.confirmEmail('personId', 'foo/bar+baz@example.com')

    expect(httpGet).toHaveBeenCalledWith('person/personId/foo%2Fbar%2Bbaz%40example.com/confirm', {
      [SENSITIVE_PATH_SEGMENTS]: [-2]
    })
  })

  test('should post the validation record to external-auth/email-validation', async () => {
    httpPost.mockImplementationOnce(async () => ({}))

    await ruralPaymentsCustomer.saveEmailValidation({
      customerReference: '9234567890',
      partyDigitalContactId: 'digitalContactPartyId',
      email: 'test@test.test',
      linkSentDate: '2026-09-22T00:00:00.000Z'
    })

    expect(httpPost).toHaveBeenCalledWith('external-auth/email-validation', {
      body: {
        customerReference: '9234567890',
        partyDigitalContactId: 'digitalContactPartyId',
        email: 'test@test.test',
        linkSentDate: '2026-09-22T00:00:00.000Z'
      },
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should post to verify-email and return the response data from sendVerificationEmail', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: 'Success' }))

    const result = await ruralPaymentsCustomer.sendVerificationEmail(
      'digitalContactPartyId',
      'test@test.test'
    )

    expect(result).toEqual('Success')
    expect(httpPost).toHaveBeenCalledWith('verify-email/digitalContactPartyId', {
      body: 'test@test.test',
      headers: { 'Content-Type': 'text/plain' },
      [SENSITIVE_PATH_SEGMENTS]: [-1]
    })
  })

  test('should call getExternalPerson for external gateway', async () => {
    httpGetExt.mockImplementation(async () => ({ _data: { id: 123 } }))
    const response = await ruralPaymentsCustomerExt.getCustomerByCRN('11111111')

    expect(httpGetExt.mock.calls).toEqual([['person/3337243/summary'], ['person/3337243/summary']])
    expect(response).toEqual({ id: 123 })
  })

  test('should reject a CRN that does not match the Defra ID token on the external gateway', async () => {
    await expect(ruralPaymentsCustomerExt.getPersonIdByCRN('22222222')).rejects.toEqual(
      new Forbidden('Defra ID token is not valid for the provided CRN')
    )

    expect(httpGetExt).not.toHaveBeenCalled()
  })

  test('should reject any CRN on the external gateway when there is no Defra ID context', async () => {
    const withoutDefraIdContext = new RuralPaymentsCustomer(
      { logger },
      withUpstreamAuth({
        request: {
          headers: {
            'x-forwarded-authorization': jwt.sign({ contactId: '11111111' }, 'secret', {
              expiresIn: '1h'
            })
          }
        }
      })
    )
    const httpGetNoCtx = vi.spyOn(withoutDefraIdContext, 'get')

    expect(withoutDefraIdContext.isExternalRoute()).toBe(true)
    await expect(withoutDefraIdContext.getPersonIdByCRN('11111111')).rejects.toEqual(
      new Forbidden(CRN_MISMATCH_MESSAGE)
    )

    expect(httpGetNoCtx).not.toHaveBeenCalled()
  })

  describe('when the DAL service account takes over routing for an external request', () => {
    // Calling upstream as the DAL service account sends the request internally, but the end user
    // is still external, so they are still limited to their own CRN
    const takeover = new RuralPaymentsCustomer(
      { logger },
      {
        request: { headers: { 'x-forwarded-authorization': 'token' } },
        upstreamAuth: upstreamAuth({ externalAuthHeader: 'token' }, { useDalServiceAccount: true }),
        defraIdContext: fakeDefraIdContext('11111111')
      }
    )
    const takeoverGet = vi.spyOn(takeover, 'get')
    const takeoverPost = vi.spyOn(takeover, 'post')

    beforeEach(() => {
      takeoverGet.mockRejectedValue(new Error('unmocked HTTP call'))
      takeoverPost.mockRejectedValue(new Error('unmocked HTTP call'))
    })

    test('uses the internal gateway', () => {
      expect(takeover.isExternalRoute()).toBe(false)
    })

    test('rejects another CRN from getPersonIdByCRN', async () => {
      await expect(takeover.getPersonIdByCRN('22222222')).rejects.toEqual(
        new Forbidden('Defra ID token is not valid for the provided CRN')
      )
      expect(takeoverPost).not.toHaveBeenCalled()
    })

    test('searches for the token holder own CRN from getPersonIdByCRN', async () => {
      takeoverPost.mockResolvedValueOnce({ _data: [{ id: 123 }] })

      await expect(takeover.getPersonIdByCRN('11111111')).resolves.toBe(123)
    })

    test('rejects another CRN from getAuthenticateAnswersByCRN', async () => {
      await expect(takeover.getAuthenticateAnswersByCRN('22222222')).rejects.toEqual(
        new Forbidden('Defra ID token is not valid for the provided CRN')
      )
      expect(takeoverGet).not.toHaveBeenCalled()
    })

    test('rejects another CRN from saveAuthenticateAnswersByCRN', async () => {
      await expect(
        takeover.saveAuthenticateAnswersByCRN('22222222', { memorableDate: 'my date' })
      ).rejects.toEqual(new Forbidden('Defra ID token is not valid for the provided CRN'))
      expect(takeoverPost).not.toHaveBeenCalled()
    })
  })

  test('should reject another CRN from getAuthenticateAnswersByCRN on the external gateway', async () => {
    await expect(ruralPaymentsCustomerExt.getAuthenticateAnswersByCRN('22222222')).rejects.toEqual(
      new Forbidden('Defra ID token is not valid for the provided CRN')
    )
    expect(httpGetExt).not.toHaveBeenCalled()
  })

  test('should return security answers for the token holder own CRN on the external gateway', async () => {
    httpGetExt.mockResolvedValueOnce({ status: 200, date: 'my date' })

    await expect(ruralPaymentsCustomerExt.getAuthenticateAnswersByCRN('11111111')).resolves.toEqual(
      { status: 200, date: 'my date' }
    )
    expect(httpGetExt).toHaveBeenCalledWith('external-auth/security-answers/11111111')
  })

  test('should handle customer not found', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: [] }))

    await expect(ruralPaymentsCustomer.personSearchByCRN('11111111')).rejects.toEqual(
      new NotFound('Rural payments customer not found')
    )

    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_REFERENCE","primarySearchPhrase":"11111111","offset":0,"limit":1}',
      headers: { 'Content-Type': 'application/json' }
    })
    expect(logger.warn).toHaveBeenCalledWith(
      '#datasource - Rural payments - Customer not found for CRN: ****1111',
      {
        code: 'RURALPAYMENTS_API_NOT_FOUND_001',
        crn: '11111111',
        response: { body: { _data: [] } }
      }
    )
  })

  test('should post person search request with pagination and return data and page', async () => {
    const mockResponse = {
      _data: [{ id: 123, fullName: 'John Smith' }],
      _page: { number: 2, size: 20, totalPages: 3, numberOfElements: 1, totalElements: 41 }
    }
    httpPost.mockImplementationOnce(async () => mockResponse)

    const result = await ruralPaymentsCustomer.personSearch('CUSTOMER_NAME', 'Smith', {
      page: 2,
      perPage: 20
    })

    expect(result).toEqual({ data: mockResponse._data, page: mockResponse._page })
    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_NAME","primarySearchPhrase":"Smith","offset":20,"limit":20}',
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should default person search pagination and return empty data when no results', async () => {
    const mockResponse = {
      _data: [],
      _page: { number: 1, size: 100, totalPages: 0, numberOfElements: 0, totalElements: 0 }
    }
    httpPost.mockImplementationOnce(async () => mockResponse)

    const result = await ruralPaymentsCustomer.personSearch('CUSTOMER_POSTCODE', 'AB12 3CD')

    expect(result).toEqual({ data: [], page: mockResponse._page })
    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_POSTCODE","primarySearchPhrase":"AB12 3CD","offset":0,"limit":100}',
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should default person search page only when perPage provided without page', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: [], _page: undefined }))

    await ruralPaymentsCustomer.personSearch('CUSTOMER_NAME', 'Smith', { perPage: 25 })

    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_NAME","primarySearchPhrase":"Smith","offset":0,"limit":25}',
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should default person search perPage only when page provided without perPage', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: [], _page: undefined }))

    await ruralPaymentsCustomer.personSearch('CUSTOMER_NAME', 'Smith', { page: 3 })

    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_NAME","primarySearchPhrase":"Smith","offset":200,"limit":100}',
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should return empty data and undefined page when person search response is empty', async () => {
    httpPost.mockImplementationOnce(async () => undefined)

    const result = await ruralPaymentsCustomer.personSearch('CRN', '9234567890')

    expect(result).toEqual({ data: [], page: undefined })
  })

  test('should map CRN search type to the CUSTOMER_REFERENCE field expected by KITS', async () => {
    httpPost.mockImplementationOnce(async () => ({ _data: [], _page: undefined }))

    await ruralPaymentsCustomer.personSearch('CRN', '9234567890')

    expect(httpPost).toHaveBeenCalledWith('person/search', {
      body: '{"searchFieldType":"CUSTOMER_REFERENCE","primarySearchPhrase":"9234567890","offset":0,"limit":100}',
      headers: { 'Content-Type': 'application/json' }
    })
  })

  test('should throw BadRequest when person search page is less than 1', async () => {
    await expect(
      ruralPaymentsCustomer.personSearch('CUSTOMER_NAME', 'Smith', { page: 0, perPage: 20 })
    ).rejects.toEqual(new BadRequest('Pagination page must be 1 or greater'))

    expect(httpPost).not.toHaveBeenCalled()
  })

  test('should throw BadRequest when person search perPage is less than 1', async () => {
    await expect(
      ruralPaymentsCustomer.personSearch('CUSTOMER_NAME', 'Smith', { page: 1, perPage: 0 })
    ).rejects.toEqual(new BadRequest('Pagination perPage must be 1 or greater'))

    expect(httpPost).not.toHaveBeenCalled()
  })

  test('should throw an error from getPersonByPersonId when customer not found', async () => {
    httpGet.mockImplementationOnce(async () => ({}))

    await expect(ruralPaymentsCustomer.getPersonByPersonId('nonexistentId')).rejects.toEqual(
      new NotFound('Rural payments customer not found')
    )

    expect(httpGet).toHaveBeenCalledWith('person/nonexistentId/summary')
    expect(logger.warn).toHaveBeenCalledWith(
      '#datasource - Rural payments - Customer not found for Person ID: nonexistentId',
      {
        code: 'RURALPAYMENTS_API_NOT_FOUND_001',
        personId: 'nonexistentId',
        response: { body: {} },
        gatewayType: 'rural-payments-internal',
        request: { headers: { email: 'test@test.test' } }
      }
    )
  })

  test('should handle no notifications', async () => {
    httpGet.mockImplementationOnce(async () => ({ notifications: [] }))

    const notifications = await ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId(
      'mockOrganisationId',
      'mockPersonId',
      new Date(Date.parse('2023-09-30'))
    )

    expect(notifications).toEqual([])
    expect(httpGet).toHaveBeenCalledTimes(1)
  })

  test('should fetch notifications from single page', async () => {
    httpGet
      .mockImplementationOnce(async () => ({
        notifications: [
          {
            id: 2,
            createdAt: Date.parse('2023-11-01')
          },
          {
            id: 1,
            createdAt: Date.parse('2023-10-01')
          }
        ]
      }))
      .mockImplementationOnce(async () => ({ notifications: [] }))

    const notifications = await ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId(
      'mockOrganisationId',
      'mockPersonId',
      new Date(Date.parse('2023-09-30'))
    )

    expect(notifications).toEqual([
      { id: 2, createdAt: Date.parse('2023-11-01') },
      { id: 1, createdAt: Date.parse('2023-10-01') }
    ])
    expect(httpGet).toHaveBeenCalledTimes(2)
  })

  test('should fetch notifications across pages', async () => {
    httpGet
      .mockImplementationOnce(async () => ({
        notifications: [
          {
            id: 2,
            createdAt: Date.parse('2023-11-01')
          }
        ]
      }))
      .mockImplementationOnce(async () => ({
        notifications: [
          {
            id: 1,
            createdAt: Date.parse('2023-10-01')
          }
        ]
      }))
      .mockImplementationOnce(async () => ({ notifications: [] }))

    const notifications = await ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId(
      'mockOrganisationId',
      'mockPersonId',
      new Date(Date.parse('2023-09-30'))
    )

    expect(notifications).toEqual([
      { id: 2, createdAt: Date.parse('2023-11-01') },
      { id: 1, createdAt: Date.parse('2023-10-01') }
    ])
    expect(httpGet).toHaveBeenCalledTimes(3)
  })

  test('should stop fetching once last message found', async () => {
    httpGet.mockImplementationOnce(async () => ({
      notifications: [
        {
          id: 2,
          createdAt: Date.parse('2023-11-01')
        },
        {
          id: 1,
          createdAt: Date.parse('2023-10-01')
        }
      ]
    }))

    const notifications = await ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId(
      'mockOrganisationId',
      'mockPersonId',
      new Date(Date.parse('2023-10-02'))
    )

    expect(notifications).toEqual([{ id: 2, createdAt: 1698796800000 }])
    expect(httpGet).toHaveBeenCalledTimes(1)
  })

  test('should filter notifications using dateFrom argument', async () => {
    httpGet.mockImplementationOnce(async () => ({
      notifications: [
        { id: 3, createdAt: Date.parse('2023-12-01') },
        { id: 2, createdAt: Date.parse('2023-11-01') },
        { id: 1, createdAt: Date.parse('2023-10-01') }
      ]
    }))

    const notifications = await ruralPaymentsCustomer.getNotificationsByOrganisationIdAndPersonId(
      'mockOrganisationId',
      'mockPersonId',
      new Date(Date.parse('2023-11-01'))
    )

    expect(notifications).toEqual([{ id: 3, createdAt: Date.parse('2023-12-01') }])
  })

  test('should return security answers via getAuthenticateAnswersByCRN', async () => {
    const results = {
      memorableDate: '11/11/2000',
      memorableEvent: 'Birthday',
      memorableLocation: 'location',
      lastUpdatedOn: '2025-02-10T09:21:24.285'
    }
    httpGet.mockImplementationOnce(async () => results)

    const getAuthenticate = await ruralPaymentsCustomer.getAuthenticateAnswersByCRN(9123123123)

    expect(getAuthenticate).toEqual(results)
    expect(httpGet).toHaveBeenCalledTimes(1)
  })

  test('should handle 204 reponse and return null via getAuthenticateAnswersByCRN', async () => {
    httpGet.mockImplementationOnce(async () => ({ status: 204, body: '' }))

    const authenticateAnswers = await ruralPaymentsCustomer.getAuthenticateAnswersByCRN(9123123123)

    expect(authenticateAnswers).toEqual(null)
    expect(httpGet).toHaveBeenCalledTimes(1)
  })

  test('should throw error via getAuthenticateAnswersByCRN', async () => {
    httpGet.mockRejectedValue({
      extensions: { response: { status: 404 } }
    })
    await expect(ruralPaymentsCustomer.getAuthenticateAnswersByCRN(9123123123)).rejects.toEqual({
      extensions: { response: { status: 404 } }
    })
    expect(httpGet).toHaveBeenCalledTimes(1)
  })

  describe('getInternalUserAuthorisedFunctions', () => {
    test('requests the pipe-separated functions and returns the authorisation data', async () => {
      const data = { viewLand: true, amendBusinessDetails: false }
      httpGet.mockResolvedValueOnce({ data, success: true, errorString: null })

      const result = await ruralPaymentsCustomer.getInternalUserAuthorisedFunctions([
        'viewLand',
        'amendBusinessDetails'
      ])

      expect(httpGet).toHaveBeenCalledWith(
        expect.stringMatching(
          /^SitiAgriApi\/authorisation\/byFunction\?functions=viewLand%7CamendBusinessDetails&module=CUST_SS_PORTAL&timestamp=\d+$/
        )
      )
      expect(result).toEqual(data)
    })

    test('URL-encodes function names containing reserved characters', async () => {
      httpGet.mockResolvedValueOnce({ data: {}, success: true, errorString: null })

      await ruralPaymentsCustomer.getInternalUserAuthorisedFunctions(['viewLand', 'does#Not&Exist'])

      expect(httpGet).toHaveBeenCalledWith(
        expect.stringMatching(
          /^SitiAgriApi\/authorisation\/byFunction\?functions=viewLand%7Cdoes%23Not%26Exist&module=CUST_SS_PORTAL&timestamp=\d+$/
        )
      )
    })
  })

  describe('lockPerson', () => {
    test('should send a POST request to lock the person and return the response data', async () => {
      const mockResponse = { success: true, message: 'Person locked successfully' }
      httpPost.mockResolvedValueOnce({ _data: mockResponse })

      const personId = '12345'
      const result = await ruralPaymentsCustomer.lockPerson(personId, 'my-reason', 'my-note')

      expect(httpPost).toHaveBeenCalledWith(`person/${personId}/lock`, {
        body: JSON.stringify({
          reason: 'my-reason',
          note: 'my-note',
          partyNoteType: 'LockPerson'
        }),
        headers: { 'Content-Type': 'application/json' }
      })
      expect(result).toEqual(mockResponse)
    })

    test('should throw an error if the POST request fails', async () => {
      const mockError = new Error('Network error')
      httpPost.mockRejectedValueOnce(mockError)

      const personId = '12345'
      await expect(
        ruralPaymentsCustomer.lockPerson(personId, 'my-reason', 'my-note')
      ).rejects.toThrow('Network error')

      expect(httpPost).toHaveBeenCalledWith(`person/${personId}/lock`, {
        body: JSON.stringify({
          reason: 'my-reason',
          note: 'my-note',
          partyNoteType: 'LockPerson'
        }),
        headers: { 'Content-Type': 'application/json' }
      })
    })
  })

  describe('deactivatePerson', () => {
    test('sends the reason and note to the deactivate endpoint for the person', async () => {
      // arrange
      httpPost.mockResolvedValueOnce({ status: 204 })

      // act
      await ruralPaymentsCustomer.deactivatePerson('12345', 'my-reason', 'my-note')

      // assert
      expect(httpPost).toHaveBeenCalledWith('person/12345/deactivate', {
        body: JSON.stringify({
          reason: 'my-reason',
          note: 'my-note',
          partyNoteType: 'DeactivatePerson'
        }),
        headers: { 'Content-Type': 'application/json' }
      })
    })

    test('passes on an error from the upstream', async () => {
      // arrange
      httpPost.mockRejectedValueOnce(new Error('Network error'))

      // act / assert
      await expect(
        ruralPaymentsCustomer.deactivatePerson('12345', 'my-reason', 'my-note')
      ).rejects.toThrow('Network error')
    })
  })

  describe('saveAuthenticateAnswersByCRN', () => {
    test('sends the answers to the security answers endpoint for the crn', async () => {
      // arrange
      httpPost.mockResolvedValueOnce({ status: 200 })

      // act
      await ruralPaymentsCustomer.saveAuthenticateAnswersByCRN('9234567890', {
        memorableDate: 'my date',
        memorableEvent: 'my event',
        memorableLocation: 'my location'
      })

      // assert
      expect(httpPost).toHaveBeenCalledWith('external-auth/security-answers/9234567890', {
        body: JSON.stringify({ date: 'my date', event: 'my event', location: 'my location' }),
        headers: { 'Content-Type': 'application/json' }
      })
    })

    test('leaves null and missing answers out of the request', async () => {
      // arrange
      httpPost.mockResolvedValueOnce({ status: 200 })

      // act
      await ruralPaymentsCustomer.saveAuthenticateAnswersByCRN('9234567890', {
        memorableDate: null,
        memorableEvent: 'my event'
      })

      // assert
      expect(httpPost).toHaveBeenCalledWith('external-auth/security-answers/9234567890', {
        body: JSON.stringify({ event: 'my event' }),
        headers: { 'Content-Type': 'application/json' }
      })
    })

    test('passes on an error from the upstream', async () => {
      // arrange
      httpPost.mockRejectedValueOnce(new Error('Network error'))

      // act / assert
      await expect(
        ruralPaymentsCustomer.saveAuthenticateAnswersByCRN('9234567890', {
          memorableDate: 'my date',
          memorableEvent: 'my event',
          memorableLocation: 'my location'
        })
      ).rejects.toThrow('Network error')
    })
  })

  describe('unlockPerson', () => {
    test('should send a POST request to unlock the person and return the response data', async () => {
      const mockResponse = { success: true, message: 'Person unlocked successfully' }
      httpPost.mockResolvedValueOnce({ _data: mockResponse })

      const personId = '12345'
      const result = await ruralPaymentsCustomer.unlockPerson(personId, 'my-reason', 'my-note')

      expect(httpPost).toHaveBeenCalledWith(`person/${personId}/unlock`, {
        body: JSON.stringify({
          reason: 'my-reason',
          note: 'my-note',
          partyNoteType: 'UnlockPerson'
        }),
        headers: { 'Content-Type': 'application/json' }
      })
      expect(result).toEqual(mockResponse)
    })

    test('should throw an error if the POST request fails', async () => {
      const mockError = new Error('Network error')
      httpPost.mockRejectedValueOnce(mockError)

      const personId = '12345'
      await expect(
        ruralPaymentsCustomer.unlockPerson(personId, 'my-reason', 'my-note')
      ).rejects.toThrow('Network error')

      expect(httpPost).toHaveBeenCalledWith(`person/${personId}/unlock`, {
        body: JSON.stringify({
          reason: 'my-reason',
          note: 'my-note',
          partyNoteType: 'UnlockPerson'
        }),
        headers: { 'Content-Type': 'application/json' }
      })
    })
  })
})
