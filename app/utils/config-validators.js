import { BUILT_IN_PROBE_NAMES, PROBE_GATEWAYS, PROBE_METHODS } from './health/probe-names.js'

/**
 * Validates a UUID.
 *
 * @param {unknown} value the UUID value
 * @throws {TypeError} if the value is not a string
 * @throws {Error} if the value is not a valid UUID
 */
export function validateUuid (value) {
  if (typeof value !== 'string') {
    throw new TypeError('Must be a valid UUID')
  }

  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new Error('Must be a valid UUID')
  }
}

/**
 * Normalises a valid UUID to lowercase.
 *
 * @param {unknown} value the UUID value
 * @returns {string|null} the normalised UUID or null if invalid
 */
export function normaliseUuid (value) {
  try {
    validateUuid(value)
    return value.toLowerCase()
  } catch {
    return null
  }
}

/**
 * Validates an HTTP or HTTPS URL configuration value.
 *
 * @param {unknown} value the configuration value
 * @throws {TypeError} if the value is not a string
 * @throws {Error} if the value is not a valid HTTP or HTTPS URL
 */
export function validateHttpUrl (value) {
  if (typeof value !== 'string') {
    throw new TypeError('Must be a valid HTTP or HTTPS URL')
  }

  const url = URL.parse(value)
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Must be a valid HTTP or HTTPS URL')
  }
}

/**
 * Checks the shape of a declarative probe, to catch config mistakes at startup. The value is set by
 * the team, so this isn't a security boundary: the probe itself checks that its resolved URL stays
 * under the gateway URL before calling it (see `runDeclarativeProbe`).
 */
function validateDeclarativeProbe(probe, index) {
  const label = `health probe ${index}`

  if (typeof probe.name !== 'string' || !probe.name || BUILT_IN_PROBE_NAMES.includes(probe.name)) {
    throw new Error(`${label} must have a name that isn't a built-in probe name`)
  }
  if (!PROBE_GATEWAYS.includes(probe.gateway)) {
    throw new Error(`${label} gateway must be one of: ${PROBE_GATEWAYS.join(', ')}`)
  }
  if (!PROBE_METHODS.includes(probe.method)) {
    throw new Error(`${label} method must be one of: ${PROBE_METHODS.join(', ')}`)
  }
  if (typeof probe.path !== 'string' || !probe.path) {
    throw new Error(`${label} path must be a path relative to the gateway URL`)
  }
  if (
    !Array.isArray(probe.acceptStatuses) ||
    probe.acceptStatuses.length === 0 ||
    !probe.acceptStatuses.every(Number.isInteger)
  ) {
    throw new Error(`${label} acceptStatuses must be a non-empty list of HTTP status codes`)
  }
  // Plain text rather than a regular expression: the upstream's response body is checked against
  // it, and a badly written pattern could block the event loop on a large body
  if (probe.expectBodyContains !== undefined && typeof probe.expectBodyContains !== 'string') {
    throw new Error(`${label} expectBodyContains must be a string`)
  }
}

/**
 * Validates the deep health check probes: a list of built-in probe names and declarative probes
 * (`{ name, gateway, method, path, body?, acceptStatuses, expectBodyContains? }`).
 *
 * @param {unknown} value the configured probes
 * @throws {Error} if the list or any probe is invalid
 */
export function validateHealthProbes(value) {
  if (!Array.isArray(value)) {
    throw new TypeError('Must be a JSON array of health probes')
  }

  const names = new Set()
  value.forEach((probe, index) => {
    if (typeof probe === 'string') {
      if (!BUILT_IN_PROBE_NAMES.includes(probe)) {
        throw new Error(
          `health probe ${index} "${probe}" is not a built-in probe (${BUILT_IN_PROBE_NAMES.join(', ')})`
        )
      }
    } else if (probe && typeof probe === 'object' && !Array.isArray(probe)) {
      validateDeclarativeProbe(probe, index)
    } else {
      throw new Error(`health probe ${index} must be a built-in probe name or a probe object`)
    }

    const name = typeof probe === 'string' ? probe : probe.name
    if (names.has(name)) {
      throw new Error(`health probe name "${name}" is used more than once`)
    }
    names.add(name)
  })
}

/** The shortest gap allowed between deep health check runs, so the throttle can't be turned off */
const MIN_HEALTH_DEEP_INTERVAL_SECONDS = 60

/**
 * Validates the minimum gap between deep health check runs. The endpoint is unauthenticated, so
 * the throttle is what stops callers driving unlimited upstream calls.
 *
 * @param {number} value the configured number of seconds, already converted by the format's
 *   `coerce: Number` (so it can be `NaN` or have a fraction, which this rejects)
 * @throws {Error} if the value is not a whole number of at least `MIN_HEALTH_DEEP_INTERVAL_SECONDS`
 */
export function validateHealthDeepInterval(value) {
  if (!Number.isInteger(value) || value < MIN_HEALTH_DEEP_INTERVAL_SECONDS) {
    throw new Error(`must be a whole number of at least ${MIN_HEALTH_DEEP_INTERVAL_SECONDS}`)
  }
}

/**
 * Parses the deep health check probes from the environment. Invalid JSON is passed through as the
 * raw string, so `validateHealthProbes` reports it as a configuration error.
 *
 * @param {string} value the JSON value
 * @returns {unknown} the parsed probes, or the raw value if it isn't valid JSON
 */
export function parseHealthProbes(value) {
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

/**
 * Validates a list of permitted JWT audiences.
 *
 * @param {unknown} value the configured audiences
 * @throws {Error} if the list is missing or contains invalid entries
 */
export function validateAudiences (value) {
  if (!Array.isArray(value)) {
    throw new TypeError('Must be a comma-separated list of audiences')
  }

  if (
    value.length === 0 ||
    value.some((audience) => typeof audience !== 'string' || !audience || /[\s,]/.test(audience))
  ) {
    throw new Error('Must be a comma-separated list of audiences')
  }
}
