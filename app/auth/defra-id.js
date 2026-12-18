import { decodeJwt, errors, jwtVerify } from 'jose'
import StatusCodes from 'http-status-codes'
import { config } from '../config.js'
import { DefraIdJWKS } from '../data-sources/DefraIdJWKS.js'
import { BadRequest, Forbidden, HttpError, Unauthorized } from '../errors/graphql.js'
import { DAL_REQUEST_AUTHENTICATION_DEFRA_ID_001 } from '../logger/codes.js'
import { logger } from '../logger/logger.js'
import { validateHttpUrl } from '../utils/config-validators.js'

const defraIdJWKS = new DefraIdJWKS()

export const CRN_MISMATCH_MESSAGE = 'Defra ID token is not valid for the provided CRN'

/**
 * @typedef {Pick<DefraIdJWKS, 'getPublicKey'>} DefraIdSigningKeySource
 */

/**
 * Resolves a signing key for a Defra ID token.
 *
 * @param {unknown} kid the signing key ID from the JWT header
 * @param {DefraIdSigningKeySource} jwksDataSource the JWKS data source
 */
async function resolveSigningKey (kid, jwksDataSource) {
  try {
    return await jwksDataSource.getPublicKey(kid)
  } catch (error) {
    if (
      error instanceof errors.JWKSNoMatchingKey ||
      error instanceof errors.JWKSMultipleMatchingKeys
    ) {
      throw error
    }

    throw new HttpError(StatusCodes.SERVICE_UNAVAILABLE)
  }
}

/**
 * Verifies the signature and claims of a Defra ID token.
 *
 * @param {string} token the Defra ID token
 * @param {DefraIdSigningKeySource} jwksDataSource the JWKS data source
 * @returns {Promise<import('jose').JWTPayload>} the verified token claims
 */
async function verifyDefraIdToken (token, jwksDataSource) {
  try {
    const issuer = config.get('defraId.issuer')

    validateHttpUrl(issuer)

    const { payload } = await jwtVerify(
      token,
      ({ kid }) => resolveSigningKey(kid, jwksDataSource),
      {
        algorithms: ['RS256'],
        issuer,
        requiredClaims: ['exp', 'iss', 'aud']
      }
    )

    // Validate the claim structure until the permitted audiences can be established.
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud]
    if (
      audiences.length === 0 ||
      audiences.some((audience) => typeof audience !== 'string' || audience.trim().length === 0)
    ) {
      throw new Error('Invalid Defra ID token audience')
    }

    return payload
  } catch (error) {
    if (error instanceof HttpError) {
      throw error
    }

    throw new Unauthorized('Defra ID token failed verification')
  }
}

// When DISABLE_AUTH is true, token verification is disabled and the token should just be decoded
// instead.
function decodeUnverifiedDefraIdToken (token) {
  try {
    return decodeJwt(token)
  } catch (error) {
    throw new Unauthorized('Defra ID token could not be decoded', { originalError: error })
  }
}

/**
 * Normalises a valid CRN to a string.
 *
 * @param {unknown} contactId the contact ID from the Defra ID token
 * @returns {string|undefined} the CRN, if valid
 */
function contactIdAsString (contactId) {
  if (typeof contactId !== 'string' && typeof contactId !== 'number') {
    return undefined
  }

  const crn = `${contactId}`

  return /^[1-9]\d{9}$/.test(crn) ? crn : undefined
}

function extractCrnFromDefraIdToken (payload) {
  const crn = contactIdAsString(payload?.contactId)
  if (crn) {
    return crn
  }
  throw new BadRequest('Defra ID token does not contain crn')
}

/**
 * Extracts the organisation ID associated with the supplied SBI from a Defra ID token.
 *
 * @param {string} sbi the single business identifier
 * @param {import('jose').JWTPayload} payload the Defra ID token claims
 * @returns {string} the organisation ID associated with the SBI
 * @throws {BadRequest} if the relationships are invalid, ambiguous or do not contain the supplied
 *   SBI
 */
function extractOrgIdFromDefraIdToken (sbi, payload) {
  const errorMessage = 'Defra ID token is not valid for the provided SBI'
  if (!Array.isArray(payload?.relationships)) {
    throw new BadRequest(errorMessage)
  }

  let orgId
  for (const relationship of payload.relationships) {
    if (typeof relationship !== 'string') {
      throw new BadRequest(errorMessage)
    }

    const [relationshipOrgId, relationshipSbi] = relationship.split(':')
    if (!/^[a-zA-Z\d_-]+$/.test(relationshipOrgId) || !/^[1-9]\d{8}$/.test(relationshipSbi)) {
      throw new BadRequest(errorMessage)
    }

    if (relationshipSbi === sbi) {
      if (orgId !== undefined && orgId !== relationshipOrgId) {
        throw new BadRequest(errorMessage)
      }

      orgId = relationshipOrgId
    }
  }

  if (orgId === undefined) {
    throw new BadRequest(errorMessage)
  }

  return orgId
}

/**
 * Verifies the Defra ID token. Verification is only attempted when authContext.externalAuthHeader
 * is set - a request authenticated another way (internal email/service-account headers) carries no
 * Defra ID token at all, so this resolves to undefined.
 *
 * Verification or decoding failures result in an Unauthorized error. Failures retrieving discovery
 * metadata or signing keys result in a Service Unavailable error.
 *
 * @param {{ externalAuthHeader?: string }} authContext
 * @param {{ traceId: string, jwksDataSource?: DefraIdSigningKeySource }} options
 * @returns {Promise<{
 *   crn: () => string,
 *   assertCrnMatchesToken: (crn: string | number) => void,
 *   orgId: (sbi: string) => string
 * } | undefined>}
 */
export const defraIdContext = async (authContext, { traceId, jwksDataSource = defraIdJWKS }) => {
  if (!authContext.externalAuthHeader) {
    return undefined
  }

  const tokenPayload = config.get('auth.disabled')
    ? decodeUnverifiedDefraIdToken(authContext.externalAuthHeader)
    : await verifyDefraIdToken(authContext.externalAuthHeader, jwksDataSource)

  logger.info('#DAL Request authentication - Defra ID token decoded', {
    type: 'http',
    code: DAL_REQUEST_AUTHENTICATION_DEFRA_ID_001,
    traceId,
    tenant: {
      message: JSON.stringify({
        serviceId: typeof tokenPayload.serviceId === 'string' ? tokenPayload.serviceId : undefined,
        correlationId:
          typeof tokenPayload.correlationId === 'string' ? tokenPayload.correlationId : undefined,
        iat: Number.isFinite(tokenPayload.iat) ? tokenPayload.iat : undefined,
        exp: Number.isFinite(tokenPayload.exp) ? tokenPayload.exp : undefined
      })
    }
  })

  return {
    crn: () => {
      return extractCrnFromDefraIdToken(tokenPayload)
    },
    // An external user may only access their own customer record: throws Forbidden for any CRN
    // other than the one in their token
    assertCrnMatchesToken: (crn) => {
      if (extractCrnFromDefraIdToken(tokenPayload) !== contactIdAsString(crn)) {
        throw new Forbidden(CRN_MISMATCH_MESSAGE)
      }
    },
    orgId: (sbi) => {
      return extractOrgIdFromDefraIdToken(sbi, tokenPayload)
    }
  }
}
