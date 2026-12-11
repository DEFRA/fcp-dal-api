import { createRemoteJWKSet, customFetch, errors } from 'jose'
import StatusCodes from 'http-status-codes'
import { getEntraIssuer, getEntraWellKnownUrl } from '../auth/entra.js'
import { config } from '../config.js'
import { validateUuid } from '../utils/config-validators.js'
import { discoverJwksUri } from '../utils/oidc.js'

let jwksSet = null

/**
 * Restricts Entra signing keys to the supported cloud and issuer.
 *
 * @param {string} tenantId the trusted tenant ID
 * @returns {import('jose').FetchImplementation}
 */
function createEntraJwksFetch(tenantId) {
  const expectedIssuer = getEntraIssuer(tenantId)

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

async function createEntraJwksSet() {
  const tenantId = validateUuid(config.get('oidc.tenantId'))
  const timeoutMs = config.get('oidc.timeoutMs')

  const wellKnownUrl = getEntraWellKnownUrl(tenantId)
  const jwksUri = await discoverJwksUri(wellKnownUrl, getEntraIssuer(tenantId), timeoutMs)

  if (jwksUri.origin !== new URL(wellKnownUrl).origin) {
    throw new Error('Unexpected Entra JWKS origin')
  }

  return createRemoteJWKSet(jwksUri, {
    timeoutDuration: timeoutMs,
    [customFetch]: createEntraJwksFetch(tenantId)
  })
}

export class JWKS {
  async getRemoteJwksSet() {
    if (!jwksSet) {
      jwksSet = createEntraJwksSet().catch((error) => {
        jwksSet = null
        throw error
      })
    }

    return jwksSet
  }

  async getPublicKey(kid) {
    const getKey = await this.getRemoteJwksSet()
    return getKey({ kid, alg: 'RS256' })
  }

  clearJwksSet() {
    jwksSet = null
  }
}
