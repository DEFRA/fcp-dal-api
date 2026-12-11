import { config } from '../config.js'

/**
 * @typedef {object} UpstreamAuth
 * @property {'internal'|'external'} [gatewayRoute] the Rural Payments gateway to call; undefined
 *   when there is no end user to call it as
 * @property {string} authType how the upstream call is authenticated, one of 'internal',
 *   'dal-service-account', 'client-service-account', 'external' or 'no-auth' (logged as
 *   `gateway=rural-payments-<authType>`)
 * @property {string} [email] the `email` header to send upstream (internal gateway)
 * @property {string} [authorization] the Defra ID token to send upstream (external gateway)
 * @property {boolean} [healthcheck] send no credentials at all (see
 *   `externalHealthCheckUpstreamAuth`)
 */

/**
 * Works out the credentials the DAL uses to call Rural Payments.
 *
 * This is kept apart from the consumer's end-user auth context (see `end-user-auth-context.js`),
 * which is what authorisation checks run against: the DAL may call upstream with its own service
 * account rather than as the end user.
 *
 * @param {ReturnType<import('./end-user-auth-context.js').endUserAuthContext>} authContext the
 *   end-user auth context supplied by the consumer
 * @param {object} [options]
 * @param {boolean} [options.useDalServiceAccount=false] call upstream as the DAL service account,
 *   whoever the end user is
 * @returns {UpstreamAuth}
 */
export const upstreamAuth = (authContext, { useDalServiceAccount = false } = {}) => {
  if (useDalServiceAccount) {
    return {
      gatewayRoute: 'internal',
      authType: 'dal-service-account',
      email: config.get('kits.dalServiceAccountEmail')
    }
  }

  if (authContext.internalAuthHeader) {
    return { gatewayRoute: 'internal', authType: 'internal', email: authContext.internalAuthHeader }
  }

  if (authContext.serviceAccount) {
    return {
      gatewayRoute: 'internal',
      authType: 'client-service-account',
      email: authContext.serviceAccount
    }
  }

  if (authContext.externalAuthHeader) {
    return {
      gatewayRoute: 'external',
      authType: 'external',
      authorization: authContext.externalAuthHeader
    }
  }

  // No end user. Datasources are still constructed (e.g. for introspection queries, which make
  // no upstream calls); an actual upstream call is rejected when it is attempted.
  return { authType: 'no-auth' }
}

/**
 * Upstream auth for the external gateway health check. The DAL has no Defra ID token of its own,
 * so this routes to the external gateway but sends no credentials: a reachable upstream answers
 * with a 403, which the health check treats as success.
 *
 * @returns {UpstreamAuth}
 */
export const externalHealthCheckUpstreamAuth = () => ({
  gatewayRoute: 'external',
  authType: 'external',
  healthcheck: true
})
