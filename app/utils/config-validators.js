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
