/**
 * Returns the canonical representation of a UUID, or null if invalid.
 *
 * @param {unknown} value the UUID value
 * @returns {string|null}
 */
export function normaliseUuid(value) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    return null
  }

  return value.toLowerCase()
}

/**
 * Validates a UUID and returns its canonical representation.
 *
 * @param {unknown} value the UUID value
 * @returns {string}
 * @throws {Error} if the value is not a valid UUID
 */
export function validateUuid(value) {
  const uuid = normaliseUuid(value)

  if (uuid === null) {
    throw new Error('Must be a valid UUID')
  }

  return uuid
}

/**
 * Validates an HTTP or HTTPS URL configuration value.
 *
 * @param {unknown} value the configuration value
 * @returns {URL} the validated URL
 * @throws {Error} if the value is not a valid HTTP or HTTPS URL
 */
export function validateHttpUrl(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Must be a valid HTTP or HTTPS URL')
  }

  const url = URL.parse(value)
  if (!url || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Must be a valid HTTP or HTTPS URL')
  }

  return url
}

/**
 * Parses and validates a comma-separated list of JWT audiences.
 *
 * @param {unknown} value the configuration value
 * @returns {string[]} the permitted audiences
 * @throws {Error} if the list is missing or contains invalid entries
 */
export function parseAudiences(value) {
  if (typeof value !== 'string') {
    throw new TypeError('Must be a comma-separated list of audiences')
  }

  const audiences = value.split(',').map((audience) => audience.trim())

  if (audiences.some((audience) => !audience || /\s/.test(audience))) {
    throw new Error('Must be a comma-separated list of audiences')
  }

  return audiences
}
