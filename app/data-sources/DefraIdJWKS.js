import { createRemoteJWKSet } from 'jose'
import { config } from '../config.js'
import { discoverJwksUri } from '../utils/oidc.js'

/** @type {ReturnType<typeof createRemoteJWKSet> | null} */
let jwksSet = null

export class DefraIdJWKS {
  async getRemoteJwksSet () {
    if (!jwksSet) {
      const wellKnownUrl = config.get('defraId.wellKnownUrl')
      const issuer = config.get('defraId.issuer')
      const timeoutMs = config.get('defraId.timeoutMs')

      const discoveryUrl = new URL(wellKnownUrl)
      if (
        discoveryUrl.protocol !== 'https:' ||
        discoveryUrl.username ||
        discoveryUrl.password ||
        discoveryUrl.hash
      ) {
        throw new Error('Invalid Defra ID discovery URL')
      }

      const jwksUri = await discoverJwksUri(wellKnownUrl, issuer, timeoutMs)
      if (jwksUri.protocol !== 'https:' || jwksUri.origin !== new URL(issuer).origin) {
        throw new Error('Unexpected Defra ID JWKS origin')
      }

      jwksSet = createRemoteJWKSet(jwksUri, { timeoutDuration: timeoutMs })
    }

    return jwksSet
  }

  async getPublicKey (kid) {
    const getKey = await this.getRemoteJwksSet()
    return getKey({ kid, alg: 'RS256' })
  }

  // jwksSet is cached at module scope (shared across every instance), not per-instance - clears
  // that cache so the next getRemoteJwksSet() call re-discovers it from scratch. Exists for tests.
  clearJwksSet () {
    jwksSet = null
  }
}
