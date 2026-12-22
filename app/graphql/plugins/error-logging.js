import { StatusCodes } from 'http-status-codes'
import { DAL_GRAPHQL_ERROR_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'
import { getUpstreamJsonErrorDetails } from '../../logger/utils.js'

// Apollo error codes that are the client's fault even though they don't carry an explicit http
// status
const CLIENT_ERROR_CODES = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'BAD_USER_INPUT',
  'OPERATION_RESOLUTION_FAILURE',
  'PERSISTED_QUERY_NOT_FOUND',
  'PERSISTED_QUERY_NOT_SUPPORTED'
])

function isClientError (status, code) {
  if (status) {
    return status < StatusCodes.INTERNAL_SERVER_ERROR
  }
  return CLIENT_ERROR_CODES.has(code)
}

// Errors raised by graphql-js/Apollo while parsing, validating or coercing the request, before any
// resolver runs. Their messages echo whatever the client sent (e.g. 'Syntax Error: Expected Name,
// found String "<sbi>".' or 'Variable "$input" got invalid value { email: "..." }'), which can
// be PII, so only the code is logged for them
const REQUEST_ERROR_CODES = new Set([
  'GRAPHQL_PARSE_FAILED',
  'GRAPHQL_VALIDATION_FAILED',
  'OPERATION_RESOLUTION_FAILURE'
])

function isRequestError (code, path) {
  // BAD_USER_INPUT is also thrown by our own resolvers with safe messages; those have a path,
  // whereas graphql-js variable coercion errors are raised before execution and do not
  return REQUEST_ERROR_CODES.has(code) || (code === 'BAD_USER_INPUT' && !path)
}

const REDACTED = '[REDACTED]'

// When a resolver returns a value a leaf type cannot serialize, graphql-js echoes it into the
// message, e.g. 'Int cannot represent non-integer value: "abc"' or 'Enum "Status" cannot represent
// value: "FOO"'. The value comes from the upstream response so could be PII; strip it but keep the
// reason.
// The pattern is anchored to the start of the message, where graphql-js always puts the type
// name, so the engine makes a single linear attempt. Unanchored, it retried from every
// 'cannot represent ' in the message, which is quadratic when a client puts that text into a
// message that echoes their input (e.g. validateDateInput's).
const SERIALIZE_ERROR = /^((?:\w+|Enum "\w+") cannot represent [^:]*value): .*$/s

// Date validation errors can echo sensitive user-supplied values.
const INVALID_DATE_FORMAT =
  /^(Invalid date format: ").*(" is not a valid date\. Date should be supplied in ISO 8601 format, e\.g\. 2020-01-01)$/s
const INVALID_PAST_DATE = /^(Invalid date: ").*(" must be in the past\.)$/s

/**
 * Remove potentially sensitive values from recognised error messages.
 */
export function redactMessage (error) {
  return (error.message ?? '')
    .replace(SERIALIZE_ERROR, `$1: ${REDACTED}`)
    .replace(INVALID_DATE_FORMAT, `$1${REDACTED}$2`)
    .replace(INVALID_PAST_DATE, `$1${REDACTED}$2`)
}

/**
 * Determines which error message and stack trace can safely be logged.
 */
function getErrorMessageAndStack (error, code, path, clientError) {
  const upstreamJsonError = getUpstreamJsonErrorDetails(error.originalError ?? error)
  const errorMessage = isRequestError(code, path)
    ? undefined
    : (upstreamJsonError?.message ?? redactMessage(error))

  // Where the message has been redacted, the original stack may also contain the
  // sensitive value. Upstream JSON parsing errors have their stack redacted separately.
  const redacted = errorMessage !== undefined && errorMessage !== error.message
  const originalStack = upstreamJsonError
    ? upstreamJsonError.stack
    : (error.originalError?.stack ?? error.stack)
  const stack = clientError || (redacted && !upstreamJsonError) ? undefined : originalStack

  return { errorMessage, stack }
}

/**
 * Logs one line per GraphQL error, so it is possible to see why a request failed (e.g. returned a
 * 400) without needing debug level response logging.
 *
 * Only the error message, extension code and path are logged - never the raw
 * extensions (HttpError attaches the upstream request/response, which can carry PII) or the
 * request variables. Parse, validation and variable coercion errors log only their code, as their
 * messages echo the client's input; values in other messages are redacted. A stack
 * trace is only included for server errors, where it is useful for diagnosis; client errors are
 * expected and their stack is just noise. Where the message has been redacted, the stack is omitted
 * unless it can also be safely redacted.
 */
export function logGraphQLError (log, error) {
  const code = error.extensions?.code
  const status = error.extensions?.http?.status
  const clientError = isClientError(status, code)
  const path = error.path?.join('.')

  const { errorMessage, stack } = getErrorMessageAndStack(error, code, path, clientError)

  let message = '#DAL - GraphQL error'
  if (path) {
    message += ` at ${path}`
  }
  if (code) {
    message += ` (${code})`
  }

  log[clientError ? 'warn' : 'error'](message, {
    code: DAL_GRAPHQL_ERROR_001,
    // name is mapped to error.type by the cdp log formatter
    error: { name: code ?? error.name, message: errorMessage, stack }
    // The http status is deliberately not logged as response.statusCode: that becomes
    // http.response.status_code, which CDP alerts and dashboards count potentially
    // multiple times per request.
  })
}

export function errorLoggingPlugin () {
  return {
    // Errors thrown while building the context (e.g. a Defra ID token failing verification) never
    // reach requestDidStart. They are logged by the context function rather than in
    // contextCreationDidFail, because that hook is not given the request, so it cannot log the
    // trace id.
    async requestDidStart () {
      return {
        async didEncounterErrors ({ contextValue, errors }) {
          const log = contextValue?.requestLogger ?? logger
          for (const error of errors) {
            logGraphQLError(log, error)
          }
        }
      }
    }
  }
}
