import { MONGO_DB_ERROR_001 } from '../logger/codes.js'
import { maskAllButLastFour } from '../logger/utils.js'

/**
 * Customer lookups that combine the Mongo cache with Rural Payments. One instance is built per
 * request (see createServices), bound to that request's data sources and Defra ID context.
 */
export class CustomerService {
  #dataSources
  #defraIdContext

  /**
   * @param {object} options
   * @param {object} options.dataSources the request's data sources (`mongoCustomer` and
   *  `ruralPaymentsCustomer` are used). Read on each call, not at construction
   * @param {object} [options.defraIdContext] the Defra ID context, only present for externally
   *  authenticated requests
   */
  constructor ({ dataSources, defraIdContext }) {
    this.#dataSources = dataSources
    this.#defraIdContext = defraIdContext
  }

  #logMongoError (message, crn, error) {
    const { ruralPaymentsCustomer } = this.#dataSources
    ruralPaymentsCustomer.logger.warn(`${message}: ${maskAllButLastFour(crn)}`, {
      crn,
      code: MONGO_DB_ERROR_001,
      error,
      gatewayType: ruralPaymentsCustomer.gatewayType,
      request: ruralPaymentsCustomer.request
    })
  }

  /**
   * Fetches a customer's personId from Rural Payments and caches it in Mongo without waiting for
   * the write. A failed write is logged and does not fail the lookup.
   *
   * @param {string} crn Customer Reference Number (CRN) of the customer.
   * @returns {Promise<string | number>} The customer's personId.
   * @throws {HttpError} When the Rural Payments lookup fails.
   */
  async upsertPersonIdByCRN (crn) {
    const { mongoCustomer, ruralPaymentsCustomer } = this.#dataSources
    const personId = await ruralPaymentsCustomer.getPersonIdByCRN(crn)

    // NOTE: fire-and-forget insertion to avoid slowing down the request, must use .catch for errors
    mongoCustomer.upsertPersonIdByCRN(crn, personId).catch((err) => {
      this.#logMongoError(
        '#resolver - Customer - Error storing personId from MongoDB for CRN',
        crn,
        err
      )
    })

    return personId
  }

  /**
   * Resolves a customer's Rural Payments personId from their CRN. Reads the Mongo cache first; on
   * a miss, asks Rural Payments and caches the answer without waiting for the write. If the cache
   * read fails, the error is logged and the personId is fetched from Rural Payments without
   * caching it.
   *
   * A request with a Defra ID token (an external user) may only look up the token's own CRN. That
   * check runs before the cache is read, so a cache hit cannot return another customer's personId.
   *
   * @param {string} crn Customer Reference Number (CRN) of the customer.
   * @returns {Promise<string | number>} The customer's personId.
   * @throws {Forbidden} When the request has a Defra ID token for a different CRN.
   * @throws {HttpError} When the Rural Payments lookup fails. Only a failed cache read is caught.
   */
  async retrievePersonIdByCRN (crn) {
    // A request with a Defra ID token may only look up the token's own CRN. This must happen
    // before the Mongo cache is read: a cache hit never reaches the data source, so it would
    // otherwise hand back another customer's personId
    this.#defraIdContext?.assertCrnMatchesToken(crn)

    const { mongoCustomer, ruralPaymentsCustomer } = this.#dataSources
    try {
      return (
        (await mongoCustomer.findPersonIdByCRN(crn)) ?? // check the mongo cache first
        this.upsertPersonIdByCRN(crn) // fallback to API request
      )
    } catch (err) {
      this.#logMongoError(
        '#resolver - Customer - Error retrieving personId from MongoDB for CRN',
        crn,
        err
      )

      return ruralPaymentsCustomer.getPersonIdByCRN(crn) // skip insertion attempt on DB error
    }
  }
}
