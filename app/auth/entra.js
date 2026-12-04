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
