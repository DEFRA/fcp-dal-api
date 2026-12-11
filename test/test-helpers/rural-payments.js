import { endUserAuthContext } from '../../app/auth/end-user-auth-context.js'
import { upstreamAuth } from '../../app/auth/upstream-auth.js'

/**
 * Adds the `upstreamAuth` a Rural Payments datasource would be given for the request's end-user
 * headers, mirroring graphql/context.js. An `upstreamAuth` already in the options is kept.
 *
 * @param {{ request: { headers: Record<string, string> }, upstreamAuth?: object }} options
 *   datasource options
 */
export const withUpstreamAuth = (options) => ({
  upstreamAuth: upstreamAuth(endUserAuthContext(options.request)),
  ...options
})
