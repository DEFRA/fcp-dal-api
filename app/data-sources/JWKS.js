import { createRemoteJWKSet, customFetch, errors } from 'jose'
import StatusCodes from 'http-status-codes'
import { getEntraIssuer, getEntraWellKnownUrl } from '../auth/entra.js'
import { config } from '../config.js'
import { validateUuid } from '../utils/config-validators.js'
import { discoverJwksUri } from '../utils/oidc.js'

const jwksSets = new Map()

/**
 * Restricts Entra signing keys to the supported cloud and issuer.
 *
 * @param {string} tenantId the trusted tenant ID
 * @param {import('../auth/entra.js').EntraTokenVersion} version the access token version
 * @returns {import('jose').FetchImplementation}
 */
function createEntraJwksFetch (tenantId, version) {
  const expectedIssuer = getEntraIssuer(tenantId, version)

  return async (url, options) => {
    const response = await fetch(url, options)
    if (response.status !== StatusCodes.OK) {
      return response
    }

    const jwks = await response.json()
    if (
      !Array.isArray(jwks?.keys) ||
      jwks.keys.some((key) => !key || typeof key !== 'object' || Array.isArray(key))
    ) {
      throw new errors.JWKSInvalid()
    }

    const keys = jwks.keys.filter((key) => {
      if (
        key.cloud_instance_name !== undefined &&
        key.cloud_instance_name !== 'microsoftonline.com'
      ) {
        return false
      }

      return (
        key.issuer === undefined ||
        (typeof key.issuer === 'string' &&
          key.issuer.replace('{tenantid}', tenantId) === expectedIssuer)
      )
    })

    return Response.json({ ...jwks, keys })
  }
}

/**
 * @param {import('../auth/entra.js').EntraTokenVersion} version the access token version
 */
async function createEntraJwksSet (version) {
  const tenantId = config.get('oidc.tenantId')
  const timeoutMs = config.get('oidc.timeoutMs')

  validateUuid(tenantId)

  const wellKnownUrl = getEntraWellKnownUrl(tenantId, version)
  const jwksUri = await discoverJwksUri(wellKnownUrl, getEntraIssuer(tenantId, version), timeoutMs)

  if (jwksUri.origin !== new URL(wellKnownUrl).origin) {
    throw new Error('Unexpected Entra JWKS origin')
  }

  return createRemoteJWKSet(jwksUri, {
    timeoutDuration: timeoutMs,
    [customFetch]: createEntraJwksFetch(tenantId, version)
  })
}

export class JWKS {
  /**
   * @param {import('../auth/entra.js').EntraTokenVersion} version the access token version
   */
  async getRemoteJwksSet (version) {
    let jwksSet = jwksSets.get(version)

    if (!jwksSet) {
      jwksSet = createEntraJwksSet(version).catch((error) => {
        jwksSets.delete(version)
        throw error
      })

      jwksSets.set(version, jwksSet)
    }

    return jwksSet
  }

  /**
   * @param {string} kid the signing key ID
   * @param {import('../auth/entra.js').EntraTokenVersion} version the access token version
   */
  async getPublicKey (kid, version) {
    const getKey = await this.getRemoteJwksSet(version)
    return getKey({ kid, alg: 'RS256' })
  }

  clearJwksSet () {
    jwksSets.clear()
  }
}
