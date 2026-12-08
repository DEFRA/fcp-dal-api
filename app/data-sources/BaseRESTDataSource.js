import { RESTDataSource } from '@apollo/datasource-rest'
import { Unit } from 'aws-embedded-metrics'
import StatusCodes from 'http-status-codes'
import { HttpError } from '../errors/graphql.js'
import { sendMetric } from '../logger/sendMetric.js'
import {
  getErrorDetails,
  getUpstreamJsonErrorDetails,
  recordUpstreamJsonError
} from '../logger/utils.js'

// Identifies URL path segments that must be masked when logging a request.
export const SENSITIVE_PATH_SEGMENTS = Symbol('sensitivePathSegments')

export class BaseRESTDataSource extends RESTDataSource {
  constructor(config, { name, code, gatewayType }) {
    super(config)
    this.name = name
    this.code = code
    this.gatewayType = gatewayType
  }

  /**
   * Converts an error into a plain object safe for logging.
   *
   * Reads `message`, `name`, and `stack` by value rather than assigning to them,
   * so errors with getter-only `message` properties (e.g. `DOMException` thrown by
   * `AbortSignal.timeout`) do not cause a `TypeError` in strict mode.
   *
   * The full cause chain is appended to `message` in the form:
   * `"<message> | Caused by <ConstructorName>: <cause.message> | ..."`.
   *
   * @param {Error|null} error
   * @returns {{ message: string, name?: string, stack?: string }}
   */
  prepareErrorForLogging(error) {
    if (error) {
      return getUpstreamJsonErrorDetails(error) ?? getErrorDetails(error)
    }

    return { message: 'unknown/empty error while trying to fetch upstream data' }
  }

  async throwIfResponseIsError(options) {
    if (options.response?.ok) {
      return
    }

    const extensions = {
      ...options,
      response: {
        status: options.response?.status,
        headers: options.response?.headers,
        body: options.parsedBody
      }
    }

    throw new HttpError(options.response?.status, {
      extensions
    })
  }

  async willSendRequest(path, request) {
    await this.addAuthentication(request)

    this.logger.debug(`#datasource - ${this.name} - request`, {
      request: {
        ...request,
        url: `${this.baseURL}${path}`,
        sensitivePathSegments: request[SENSITIVE_PATH_SEGMENTS]
      },
      code: this.code
    })
  }

  /**
   * Sends a GET request like `this.get`, with the same authentication, logging and metrics, but
   * returns the upstream response with its body unread, so it can be streamed on without being
   * parsed. Unlike `this.get`, the response is never cached, deduplicated or (deep) cloned.
   *
   * The body of an error response is still read, so `throwIfResponseIsError` can report it.
   * Note the request's timeout (see RuralPayments' httpFetch) also covers reading the body.
   *
   * @param {string} path
   * @param {{ params?: Record<string, string> }} [request]
   * @returns {Promise<{ response: Response }>} the response, whose body has not been read
   */
  async fetchUnparsed(path, { params = {} } = {}) {
    const request = { method: 'GET', headers: {}, params: new URLSearchParams(params) }
    await this.willSendRequest(path, request)

    const url = await this.resolveURL(path, request)
    for (const [name, value] of request.params) {
      url.searchParams.append(name, value)
    }

    return this.trace(url, request, async () => {
      const response = await this.httpCache.httpFetch(url.toString(), request)
      if (!response.ok) {
        const parsedBody = await this.parseBody(response)
        await this.throwIfResponseIsError({ url, request, response, parsedBody })
      }
      return { response }
    })
  }

  // Subclasses should override this to add their specific authentication
  async addAuthentication(_request) {
    // Default: no authentication
    return
  }

  // override trace function to avoid unnecessary logging
  // Note: request errors are logged here rather than in `didEncounterError`, as that hook is
  // invoked from within `fn` and so has no access to the request timing.  Failures (including
  // timeouts) must be included in the request time metric, otherwise averages are skewed.
  async trace(url, request, fn) {
    const requestStart = Date.now()
    let result
    let requestTimeMs
    try {
      result = await fn()
    } catch (error) {
      requestTimeMs = Date.now() - requestStart

      void sendMetric('RequestTime', requestTimeMs, Unit.Milliseconds, {
        code: this.code
      })

      this.logger.error(`#datasource - ${this.name} - request error`, {
        error: this.prepareErrorForLogging(error),
        gatewayType: this.gatewayType,
        requestTimeMs,
        request: {
          ...request,
          url: url.toString(),
          sensitivePathSegments: request[SENSITIVE_PATH_SEGMENTS]
        },
        response: { ...error?.extensions?.response },
        code: this.code
      })

      throw error
    }
    requestTimeMs = Date.now() - requestStart

    const response = {
      status: result.response?.status,
      headers: result.response?.headers,
      body: result.response?.body
    }

    void sendMetric('RequestTime', requestTimeMs, Unit.Milliseconds, {
      code: this.code
    })

    this.logger.info(`#datasource - ${this.name} - response`, {
      type: 'http',
      code: this.code,
      gatewayType: this.gatewayType,
      requestTimeMs,
      request: {
        id: request.id,
        method: request.method.toUpperCase(),
        headers: request.headers,
        url: url.toString(),
        sensitivePathSegments: request[SENSITIVE_PATH_SEGMENTS]
      },
      response
    })

    this.logger.debug(`#datasource - ${this.name} - response detail`, {
      request: {
        ...request,
        url: url.toString(),
        sensitivePathSegments: request[SENSITIVE_PATH_SEGMENTS]
      },
      response: {
        ...response,
        body: result.parsedBody
      },
      code: this.code,
      requestTimeMs
    })

    return result
  }

  // ensure that the same request is not sent twice
  requestDeduplicationPolicyFor(url, request) {
    const method = request.method ?? 'GET'
    const cacheKey = this.cacheKeyFor(url, request)
    const requestId = request.id
    return {
      policy: 'deduplicate-during-request-lifetime',
      deduplicationKey: `${requestId} ${method} ${cacheKey}`
    }
  }

  parseBody(response) {
    const contentType = response.headers.get('Content-Type')
    const contentLength = response.headers.get('Content-Length')
    if (response.status === StatusCodes.NO_CONTENT) {
      return { status: StatusCodes.NO_CONTENT }
    } else if (
      contentLength !== '0' &&
      contentType &&
      (contentType.startsWith('application/json') || contentType.endsWith('+json'))
    ) {
      return response.json().catch((error) => {
        if (error instanceof SyntaxError) {
          recordUpstreamJsonError(error)
        }

        throw error
      })
    } else {
      return response.text()
    }
  }
}
