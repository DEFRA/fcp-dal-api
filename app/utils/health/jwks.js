import { config } from '../../config.js'
import { JWKS } from '../../data-sources/JWKS.js'
import { JWKS_FETCH_ERROR_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'

export const healthCheck = async () => {
  if (!config.get('auth.disabled')) {
    try {
      logger.info('Fetching consumer JWKS keys')

      const jwks = new JWKS()
      const jwksSet = await jwks.getRemoteJwksSet()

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

      await jwks.getPublicKey(firstKey.kid)
      logger.info(`SUCCESS: Resolved first JWKS key for kid: ${firstKey.kid}`)
    } catch (error) {
      logger.error('#DAL - Error checking JWKS keys', {
        error,
        code: JWKS_FETCH_ERROR_001
      })
      throw error
    }
  }
}
