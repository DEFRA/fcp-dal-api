import { config } from '../../config.js'
import { JWKS } from '../../data-sources/JWKS.js'
import { JWKS_FETCH_ERROR_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'

/**
 * Checks that signing keys can be retrieved for an Entra access token version.
 *
 * @param {JWKS} jwks the JWKS data source
 * @param {import('../../auth/entra.js').EntraTokenVersion} version the access token version
 */
async function checkJwksVersion (jwks, version) {
  try {
    logger.info('Fetching consumer JWKS keys', { version })

    const jwksSet = await jwks.getRemoteJwksSet(version)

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
      throw new Error('Missing JWKS keys')
    }

    await jwks.getPublicKey(firstKey.kid, version)

    logger.info(`SUCCESS: Resolved first JWKS key for kid: ${firstKey.kid}`, {
      version
    })
  } catch (error) {
    logger.error('#DAL - Error checking JWKS keys', {
      error,
      version,
      code: JWKS_FETCH_ERROR_001
    })
    throw error
  }
}

/**
 * Verifies that signing keys can be discovered and resolved for all supported
 * Entra access token versions when consumer authentication is enabled.
 *
 * @returns {Promise<void>}
 * @throws {Error} if discovery or signing key retrieval fails.
 */
export async function healthCheck () {
  if (config.get('auth.disabled')) {
    return
  }

  const jwks = new JWKS()

  await checkJwksVersion(jwks, '1.0')
  await checkJwksVersion(jwks, '2.0')
}
