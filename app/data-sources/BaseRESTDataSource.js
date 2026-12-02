import { RESTDataSource } from '@apollo/datasource-rest'
import { Unit } from 'aws-embedded-metrics'
import StatusCodes from 'http-status-codes'
import { HttpError } from '../errors/graphql.js'
import { sendMetric } from '../logger/sendMetric.js'
import { getUpstreamJsonErrorDetails, recordUpstreamJsonError } from '../logger/utils.js'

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
      const upstreamJsonError = getUpstreamJsonErrorDetails(error)
      if (upstreamJsonError) {
        return upstreamJsonError
      }

      let { name, message, stack, cause } = error
      let latestCause = cause

      while (latestCause) {
        message += ` | Caused by ${latestCause.constructor.name}: ${latestCause.message}`
        latestCause = latestCause.cause
      }

      return {
        message,
        name,
        stack
      }
    } else {
      return { message: 'unknown/empty error while trying to fetch upstream data' }
    }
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
