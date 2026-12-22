import { errors } from 'jose'
import { normaliseUuid } from '../utils/config-validators.js'

/**
 * @typedef {'1.0' | '2.0'} EntraTokenVersion
 */

/**
 * Returns the expected issuer for the specified Entra access token version.
 *
 * @param {string} tenantId the trusted tenant ID
 * @param {EntraTokenVersion} version the access token version
 * @returns {string}
 */
export function getEntraIssuer (tenantId, version) {
  switch (version) {
    case '1.0':
      return `https://sts.windows.net/${tenantId}/`
    case '2.0':
      return `https://login.microsoftonline.com/${tenantId}/v2.0`
    default:
      throw new RangeError('Unsupported Entra access token version')
  }
}

/**
 * Returns the tenant-specific discovery URL for the specified Entra access
 * token version.
 *
 * @param {string} tenantId the trusted tenant ID
 * @param {EntraTokenVersion} version the access token version
 * @returns {string}
 */
export function getEntraWellKnownUrl (tenantId, version) {
  switch (version) {
    case '1.0':
      return `https://login.microsoftonline.com/${tenantId}/.well-known/openid-configuration`
    case '2.0':
      return `https://login.microsoftonline.com/${tenantId}/v2.0/.well-known/openid-configuration`
    default:
      throw new RangeError('Unsupported Entra access token version')
  }
}

/**
 * Returns the supported Entra access token version.
 *
 * @param {import('jose').JWTPayload} claims the access token claims
 * @returns {EntraTokenVersion}
 */
export function getEntraTokenVersion (claims) {
  const { ver } = claims

  if (ver !== '1.0' && ver !== '2.0') {
    throw new errors.JWTClaimValidationFailed(
      'Unsupported access token version',
      claims,
      'ver',
      ver === undefined ? 'missing' : 'check_failed'
    )
  }

  return ver
}

/**
 * Validates the additional Entra access token claims.
 *
 * @param {import('jose').JWTPayload} claims The verified access token claims.
 * @param {string} tenantId The trusted tenant ID.
 * @throws {errors.JWTClaimValidationFailed} if claim validation fails.
 */
export function validateEntraClaims (claims, tenantId) {
  if (normaliseUuid(claims.tid) !== tenantId) {
    throw new errors.JWTClaimValidationFailed('Unexpected tenant ID', claims, 'tid', 'check_failed')
  }

  const version = getEntraTokenVersion(claims)

  if (typeof claims.aud !== 'string' || (version === '2.0' && !normaliseUuid(claims.aud))) {
    throw new errors.JWTClaimValidationFailed('Invalid audience claim', claims, 'aud', 'invalid')
  }
}

/**
 * Returns the client application ID from verified Entra access token claims.
 *
 * @param {import('jose').JWTPayload} claims the verified access token claims
 * @returns {unknown}
 */
export function getEntraApplicationId (claims) {
  return getEntraTokenVersion(claims) === '1.0' ? claims.appid : claims.azp
}
