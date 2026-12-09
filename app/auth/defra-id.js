import { decodeJwt, decodeProtectedHeader, jwtVerify } from 'jose'
import { config } from '../config.js'
import { DefraIdJWKS } from '../data-sources/DefraIdJWKS.js'
import { BadRequest, Forbidden, Unauthorized } from '../errors/graphql.js'
import { DAL_REQUEST_AUTHENTICATION_DEFRA_ID_001 } from '../logger/codes.js'
import { logger } from '../logger/logger.js'

const defraIdJWKS = new DefraIdJWKS()

export const CRN_MISMATCH_MESSAGE = 'Defra ID token is not valid for the provided CRN'

async function verifyDefraIdToken(token, jwksDataSource) {
  try {
    const { kid } = decodeProtectedHeader(token)
    const signingKey = await jwksDataSource.getPublicKey(kid)
    const { payload } = await jwtVerify(token, signingKey, { algorithms: ['RS256'] })
    return payload
  } catch (error) {
    throw new Unauthorized('Defra ID token failed verification', { originalError: error })
  }
}

// When DISABLE_AUTH is true, token verification is disabled and the token should just be decoded
// instead.
function decodeUnverifiedDefraIdToken(token) {
  try {
    return decodeJwt(token)
  } catch (error) {
    throw new Unauthorized('Defra ID token could not be decoded', { originalError: error })
  }
}

// contactId (crn) may be issued as either a string or a number, normalise it to a string. Any other
// type is not a valid crn
function contactIdAsString(contactId) {
  if (typeof contactId === 'string' || typeof contactId === 'number') {
    return `${contactId}`
  }
  return undefined
}

function extractCrnFromDefraIdToken(payload) {
  const crn = contactIdAsString(payload?.contactId)
  if (crn) {
    return crn
  }
  throw new BadRequest('Defra ID token does not contain crn')
}

function extractOrgIdFromDefraIdToken(sbi, payload) {
  if (payload?.relationships && Array.isArray(payload.relationships)) {
    // Find relationship string that matches the given SBI
    const relationship = payload.relationships.find((rel) => {
      const [, tokenSBI] = rel.split(':')
      return sbi === tokenSBI
    })
    if (relationship) {
      const [orgId] = relationship.split(':')
      return orgId
    }
  }
  throw new BadRequest('Defra ID token is not valid for the provided SBI')
}

/**
 * Verifies the Defra ID token. Verification is only attempted when authContext.externalAuthHeader
 * is set - a request authenticated another way (internal email/service-account headers) carries no
 * Defra ID token at all, so this resolves to undefined. When the header is present, a failed
 * verification/decode throws an Unauthorized error
 *
 * @param {{ externalAuthHeader?: string }} authContext
 * @param {{ traceId: string, jwksDataSource?: DefraIdJWKS }} options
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
      if (`${crn}` !== extractCrnFromDefraIdToken(tokenPayload)) {
        throw new Forbidden(CRN_MISMATCH_MESSAGE)
      }
    },
    orgId: (sbi) => {
      return extractOrgIdFromDefraIdToken(sbi, tokenPayload)
    }
  }
}
