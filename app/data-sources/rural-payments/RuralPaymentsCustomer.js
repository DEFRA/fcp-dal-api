import { StatusCodes } from 'http-status-codes'
import { CRN_MISMATCH_MESSAGE } from '../../auth/defra-id.js'
import { config } from '../../config.js'
import { Forbidden, NotFound } from '../../errors/graphql.js'
import { RURALPAYMENTS_API_NOT_FOUND_001 } from '../../logger/codes.js'
import { maskAllButLastFour } from '../../logger/utils.js'
import { postPutHeaders } from '../../utils/headers.js'
import { getSearchOffsetAndLimit } from '../../utils/pagination.js'
import { RuralPayments, SELF_SERVICE_PORTAL_MODULE } from './RuralPayments.js'
import { SENSITIVE_PATH_SEGMENTS } from '../BaseRESTDataSource.js'

const EMAIL_PATH_SEGMENT_INDEX = -2
const DIGITAL_CONTACT_PARTY_ID_PATH_SEGMENT_INDEX = -1

// Maps DAL customer search field types to the values KITS expects.
const KITS_CUSTOMER_SEARCH_FIELD = {
  CRN: 'CUSTOMER_REFERENCE'
}

export class RuralPaymentsCustomer extends RuralPayments {
  /**
   * Creates a new person. Rural payments allocates the person's ID and Customer Reference Number
   * (CRN), but only returns the CRN, so callers need getPersonIdByCRN to get the ID.
   *
   * @param {object} personDetails - The person's details in the rural payments format, as built by
   * transformCustomerUpdateInputToPersonUpdate. firstName and lastName are required.
   * @returns {Promise<string>} The CRN of the new person.
   * @throws {HttpError} When the upstream request fails, e.g. a 422 when required fields are
   * missing or invalid.
   */
  async createPerson (personDetails) {
    const response = await this.post('person/create', {
      body: personDetails,
      headers: postPutHeaders
    })
    return response._data
  }

  async validateEmail (email) {
    const response = await this.get(`person/${encodeURIComponent(email)}/validateEmail`, {
      [SENSITIVE_PATH_SEGMENTS]: [EMAIL_PATH_SEGMENT_INDEX]
    })
    return response._data
  }

  /**
   * Gets the party digital contact for an email address the person wants to verify, which is then
   * used to save the email validation and send the verification email. The email can be the
   * person's current email address or a new one that replaces it once validated.
   *
   * @param {string | number} personId - Rural payments ID of the person.
   * @param {string} email - The email address to confirm.
   * @returns {Promise<object>} The party digital contact for the email, including its `id`
   * (partyDigitalContactId), `digitalAddress` and `validated` status. Note that `validated` is
   * for the person's current email address, not the supplied email address.
   * @throws {HttpError} When the upstream request fails, e.g. a 409 when the email is already
   * verified (by this or another person), or a 404 when the person has no email address.
   */
  async confirmEmail (personId, email) {
    const response = await this.get(`person/${personId}/${encodeURIComponent(email)}/confirm`, {
      [SENSITIVE_PATH_SEGMENTS]: [EMAIL_PATH_SEGMENT_INDEX]
    })
    return response._data
  }

  /**
   * Saves or replaces the pending EMAIL_VALIDATION record that the verification link sent by
   * sendVerificationEmail is checked against when the customer follows it.
   *
   * @param {object} emailValidation - The email validation to save.
   * @param {string} emailValidation.customerReference - Customer Reference Number (CRN) of the
   * customer.
   * @param {string | number} emailValidation.partyDigitalContactId - ID of the party digital
   * contact returned by confirmEmail.
   * @param {string} emailValidation.email - The email address being verified.
   * @param {string} emailValidation.linkSentDate - ISO 8601 date the verification link was sent.
   * @returns {Promise<object>} The upstream response.
   * @throws {HttpError} When the upstream request fails.
   */
  saveEmailValidation ({ customerReference, partyDigitalContactId, email, linkSentDate }) {
    return this.post('external-auth/email-validation', {
      body: { customerReference, partyDigitalContactId, email, linkSentDate },
      headers: postPutHeaders
    })
  }

  /**
   * Sends the customer an email with a link to verify their email address, which is checked
   * against the EMAIL_VALIDATION record saved by saveEmailValidation when the customer follows it.
   *
   * @param {string | number} digitalContactPartyId - ID of the party digital contact returned by
   * confirmEmail.
   * @param {string} email - The email address to verify, sent as the plain text request body.
   * @returns {Promise<string>} The upstream response data, e.g. `Success`.
   * @throws {HttpError} When the upstream request fails, e.g. a 500 when the email is missing or
   * empty.
   */
  async sendVerificationEmail (digitalContactPartyId, email) {
    const response = await this.post(`verify-email/${digitalContactPartyId}`, {
      body: email,
      headers: { 'Content-Type': 'text/plain' },
      [SENSITIVE_PATH_SEGMENTS]: [DIGITAL_CONTACT_PARTY_ID_PATH_SEGMENT_INDEX]
    })

    return response._data
  }

  /**
   * Checks whether a person matching the supplied details already exists.
   *
   * @param {object} personDuplicateRequest - The details to match, as built by
   * transformCustomerDuplicateInputToPersonDuplicateRequest.
   * @returns {Promise<object | null>} The matching person (`id`, `customerReferenceNumber`,
   * `firstName`, `lastName`, `dateOfBirth`, `landline`, `mobile`), or null if there is no match.
   * @throws {HttpError} When the upstream request fails.
   */
  async checkPersonDuplicates (personDuplicateRequest) {
    const response = await this.post('person/check/duplicates', {
      body: personDuplicateRequest,
      headers: postPutHeaders
    })
    return response?._data ?? null
  }

  async getPersonIdByCRN (crn) {
    // An external user (one with a Defra ID token) may only look up their own CRN. Checked on
    // either gateway route: the DAL service account can take over routing for an external request
    // (sending it internally), but the end user is still external
    this.defraIdContext?.assertCrnMatchesToken(crn)
    if (this.isExternalRoute()) {
      // The external route implies a Defra ID token, so a missing context is never expected. Refuse
      // rather than skip the check above: the external gateway always returns the person behind the
      // Defra ID token, whatever crn is asked for
      if (!this.defraIdContext) {
        throw new Forbidden(CRN_MISMATCH_MESSAGE)
      }
      const response = await this.getExternalPerson()
      return response?.id
    }
    return (await this.personSearchByCRN(crn)).id
  }

  async personSearchByCRN (crn) {
    const body = JSON.stringify({
      searchFieldType: 'CUSTOMER_REFERENCE',
      primarySearchPhrase: crn,
      offset: 0,
      limit: 1
    })

    const customerResponse = await this.post('person/search', {
      body,
      headers: postPutHeaders
    })

    if (!customerResponse?._data?.length) {
      this.logger.warn(
        `#datasource - Rural payments - Customer not found for CRN: ${maskAllButLastFour(crn)}`,
        {
          crn,
          code: RURALPAYMENTS_API_NOT_FOUND_001,
          response: { body: customerResponse }
        }
      )
      throw new NotFound('Rural payments customer not found')
    }
    return customerResponse._data[0]
  }

  async personSearch (searchType, primarySearchPhrase, pagination) {
    const { offset, limit } = getSearchOffsetAndLimit(pagination)

    const body = JSON.stringify({
      searchFieldType: KITS_CUSTOMER_SEARCH_FIELD[searchType] ?? searchType,
      primarySearchPhrase,
      offset,
      limit
    })

    const response = await this.post('person/search', {
      body,
      headers: postPutHeaders
    })

    return {
      data: response?._data ?? [],
      page: response?._page
    }
  }

  async getCustomerByCRN (crn) {
    const personId = await this.getPersonIdByCRN(crn)
    return this.getPersonByPersonId(personId)
  }

  async getExternalPerson () {
    // This personId will return details for the CRN specified in external user's DEFRA ID token
    return this.getPersonByPersonId(config.get('kits.external.personIdOverride'))
  }

  async getPersonByPersonId (personId) {
    if (this.isExternalRoute()) {
      personId = config.get('kits.external.personIdOverride')
    }
    const response = await this.get(`person/${personId}/summary`)
    if (!response?._data?.id) {
      const { gatewayType, request } = this
      this.logger.warn(
        `#datasource - Rural payments - Customer not found for Person ID: ${personId}`,
        {
          personId,
          code: RURALPAYMENTS_API_NOT_FOUND_001,
          response: { body: response },
          gatewayType,
          request
        }
      )
      throw new NotFound('Rural payments customer not found')
    }

    return response._data
  }

  async getPersonBusinessesByPersonId (personId) {
    const personBusinessSummaries = await this.get(
      // Currently requires and empty search parameter or it returns 500 error
      // page-size param set to ensure all orgs are retrieved
      `organisation/person/${personId}/summary?search=&page-size=${config.get('kits.requestPageSize')}`
    )

    return personBusinessSummaries._data
  }

  async getNotificationsByOrganisationIdAndPersonId (organisationId, personId, dateFrom) {
    const makeRecursiveRequest = async (page = 1, accumulatedNotifications = []) => {
      // Fetch notifications for the given page
      const response = await this.get('notifications', {
        params: { personId, organisationId, page }
      })

      const currentPageNotifications = response?.notifications ?? []

      // If no notifications are returned, return accumulated notifications
      if (currentPageNotifications.length === 0) {
        return accumulatedNotifications
      }

      // Filter notifications based on creation date if dateFrom is provided
      const newNotifications = dateFrom
        ? currentPageNotifications.filter(
          (notification) => notification.createdAt > dateFrom.valueOf()
        )
        : currentPageNotifications

      // Combine new notifications with existing ones
      const allNotificationsSoFar = [...accumulatedNotifications, ...newNotifications]

      // If dateFrom is provided and not all notifications from this page are included, stop
      // recursion
      if (dateFrom && newNotifications.length < currentPageNotifications.length) {
        return allNotificationsSoFar
      }

      // Otherwise, continue to the next page
      return makeRecursiveRequest(page + 1, allNotificationsSoFar)
    }

    const notifications = await makeRecursiveRequest()

    return notifications
  }

  async getAuthenticateAnswersByCRN (crn) {
    this.defraIdContext?.assertCrnMatchesToken(crn) // external users may only access their own CRN
    const response = await this.get(`external-auth/security-answers/${crn}`)
    if (response.status === StatusCodes.NO_CONTENT) {
      return null
    }
    return response
  }

  /**
   * Saves the customer's authentication question answers (memorable words), replacing all existing
   * answers. A null or undefined answer is left out of the request, which upstream saves as null.
   *
   * @param {string} crn - Customer Reference Number (CRN) of the customer.
   * @param {object} answers - The authentication question answers to save.
   * @param {string | null} [answers.memorableDate] - Memorable date answer.
   * @param {string | null} [answers.memorableEvent] - Memorable event answer.
   * @param {string | null} [answers.memorableLocation] - Memorable location answer.
   * @returns {Promise<void>} Resolves once the answers are saved.
   * @throws {Forbidden} When the request has a Defra ID token for a different CRN.
   * @throws {HttpError} When the upstream request fails, e.g. a 404 when no customer exists for
   * the CRN.
   */
  async saveAuthenticateAnswersByCRN (crn, { memorableDate, memorableEvent, memorableLocation }) {
    this.defraIdContext?.assertCrnMatchesToken(crn) // external users may only access their own CRN
    await this.post(`external-auth/security-answers/${crn}`, {
      // upstream only accepts strings, so a cleared answer is omitted rather than sent as null
      body: JSON.stringify({
        date: memorableDate ?? undefined,
        event: memorableEvent ?? undefined,
        location: memorableLocation ?? undefined
      }),
      headers: postPutHeaders
    })
  }

  updatePersonDetails (personId, personDetails) {
    return this.put(`person/${personId}`, {
      body: personDetails,
      headers: postPutHeaders
    })
  }

  async getInternalUserAuthorisedFunctions (functions) {
    const query = new URLSearchParams({
      functions: functions.join('|'),
      module: SELF_SERVICE_PORTAL_MODULE,
      timestamp: Date.now()
    })
    const response = await this.get(`SitiAgriApi/authorisation/byFunction?${query}`)
    return response.data
  }

  async lockPerson (personId, reason, note) {
    const body = JSON.stringify({
      reason,
      note,
      partyNoteType: 'LockPerson'
    })
    const response = await this.post(`person/${personId}/lock`, {
      body,
      headers: postPutHeaders
    })
    return response._data
  }

  async unlockPerson (personId, reason, note) {
    const body = JSON.stringify({
      reason,
      note,
      partyNoteType: 'UnlockPerson'
    })
    const response = await this.post(`person/${personId}/unlock`, {
      body,
      headers: postPutHeaders
    })
    return response._data
  }

  async deactivatePerson (personId, reason, note) {
    const body = JSON.stringify({
      reason,
      note,
      partyNoteType: 'DeactivatePerson'
    })
    await this.post(`person/${personId}/deactivate`, {
      body,
      headers: postPutHeaders
    })
  }
}
