import { validateHttpUrl } from './config-validators.js'

/**
 * Discovers the signing key endpoint for a trusted OpenID Connect issuer.
 *
 * @param {string} wellKnownUrl the trusted discovery endpoint
 * @param {string} expectedIssuer the expected issuer identifier
 * @param {number} timeoutMs the request timeout in milliseconds
 * @returns {Promise<URL>} the discovered signing key endpoint
 * @throws {Error} if discovery fails or the metadata is invalid
 */
export async function discoverJwksUri (wellKnownUrl, expectedIssuer, timeoutMs) {
  validateHttpUrl(wellKnownUrl)

  if (typeof expectedIssuer !== 'string' || !expectedIssuer) {
    throw new Error('Expected OIDC issuer is not configured')
  }

  const response = await fetch(wellKnownUrl, {
    signal: AbortSignal.timeout(timeoutMs),
    redirect: 'error'
  })
  if (!response.ok) {
    throw new Error(`Failed to fetch OIDC well known configuration, status: ${response.status}`)
  }

  const metadata = await response.json()
  if (metadata?.issuer !== expectedIssuer) {
    throw new Error('Unexpected issuer in OIDC well known configuration')
  }

  validateHttpUrl(metadata.jwks_uri)

  const jwksUri = new URL(metadata.jwks_uri)
  if (jwksUri.username || jwksUri.password || jwksUri.hash) {
    throw new Error('Invalid JWKS URI in OIDC well known configuration')
  }

  return jwksUri
}
