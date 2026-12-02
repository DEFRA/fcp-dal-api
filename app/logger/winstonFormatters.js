import { format } from 'winston'
import { maskAllButLastFour, maskReferenceNumbers } from './utils.js'

/**
 * @typedef {object} LogRequest
 * @property {string} [id] Request identifier.
 * @property {string} [method] HTTP method.
 * @property {Record<string, string|string[]|undefined>|Pick<Headers, 'entries'>} [headers] HTTP
 *   headers. Only explicitly permitted headers are logged.
 * @property {string|URL} [url] Request URL, with sensitive identifiers masked.
 * @property {string} [path] Request path, with sensitive identifiers masked.
 * @property {number[]} [sensitivePathSegments] Negative path segment indices (relative to the end
 *   of the path) identifying values to mask in their entirety.
 * @property {unknown} [body] Request body, filtered before logging.
 */

/**
 * @typedef {object} LogResponse
 * @property {number} [statusCode] HTTP response status code.
 * @property {number} [status] Alternative HTTP response status code.
 */

/**
 * @typedef {object} LogError
 * @property {string} [name] Error type.
 * @property {string} [message] Error message.
 * @property {string} [stack] Error stack trace.
 */

/**
 * @typedef {object} LogTenant
 * @property {string} [id] Identifier of the consuming service.
 * @property {string} [message] Diagnostic metadata excluding sensitive information.
 */

/**
 * @typedef {object} LogGraphql
 * @property {string} [operationType] GraphQL operation type.
 * @property {string} [operations] Comma-separated names of the root schema fields.
 * @property {string} [reason] GraphQL error codes associated with the request.
 */

/**
 * Metadata supported by the DAL's CDP logging formatter.
 *
 * Additional properties are discarded. Do not include credentials, tokens, session identifiers or
 * unnecessary personal information in free-text fields.
 *
 * The optional '@timestamp' property is mapped to event.created.
 *
 * @typedef {object} LogMetadataFields
 * @property {string} [code] DAL diagnostic code.
 * @property {string} [traceId] Request correlation identifier.
 * @property {string} [type] Event kind.
 * @property {LogGraphql} [graphql] GraphQL operation and error diagnostics.
 * @property {string} [gatewayType] Upstream gateway type.
 * @property {number|null} [requestTimeMs] Request duration in milliseconds.
 * @property {LogRequest} [request] HTTP request details.
 * @property {LogResponse} [response] HTTP response details.
 * @property {LogError} [error] Error details.
 * @property {LogTenant} [tenant] Consumer and authentication diagnostics.
 *
 * @typedef {LogMetadataFields & {'@timestamp'?: string|number}} LogMetadata
 */

// Only permit CDP-supported headers needed for diagnostics, in accordance with OWASP guidance:
// https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude
const ALLOWED_HEADERS = new Set(['accept-language', 'accept-encoding', 'cache-control'])

const pickHeadersForLogging = (headers) => {
  const entries =
    typeof headers.entries === 'function' ? [...headers.entries()] : Object.entries(headers)

  return Object.fromEntries(
    entries
      .map(([name, value]) => [name.toLowerCase(), value])
      .filter(([name]) => ALLOWED_HEADERS.has(name))
  )
}

/**
 * @param {LogRequest} request
 */
const buildRequestDetails = ({ id, method, headers }) => ({
  ...(id && { id }),
  ...(method && { method }),
  ...(headers && { headers: pickHeadersForLogging(headers) })
})

/**
 * @param {LogRequest} [request]
 * @param {LogResponse} [response]
 * @param {number|null} [requestTimeMs]
 */
const buildHttpDetails = (request, response, requestTimeMs) => {
  if (!request && !response && !requestTimeMs) {
    return {}
  }

  const http = {}
  if (request) {
    http.request = buildRequestDetails(request)
  }

  if (response || requestTimeMs) {
    const statusCode = response?.statusCode || response?.status
    http.response = {
      ...(statusCode && { status_code: statusCode }),
      ...(requestTimeMs && { response_time: requestTimeMs })
    }
  }

  return { http }
}

/**
 * Error messages and stack traces can contain sensitive reference numbers, so these are masked
 * before logging.
 *
 * @param {LogError} error
 * @param {string} [code]
 */
const buildError = ({ name, message, stack }, code) =>
  (name || message || stack) && {
    error: {
      ...(name && { type: name }),
      ...(message && { message: maskReferenceNumbers(message) }),
      ...(stack && { stack_trace: maskReferenceNumbers(stack) }),
      ...(code && { code })
    }
  }

const buildEvent = (details) => {
  if (!Object.values(details).some(Boolean)) {
    return {}
  }

  const { kind, category, type, created, duration, outcome, reason, reference, action } = details
  return {
    event: {
      ...(kind && { kind }),
      ...(category && { category }),
      ...(type && { type }), // Specific action taken or observed (e.g., user_login).
      ...(created && { created }), // Time the event was created in the system.
      ...(duration && { duration: duration * 1000000 }), // Total time of the event in nanoseconds.
      ...(outcome && { outcome: `status code: ${outcome}` }), // Outcome of the event.
      // GraphQL error codes
      ...(reason && { reason }),
      // GraphQL type (query, mutation...) or gateway type (rural-payments, kits, etc.)
      ...(action && { action }),
      // GraphQL API operation name or URL path (e.g. /businesses/823456789)
      ...(reference && { reference })
    }
  }
}

// Request body keys that are logged, but only as their last four characters: a crn/
// customerReferenceNumber is used as a login username, and SBIs and ids (e.g. an orgId) are PII.
const MASKED_KEYS = new Set(['crn', 'customerReferenceNumber', 'sbi', 'id'])

const pick = (obj, key, searchPhraseSafe, searchPhraseMasked, picked) => {
  const value = pickKeysForLogging(obj[key])

  const isAllowed =
    ALLOWED_KEYS.has(key) ||
    (key === 'primarySearchPhrase' && (searchPhraseSafe || searchPhraseMasked))

  if (isAllowed || (typeof value === 'object' && value !== null)) {
    const shouldMask = MASKED_KEYS.has(key) || (key === 'primarySearchPhrase' && searchPhraseMasked)
    picked[key] = shouldMask ? maskAllButLastFour(value) : value
  }
}

const ALLOWED_KEYS = new Set(['crn', 'customerReferenceNumber', 'id', 'sbi', 'searchFieldType'])

// primarySearchPhrase is stripped from logs by default: depending on searchFieldType it can hold
// a crn, customer name or postcode, all of which are PII. It's logged verbatim only when the
// sibling searchFieldType is one of the values below, which aren't personally identifying on
// their own.
const SEARCH_PHRASE_SAFE_FIELD_TYPES = new Set([
  'VENDOR_NUMBER',
  'TRADER_NUMBER',
  'PERSONAL_IDENTIFIER'
])

const SEARCH_PHRASE_MASKED_FIELD_TYPES = new Set(['CUSTOMER_REFERENCE', 'SBI'])

const pickKeysForLogging = (obj) => {
  if (obj == null) {
    return obj
  }

  if (typeof obj !== 'object' || obj instanceof Date) {
    return obj
  }

  if (Array.isArray(obj)) {
    return obj
      .map(pickKeysForLogging)
      .filter((v) => v && typeof v === 'object' && Object.keys(v).length > 0)
  }

  const picked = {}
  const searchPhraseSafe = SEARCH_PHRASE_SAFE_FIELD_TYPES.has(obj.searchFieldType)
  const searchPhraseMasked = SEARCH_PHRASE_MASKED_FIELD_TYPES.has(obj.searchFieldType)

  for (const key of Object.keys(obj)) {
    pick(obj, key, searchPhraseSafe, searchPhraseMasked, picked)
  }

  return picked
}

// Some URLs embed PII directly in the path or query string, rather than in the body (e.g. a crn in
// external-auth/security-answers/{crn}, or an email in person/{email}/validateEmail). Any path
// segment, query parameter name/value or fragment that looks like an email address or a number is
// masked. The origin (scheme + host + port) is left as-is.
// Character classes are mutually exclusive with their delimiters so no regex can backtrack.
const EMAIL_REGEX = /^[^\s@]+@[^\s@.]+\.[^\s@]+$/
const NUMBER_REGEX = /^\d+$/
const ORIGIN_REGEX = /^[a-z][a-z\d+.-]*:\/\/[^/?#]*/i
// Captured so the delimiters are kept when splitting
const URL_DELIMITERS_REGEX = /([/?&=#])/

const decodeToken = (token) => {
  try {
    return decodeURIComponent(token)
  } catch {
    return token
  }
}

const isPIIToken = (token) => {
  const decoded = decodeToken(token)
  return EMAIL_REGEX.test(decoded) || NUMBER_REGEX.test(decoded)
}

const maskUrlPII = (urlStr, sensitivePathSegments = []) => {
  const origin = urlStr.match(ORIGIN_REGEX)?.[0] ?? ''
  const rest = urlStr.slice(origin.length)
  const path = rest.split(/[?#]/, 1)[0]
  const segments = path.split('/')

  const maskedPath = segments
    .map((segment, index) =>
      sensitivePathSegments.includes(index - segments.length) ? '****' : segment
    )
    .join('/')

  const maskedRest = (maskedPath + rest.slice(path.length))
    .split(URL_DELIMITERS_REGEX)
    .map((token) => (isPIIToken(token) ? maskAllButLastFour(token) : token))
    .join('')

  return `${origin}${maskedRest}`
}

// Request bodies are usually JSON, but some are not (e.g. verify-email posts the email address as
// text/plain). A non-JSON body is not logged rather than thrown on, as a logging failure would
// fail the request, and pickKeysForLogging would return a plain value (possibly PII) unfiltered.
const parseBodyForLogging = (body) => {
  if (typeof body !== 'string') {
    return body
  }

  try {
    const parsedBody = JSON.parse(body)
    return typeof parsedBody === 'object' ? parsedBody : undefined
  } catch {
    return undefined
  }
}

/**
 * Builds URL metadata, masking personal identifiers and filtering request bodies.
 *
 * @param {LogRequest} request
 */
const buildUrl = ({ body, path, url, sensitivePathSegments }) => {
  const result = {}

  if (url && path) {
    // Simplest case, both fields supplied, no interpretation needed
    result.full = maskUrlPII(url.toString(), sensitivePathSegments)
    result.path = maskUrlPII(path.toString(), sensitivePathSegments)
  } else {
    const pathToUse = url || path
    if (pathToUse) {
      const pathStr = maskUrlPII(pathToUse.toString(), sensitivePathSegments)
      if (pathStr.startsWith('http')) {
        result.full = pathStr
        result.path = new URL(pathStr).pathname
      } else {
        result.path = pathStr
        // Not strictly the full path, but populated with best endeavours
        result.full = pathStr
      }
    }
  }

  const parsedBody = parseBodyForLogging(body)
  if (parsedBody) {
    result.query = JSON.stringify(pickKeysForLogging(parsedBody))
  }

  return Object.keys(result).length ? { url: result } : undefined
}

export const cdpSchemaTranslator = format((info) => {
  const { error, code, request, response, requestTimeMs, tenant, traceId, graphql } = info

  const parsedUrl = buildUrl(request || {})
  const httpDetails = buildHttpDetails(request, response, requestTimeMs)

  return {
    level: info.level,
    // Safety net for an SBI/CRN put into a message unmasked. tenant.message is not masked here: it
    // is JSON built from chosen fields (masked where it is built), and holds 10 digit epoch times
    message: maskReferenceNumbers(info.message),
    ...(traceId && { 'span.id': traceId, 'trace.id': traceId }),
    ...buildError(error || {}, code),
    ...httpDetails,
    ...buildEvent({
      kind: info.type,
      category: code,
      type: request?.method,
      created: info['@timestamp'],
      duration: requestTimeMs,
      outcome: httpDetails.http?.response?.status_code,
      reason: graphql?.reason,
      reference: graphql?.operations ?? parsedUrl?.url?.path,
      action: graphql?.operationType ?? (info?.gatewayType && `gateway=${info.gatewayType}`)
    }),
    ...(tenant && {
      tenant: {
        ...(tenant.id !== undefined && { id: tenant.id }),
        ...(tenant.message !== undefined && { message: tenant.message })
      }
    }),
    ...parsedUrl
  }
})
