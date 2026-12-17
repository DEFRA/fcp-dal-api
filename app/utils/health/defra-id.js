import { config } from '../../config.js'
import { DefraIdJWKS } from '../../data-sources/DefraIdJWKS.js'
import { DEFRA_ID_JWKS_FETCH_ERROR_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'

/**
 * Verifies that Defra ID signing keys can be discovered and resolved
 * when authentication is enabled.
 *
 * @returns {Promise<void>}
 * @throws {Error} if discovery or signing key retrieval fails.
 */
export async function healthCheck () {
  if (config.get('auth.disabled')) {
    return
  }

  const defraIdJWKS = new DefraIdJWKS()

  try {
    logger.info('Fetching Defra ID JWKS keys')

    const jwksSet = await defraIdJWKS.getRemoteJwksSet()

    await jwksSet.reload()

    const firstKey = jwksSet
      .jwks()
      ?.keys.find(
        (key) =>
          key.kid &&
          key.kty === 'RSA' &&
          (!key.use || key.use === 'sig') &&
          (!key.alg || key.alg === 'RS256')
      )

    if (!firstKey) {
      throw new Error('Missing Defra ID JWKS keys')
    }

    await defraIdJWKS.getPublicKey(firstKey.kid)

    logger.info(`SUCCESS: Resolved first Defra ID JWKS key for kid: ${firstKey.kid}`)
  } catch (error) {
    logger.error('#DAL - Error checking Defra ID JWKS keys', {
      error,
      code: DEFRA_ID_JWKS_FETCH_ERROR_001
    })
    throw error
  }
}
