import { errors } from 'jose'
import { normaliseUuid } from '../utils/config-validators.js'

/**
 * Returns the expected issuer for Entra v1.0 access tokens.
 *
 * @param {string} tenantId the trusted tenant ID
 * @returns {string}
 */
export function getEntraIssuer(tenantId) {
  return `https://sts.windows.net/${tenantId}/`
}

/**
 * Returns the tenant-specific Entra v1.0 discovery URL.
 *
 * @param {string} tenantId the trusted tenant ID
 * @returns {string}
 */
export function getEntraWellKnownUrl(tenantId) {
  return `https://login.microsoftonline.com/${tenantId}/.well-known/openid-configuration`
}

/**
 * Validates the additional Entra access token claims.
 *
 * @param {import('jose').JWTPayload} claims The verified access token claims.
 * @param {string} tenantId The trusted tenant ID.
 * @throws {errors.JWTClaimValidationFailed} if claim validation fails.
 */
export function validateEntraClaims(claims, tenantId) {
  if (normaliseUuid(claims.tid) !== tenantId) {
    throw new errors.JWTClaimValidationFailed('Unexpected tenant ID', claims, 'tid', 'check_failed')
  }

  if (claims.ver !== '1.0') {
    throw new errors.JWTClaimValidationFailed(
      'Unsupported access token version',
      claims,
      'ver',
      'check_failed'
    )
  }

  if (typeof claims.aud !== 'string') {
    throw new errors.JWTClaimValidationFailed('Invalid audience claim', claims, 'aud', 'invalid')
  }
}
