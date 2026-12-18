import { StatusCodes } from 'http-status-codes'
import { fetch as fetch11 } from 'undici'
import { config as appConfig } from '../../config.js'
import { HttpError } from '../../errors/graphql.js'
import { RURALPAYMENTS_API_REQUEST_001 } from '../../logger/codes.js'
import { BaseRESTDataSource } from '../BaseRESTDataSource.js'
import { getGatewayDispatcher } from './gateway-dispatcher.js'

const internalGatewayUrl = appConfig.get('kits.internal.gatewayUrl')
const externalGatewayUrl = appConfig.get('kits.external.gatewayUrl')

// The SitiAgri byFunction endpoints scope function-level authorisation to a consuming module.
// CUST_SS_PORTAL is the customer self-service portal (the external Rural Payments service) - the
// module users act through, and therefore the permission set permittedFunctions reports on.
// Note the upstream does not validate the value; an unrecognised module just returns false for
// every requested function.
export const SELF_SERVICE_PORTAL_MODULE = 'CUST_SS_PORTAL'

export class RuralPayments extends BaseRESTDataSource {
  // Note this gets overridden by the customFetch
  request = null
  /**
   * @param {object} config datasource config (`{ logger }`)
   * @param {object} options
   * @param {object} options.request the incoming request
   * @param {object} [options.defraIdContext] the Defra ID context, for external upstream calls
   * @param {import('../../auth/upstream-auth.js').UpstreamAuth} options.upstreamAuth the
   *   credentials to call upstream with (see auth/upstream-auth.js). Never derived from the
   *   request headers here, so authorisation and upstream calls can't use different identities
   */
  constructor (config, { request, defraIdContext, upstreamAuth }) {
    super(config, {
      name: 'Rural payments',
      code: RURALPAYMENTS_API_REQUEST_001
    })

    this.upstreamAuth = upstreamAuth
    this.initialiseRequest(request)
    this.defraIdContext = defraIdContext

    if (appConfig.get('kits.disableMTLS')) {
      this.httpCache.httpFetch = (url, options = {}) =>
        // no mTLS: use normal fetch with auto-proxy support
        fetch(url, {
          ...options,
          signal: AbortSignal.timeout(appConfig.get('kits.gatewayTimeoutMs'))
        })
    } else {
      const dispatcher = getGatewayDispatcher(this.isExternalRoute() ? 'external' : 'internal')

      this.httpCache.httpFetch = (url, options = {}) =>
        // use undici fetch which supports mTLS & env proxy via agent
        fetch11(url, {
          ...options,
          dispatcher,
          signal: AbortSignal.timeout(appConfig.get('kits.gatewayTimeoutMs'))
        })
    }
  }

  async addAuthentication (request) {
    if (this.upstreamAuth.healthcheck) {
      // Health check calls intentionally carry no user credentials. Sending the request
      // unauthenticated still proves the upstream is reachable, typically via a 403 response.
      return
    }

    if (!this.gatewayRoute) {
      // There is no end user to call upstream as (see upstreamAuth's 'no-auth'), so an upstream
      // call is not possible
      throw new HttpError(StatusCodes.UNPROCESSABLE_ENTITY, {
        extensions: {
          message:
            'Invalid request headers, must be either "email: {valid user email}", "service-account: {valid service account email}" or "X-Forwarded-Authorization: {defra-id token}" headers'
        }
      })
    }

    const additionalHeaders = {}

    // Note: these headers won't be logged. See https://portal.cdp-int.defra.cloud/documentation/how-to/logging.md
    if (this.upstreamAuth.email) {
      additionalHeaders.email = this.upstreamAuth.email
    } else {
      additionalHeaders.Authorization = this.upstreamAuth.authorization
      additionalHeaders.crn = this.defraIdContext.crn()
    }

    request.headers = {
      ...request.headers,
      ...additionalHeaders
    }
  }

  isExternalRoute () {
    return this.gatewayRoute === 'external'
  }

  getBaseURL () {
    return this.isExternalRoute() ? externalGatewayUrl : internalGatewayUrl
  }

  initialiseRequest (request) {
    this.request = request

    // No gatewayRoute means there is no end user. Upstream calls will not be possible, but this
    // data source is constructed even for introspection queries - these do not require upstream
    // calls. Deferring any failures until auth is actually needed (see addAuthentication)
    this.gatewayRoute = this.upstreamAuth.gatewayRoute
    this.gatewayType = `rural-payments-${this.upstreamAuth.authType}`
    this.baseURL = this.getBaseURL()
  }
}
