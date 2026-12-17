import { config } from '../config.js'
import { Unauthorized } from '../errors/graphql.js'

const END_USER_AUTH_HEADERS = ['email', 'service-account', 'x-forwarded-authorization']

/**
 * Determines whether an email address belongs to a service account based on the naming convention
 * or explicitly configured service account addresses.
 *
 * @param {string|undefined} email the supplied email address
 * @returns {boolean} whether the email address identifies a service account
 */
function isServiceAccountEmail (email) {
  if (!email) {
    return false
  }

  const normalisedEmail = email.trim().toLowerCase()

  return (
    normalisedEmail.includes('robot-account.') ||
    normalisedEmail === config.get('kits.dalServiceAccountEmail')?.trim().toLowerCase() ||
    Object.values(config.get('auth.entities')).some(
      ({ serviceAccountEmail }) => serviceAccountEmail?.trim().toLowerCase() === normalisedEmail
    )
  )
}

/**
 * Establishes the end-user authentication context supplied by the consumer.
 *
 * A consumer identifies the end user with exactly one of:
 * - `email` - an internal (Rural Payments portal) user
 * - `service-account` - a consumer service account
 * - `x-forwarded-authorization` - an external (Defra ID) user
 *
 * Supplying more than one is rejected, so that authorisation checks and upstream calls can never
 * be made against different identities. Any credentials the DAL itself uses to call upstream
 * services (e.g. the DAL service account) are not part of this context.
 *
 * @param {{ headers: Record<string, string> }} request
 * @returns {{ internalAuthHeader?: string, externalAuthHeader?: string, serviceAccount?: string }}
 *   at most one property is set
 * @throws {Unauthorized} if the headers do not identify a single end user
 */
export const endUserAuthContext = ({ headers }) => {
  if (END_USER_AUTH_HEADERS.filter((name) => headers[name]).length > 1) {
    throw new Unauthorized(
      `Only one of ${END_USER_AUTH_HEADERS.join(', ')} headers may be supplied`
    )
  }

  if (isServiceAccountEmail(headers.email)) {
    throw new Unauthorized('Service accounts must not use email header')
  }

  return {
    internalAuthHeader: headers.email,
    externalAuthHeader: headers['x-forwarded-authorization'],
    serviceAccount: headers['service-account']
  }
}
