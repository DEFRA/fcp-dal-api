import { MONGO_DB_ERROR_001 } from '../../../logger/codes.js'
import { maskAllButLastFour } from '../../../logger/utils.js'

export async function upsertPersonIdByCRN (crn, { mongoCustomer, ruralPaymentsCustomer }) {
  const personId = await ruralPaymentsCustomer.getPersonIdByCRN(crn)

  // NOTE: fire-and-forget insertion to avoid slowing down the request, must use .catch for errors
  mongoCustomer.upsertPersonIdByCRN(crn, personId).catch((err) => {
    ruralPaymentsCustomer.logger.warn(
      `#resolver - Customer - Error storing personId from MongoDB for CRN: ${maskAllButLastFour(crn)}`,
      {
        crn,
        code: MONGO_DB_ERROR_001,
        error: err,
        gatewayType: ruralPaymentsCustomer.gatewayType,
        request: ruralPaymentsCustomer.request
      }
    )
  })

  return personId
}

/**
 * Resolves a customer's Rural Payments personId from their CRN. Reads the Mongo cache first; on a
 * miss, asks Rural Payments and caches the answer without waiting for the write. If the cache read
 * fails, the error is logged and the personId is fetched from Rural Payments without caching it.
 *
 * A request with a Defra ID token (an external user) may only look up the token's own CRN. That
 * check runs before the cache is read, so a cache hit cannot return another customer's personId.
 *
 * @param {string} crn - Customer Reference Number (CRN) of the customer.
 * @param {object} dataSources - The request's data sources, from the GraphQL context.
 * @param {object} dataSources.mongoCustomer - MongoCustomer data source: the CRN to personId cache.
 * @param {object} dataSources.ruralPaymentsCustomer - RuralPaymentsCustomer data source; its
 * defraIdContext holds the external user's Defra ID token, if there is one.
 * @returns {Promise<string | number>} The customer's personId.
 * @throws {Forbidden} When the request has a Defra ID token for a different CRN.
 * @throws {HttpError} When the Rural Payments lookup fails. Only a failed cache read is caught.
 */
export const retrievePersonIdByCRN = async (crn, { mongoCustomer, ruralPaymentsCustomer }) => {
  // A request with a Defra ID token may only look up the token's own CRN. This must happen before
  // the Mongo cache is read: a cache hit never reaches the data source, so it would otherwise hand
  // back another customer's personId
  ruralPaymentsCustomer.defraIdContext?.assertCrnMatchesToken(crn)

  try {
    return (
      (await mongoCustomer.findPersonIdByCRN(crn)) ?? // check the mongo cache first
      upsertPersonIdByCRN(crn, { mongoCustomer, ruralPaymentsCustomer }) // fallback to API request
    )
  } catch (err) {
    ruralPaymentsCustomer.logger.warn(
      `#resolver - Customer - Error retrieving personId from MongoDB for CRN: ${maskAllButLastFour(crn)}`,
      {
        crn,
        code: MONGO_DB_ERROR_001,
        error: err,
        gatewayType: ruralPaymentsCustomer.gatewayType,
        request: ruralPaymentsCustomer.request
      }
    )

    return ruralPaymentsCustomer.getPersonIdByCRN(crn) // skip insertion attempt on DB error
  }
}
