import { upstreamAuth, externalHealthCheckUpstreamAuth } from '../../auth/upstream-auth.js'
import { HitachiPayments } from '../../data-sources/hitachi/HitachiPayments.js'
import { RuralPayments } from '../../data-sources/rural-payments/RuralPayments.js'
import { logger } from '../../logger/logger.js'

/** A deep health check probe failure, with a reason that is safe to return to the caller */
export class DeepHealthProbeError extends Error {
  /**
   * @param {'unexpected-status'|'body-mismatch'|'invalid-path'} reason
   * @param {object} [options]
   * @param {number} [options.httpStatus] the upstream's response status, if it responded
   * @param {string|null} [options.allow] the Allow header, for an OPTIONS probe
   */
  constructor (reason, { httpStatus, allow } = {}) {
    super(`Deep health check probe failed: ${reason}`)
    this.name = 'DeepHealthProbeError'
    this.reason = reason
    this.httpStatus = httpStatus
    this.allow = allow
  }
}

const HEALTHCHECK_AUDIT = {
  requestedSystem: 'dal-api-healthcheck',
  requesterId: 'dal-api-healthcheck',
  correlationId: 'healthcheck'
}

/**
 * Creates the data source for a probe's gateway, so the probe goes through the same mTLS, proxy
 * and upstream auth as real requests. Internal probes call as the DAL service account; external
 * probes send no credentials (the DAL has no Defra ID token), so expect a 403 when auth is on.
 */
const createDataSource = (gateway) => {
  if (gateway === 'hitachi') {
    return new HitachiPayments({ logger, audit: HEALTHCHECK_AUDIT })
  }

  return new RuralPayments(
    { logger },
    {
      request: { headers: {} },
      upstreamAuth:
        gateway === 'external'
          ? externalHealthCheckUpstreamAuth()
          : upstreamAuth({}, { useDalServiceAccount: true })
    }
  )
}

const bodyAsText = (body) => (typeof body === 'string' ? body : JSON.stringify(body ?? ''))

/**
 * Checks that a probe path only reaches its gateway. Config validation only checks the path is a
 * string, so this checks where it really resolves, after the URL parser has handled any `//`, `..`,
 * `%2e` or control characters. A relative path resolves against the base URL's directory
 * (everything up to its last `/`), so that is the prefix the request must stay under.
 *
 * @param {string} path the probe path
 * @param {string} baseURL the gateway's base URL
 * @throws {DeepHealthProbeError} if the path resolves to another host or outside the base path
 */
const assertPathStaysUnderBaseURL = (path, baseURL) => {
  const baseDirectory = new URL('.', baseURL)
  const target = new URL(path, baseURL)
  if (
    target.origin !== baseDirectory.origin ||
    !target.pathname.startsWith(baseDirectory.pathname)
  ) {
    throw new DeepHealthProbeError('invalid-path')
  }
}

/**
 * Calls the upstream and returns its response status, headers and body. The data source throws on a
 * non-2xx response, but for a probe an error response is still an answer, so it is returned like
 * any other. Only a failure with no response at all (e.g. a connection error or timeout) is thrown.
 *
 * @param {object} dataSource the gateway's data source
 * @param {object} request
 * @param {string} request.method the HTTP method
 * @param {string} request.path the path, relative to the gateway URL
 * @param {unknown} [request.body] the request body
 * @returns {Promise<{ httpStatus: number, headers?: Headers, responseBody: unknown }>}
 * @throws {Error} if the upstream did not respond
 */
const fetchUpstreamResponse = async (dataSource, { method, path, body }) => {
  try {
    const { response, parsedBody } = await dataSource.fetch(path, {
      method,
      ...(body !== undefined && { body })
    })
    return { httpStatus: response.status, headers: response.headers, responseBody: parsedBody }
  } catch (error) {
    const httpStatus = error?.extensions?.http?.status
    if (!httpStatus) {
      throw error
    }
    const { headers, body: responseBody } = error.extensions.response ?? {}
    return { httpStatus, headers, responseBody }
  }
}

/**
 * Runs a declarative probe (see `health.deep.probes` in config.js).
 *
 * The probe passes when the upstream responds with one of `acceptStatuses` and, if
 * `expectBodyContains` is set, the response body contains that text. A 4xx can be an expected
 * answer, e.g. a mutation sent an invalid payload: reaching the upstream's validation proves
 * routing, mTLS and auth work, and nothing is written.
 *
 * An OPTIONS probe also returns the Allow header (`null` if there isn't one), whether it passes or
 * fails, so the summary log can show which methods the upstream allows.
 *
 * @param {object} probe the validated probe config
 * @returns {Promise<{ httpStatus: number, allow?: string|null }>}
 * @throws {DeepHealthProbeError|Error} if the probe fails
 */
export const runDeclarativeProbe = async ({
  gateway,
  method,
  path,
  body,
  acceptStatuses,
  expectBodyContains
}) => {
  const dataSource = createDataSource(gateway)

  assertPathStaysUnderBaseURL(path, dataSource.baseURL)

  const { httpStatus, headers, responseBody } = await fetchUpstreamResponse(dataSource, {
    method,
    path,
    body
  })
  const outcome = {
    httpStatus,
    ...(method === 'OPTIONS' && { allow: headers?.get('allow') ?? null })
  }

  if (!acceptStatuses.includes(httpStatus)) {
    throw new DeepHealthProbeError('unexpected-status', outcome)
  }

  if (expectBodyContains && !bodyAsText(responseBody).includes(expectBodyContains)) {
    throw new DeepHealthProbeError('body-mismatch', outcome)
  }

  return outcome
}
