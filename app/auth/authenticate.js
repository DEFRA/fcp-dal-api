import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils';
import { Unit } from 'aws-embedded-metrics';
import { defaultFieldResolver } from 'graphql';
import StatusCodes from 'http-status-codes';
import { decodeJwt, errors, jwtVerify } from 'jose';
import { authorisedEntities, config } from '../config.js';
import { Forbidden, HttpError, Unauthorized } from '../errors/graphql.js';
import { DAL_REQUEST_AUTHENTICATION_001 } from '../logger/codes.js';
import { logger } from '../logger/logger.js';
import { sendMetric } from '../logger/sendMetric.js';
import { getErrorDetails } from '../logger/utils.js';
import { normaliseUuid, validateAudiences, validateUuid } from '../utils/config-validators.js';
import {
    getEntraApplicationId,
    getEntraIssuer,
    getEntraTokenVersion,
    validateEntraClaims
} from './entra.js';

const unauthedAppid = config.get('auth.disabled')
  ? 'auth-disabled-no-entityId'
  : 'no-entityId--no-auth-provided'
const unknownService = 'unknown-unauthorised-service'

/**
 * @typedef {'missing-token' | 'invalid-token' | 'expired-token' |
 *   'signing-key-retrieval-failed'} AuthenticationFailureReason
 */

const missingTokenReason = 'missing-token'
const invalidTokenReason = 'invalid-token'
const expiredTokenReason = 'expired-token'
const signingKeyRetrievalFailedReason = 'signing-key-retrieval-failed'

const schemaAccessDeniedMessage =
  'Authorization failed, requester is not able to access this part of the schema'

/**
 * @typedef {object} AuthenticationResult
 * @property {boolean} authenticated Whether the supplied token was successfully verified.
 * @property {string} entityId The matched entity ID or an identifier for an unsuccessful match.
 * @property {string} [authName] The authorised entity name used by the `@auth` directive.
 * @property {string} serviceName The service identifier used for auditing and metrics.
 * @property {AuthenticationFailureReason} [failureReason] The reason authentication was
 *   unsuccessful, if applicable.
 */

/**
 * @typedef {'invalid-application-id' | 'invalid-subject-id' |
 *   'service-principal-mismatch' | 'delegated-access' |
 *   'invalid-token-type' | 'no-authorised-group' |
 *   'multiple-authorised-groups'} AuthorisationFailureReason
 */

/**
 * @typedef {Pick<AuthenticationResult, 'entityId' | 'authName' | 'serviceName'> &
 *   {authorisationFailureReason?: AuthorisationFailureReason}} ConsumerIdentification
 */

/**
 * Constructs an unsuccessful authentication result.
 *
 * @param {AuthenticationFailureReason} failureReason The reason authentication was unsuccessful.
 * @returns {AuthenticationResult}
 */
function authenticationFailure (failureReason) {
  return {
    authenticated: false,
    failureReason,
    entityId:
      failureReason === missingTokenReason
        ? unauthedAppid
        : 'no-entityId--token-verification-failed',
    serviceName: unknownService
  }
}

/**
 * Constructs an unrecognised consumer identity with an internal failure reason.
 *
 * @param {AuthorisationFailureReason} reason the reason authorisation failed
 * @returns {ConsumerIdentification}
 */
function unrecognisedConsumer (reason) {
  return {
    entityId: 'no-entityId--no-approved-app-or-groups',
    serviceName: unknownService,
    authorisationFailureReason: reason
  }
}

/**
 * Identifies a consumer through membership of a configured legacy group.
 *
 * @param {unknown} groups the verified token's groups claim
 * @returns {ConsumerIdentification}
 */
function identifyGroup (groups) {
  if (!Array.isArray(groups)) {
    return unrecognisedConsumer('no-authorised-group')
  }

  const groupIds = new Set(groups.map(normaliseUuid).filter(Boolean))
  const matchingEntities = Object.values(authorisedEntities).filter(
    (candidate) => candidate.authType === 'group' && groupIds.has(candidate.entityId)
  )

  if (matchingEntities.length === 0) {
    return unrecognisedConsumer('no-authorised-group')
  }

  if (matchingEntities.length > 1) {
    return unrecognisedConsumer('multiple-authorised-groups')
  }

  const { entityId, authName, serviceName } = matchingEntities[0]
  return { entityId, authName, serviceName }
}

/**
 * Identifies an authorised DAL consumer from verified Entra access token claims.
 *
 * Both authorisation mechanisms require valid application and subject identifiers, without claims
 * indicating delegated user access. Application-based authorisation additionally requires a
 * matching service principal Object ID. Failed application authorisation does not fall back to
 * group-based authorisation.
 *
 * @param {import('jose').JWTPayload} claims the verified access token claims
 * @returns {ConsumerIdentification}
 */
function identifyService (claims) {
  const { oid, groups, scp, idtyp } = claims
  const applicationId = normaliseUuid(getEntraApplicationId(claims))
  const subjectId = normaliseUuid(oid)

  if (!applicationId) {
    return unrecognisedConsumer('invalid-application-id')
  }

  if (!subjectId) {
    return unrecognisedConsumer('invalid-subject-id')
  }

  if (scp !== undefined) {
    return unrecognisedConsumer('delegated-access')
  }

  if (idtyp !== undefined && idtyp !== 'app') {
    return unrecognisedConsumer('invalid-token-type')
  }

  const entity = authorisedEntities[applicationId]

  if (entity?.authType !== 'application') {
    return identifyGroup(groups)
  }

  if (subjectId !== entity.servicePrincipalId) {
    return unrecognisedConsumer('service-principal-mismatch')
  }

  const { entityId, authName, serviceName } = entity
  return { entityId, authName, serviceName }
}

/**
 * Extracts authentication error diagnostics without exposing sensitive information that may be
 * contained in JOSE exceptions.
 *
 * @param {unknown} error
 * @returns {import('../logger/winstonFormatters.js').LogError}
 */
function getAuthenticationErrorDetails (error) {
  if (error instanceof errors.JOSEError) {
    return {
      name: error.code,
      ...(error instanceof errors.JWTClaimValidationFailed && {
        message: `JWT claim validation failed: ${error.claim} (${error.reason})`
      })
    }
  }

  return error instanceof Error ? getErrorDetails(error) : { name: 'Error' }
}

/**
 * Indicates that a signing key could not be retrieved from the JWKS data source.
 */
class SigningKeyRetrievalError extends Error {
  /**
   * @param {unknown} cause the underlying signing key retrieval error
   */
  constructor (cause) {
    super('Unable to retrieve consumer signing key', { cause })
    this.name = 'SigningKeyRetrievalError'
  }
}

/**
 * Handles an unsuccessful access token verification.
 *
 * @param {unknown} error The authentication error.
 * @param {*} request The incoming HTTP request.
 * @returns {AuthenticationResult}
 */
function handleAuthenticationError (error, request) {
  const signingKeyRetrievalFailed = error instanceof SigningKeyRetrievalError
  const errorDetails = getAuthenticationErrorDetails(
    signingKeyRetrievalFailed ? error.cause : error
  )

  const details = {
    error: errorDetails,
    code: DAL_REQUEST_AUTHENTICATION_001,
    traceId: request?.traceId,
    request: { remoteAddress: request?.info?.remoteAddress }
  }

  if (signingKeyRetrievalFailed) {
    logger.error('#DAL - request authentication - Error retrieving signing key', details)
    return authenticationFailure(signingKeyRetrievalFailedReason)
  }

  if (error instanceof errors.JWTExpired) {
    logger.warn('#DAL - request authentication - token expired', details)
    return authenticationFailure(expiredTokenReason)
  }

  logger.error('#DAL - request authentication - Error verifying jwt', details)
  return authenticationFailure(invalidTokenReason)
}

/**
 * Resolves a signing key for the specified Entra access token version.
 *
 * @param {unknown} kid the signing key ID
 * @param {import('./entra.js').EntraTokenVersion} version the access token version
 * @param {*} jwkDatasource the JWKS data source
 */
async function resolveSigningKey (kid, version, jwkDatasource) {
  if (typeof kid !== 'string' || !kid.trim()) {
    throw new errors.JWSInvalid('Missing or invalid signing key ID')
  }

  try {
    return await jwkDatasource.getPublicKey(kid, version)
  } catch (error) {
    if (
      error instanceof errors.JWKSNoMatchingKey ||
      error instanceof errors.JWKSMultipleMatchingKeys
    ) {
      throw error
    }

    throw new SigningKeyRetrievalError(error)
  }
}

/**
 * Verifies an Entra consumer access token against the configured trust information.
 *
 * @param {string} token the consumer access token
 * @param {*} jwkDatasource the JWKS data source
 * @returns {Promise<import('jose').JWTPayload>} the verified access token claims
 */
async function verifyConsumerToken (token, jwkDatasource) {
  const audiences = config.get('oidc.audiences')
  const tenantId = config.get('oidc.tenantId')

  validateAudiences(audiences)
  validateUuid(tenantId)

  const version = getEntraTokenVersion(decodeJwt(token))
  const { payload: verified } = await jwtVerify(
    token,
    ({ kid }) => resolveSigningKey(kid, version, jwkDatasource),
    {
      algorithms: ['RS256'],
      issuer: getEntraIssuer(tenantId, version),
      audience: audiences,
      requiredClaims: ['exp', 'iss', 'aud', 'tid', 'ver']
    }
  )

  validateEntraClaims(verified, tenantId)

  return verified
}

/**
 * Gets the authorised entity info from Authorization header contents in the `request` object.
 *
 * Verifies the supplied access token and resolves the consumer identity against the configured
 * authorised entities.
 *
 * @param {*} request the incoming HTTP request
 * @param {*} jwkDatasource the JWKS keystore for verifying the JWT
 * @returns {Promise<AuthenticationResult>}
 *  whether a token was supplied and verified (`authenticated`), the matching `entityId` from the
 *  token, `authName` for the `@auth` directive (only set for an authorised entity), and
 *  `serviceName` for the audit/metrics identifier. `failureReason` identifies why authentication
 *  was unsuccessful, if applicable.
 */
export async function getAuthorisedEntity (request, jwkDatasource) {
  try {
    const authorization = request?.headers?.authorization
    if (authorization === undefined) {
      return authenticationFailure(missingTokenReason)
    }

    const token =
      typeof authorization === 'string'
        ? /^Bearer +([a-z0-9._~+/-]+=*)$/i.exec(authorization)?.[1]
        : undefined

    if (!token) {
      return authenticationFailure(invalidTokenReason)
    }

    const requestStart = Date.now()
    const verified = await verifyConsumerToken(token, jwkDatasource)
    const requestTimeMs = Date.now() - requestStart

    sendMetric('RequestTime', requestTimeMs, Unit.Milliseconds, {
      code: DAL_REQUEST_AUTHENTICATION_001
    })

    const { authorisationFailureReason, ...entity } = identifyService(verified)
    logger.info('#DAL Request authentication - JWT verified', {
      type: 'http',
      code: DAL_REQUEST_AUTHENTICATION_001,
      traceId: request?.traceId,
      requestTimeMs,
      request: { remoteAddress: request?.info?.remoteAddress },
      tenant: {
        message: JSON.stringify({
          serviceName: entity.serviceName,
          authorisationFailureReason,
          appid: verified.appid,
          aud: verified.aud,
          tid: verified.tid,
          azp: verified.azp,
          iat: Number.isFinite(verified.iat) ? verified.iat : undefined,
          exp: Number.isFinite(verified.exp) ? verified.exp : undefined,
          ver: verified.ver
        })
      }
    })

    return {
      authenticated: true,
      ...entity
    }
  } catch (error) {
    return handleAuthenticationError(error, request)
  }
}

/**
 * Blocks the request unless it contains a verified token for an authorised DAL consumer. Applied
 * when the request context is built, before the query is parsed. Where the GraphQL dashboard is
 * disabled, no part of the schema (fields without `@auth`, introspection, validation errors) is
 * available to unauthorised callers. Where it is enabled, app/graphql/context.js defers the error
 * so that unauthorised callers can still introspect the schema (see
 * app/graphql/plugins/anonymous-introspection.js); anything else is still rejected.
 * Skipped when auth is disabled.
 *
 * @param {AuthenticationResult} [auth] the result of `getAuthorisedEntity`
 * @throws {Unauthorized} if no token was supplied, or it could not be verified
 * @throws {Forbidden} if the token is valid but does not identify an authorised entity
 * @throws {HttpError} if signing key retrieval fails
 */
export function requireAuthorisedEntity (auth) {
  if (config.get('auth.disabled')) {
    return
  }

  if (!auth?.authenticated) {
    if (auth?.failureReason === signingKeyRetrievalFailedReason) {
      throw new HttpError(StatusCodes.SERVICE_UNAVAILABLE)
    }
    const invalidToken = [invalidTokenReason, expiredTokenReason].includes(auth?.failureReason)
    const challenge = invalidToken ? 'Bearer error="invalid_token"' : 'Bearer'
    const options = {
      extensions: {
        http: {
          headers: new Map([['www-authenticate', challenge]])
        }
      }
    }

    switch (auth?.failureReason) {
      case missingTokenReason:
        throw new Unauthorized('Access token required', options)
      case invalidTokenReason:
        throw new Unauthorized('Invalid access token', options)
      case expiredTokenReason:
        throw new Unauthorized('Access token has expired', options)
      default:
        throw new Unauthorized(
          'Authorization failed, a valid authorization token is required',
          options
        )
    }
  }

  if (!auth.authName) {
    throw new Forbidden('Authorization failed, requester is not an authorised DAL consumer')
  }
}

/**
 * Check if the caller is a service account.
 * @param authContext the auth context
 * @returns {boolean} true if the caller is a service account, false otherwise
 */
function isServiceAccount (authContext) {
  return !!authContext?.serviceAccount
}

/**
 * Mutations can't be called by service accounts, queries are permitted by service accounts and
 * non-service accounts.
 */
function isServiceAccountPermitted (schema, typeName) {
  const mutationTypeName = schema.getMutationType()?.name
  const isMutationField = typeName === mutationTypeName

  return !isMutationField
}

/**
 * The `DalConsumer` that makes a field available to any authorised DAL consumer.
 */
const allConsumers = 'ALL_CONSUMERS'

/**
 * Checks that the requester's authorised entity satisfies the given @auth allow-list.
 * An allow-list including `ALL_CONSUMERS` permits any authorised DAL consumer.
 *
 * @param {string} authName the authorisation name from `getAuthorisedEntity`
 * @param {string[]} allowedServices the list of services that can access this data
 * @throws {Unauthorized} if access is not granted
 */
export function checkAuthEntity (authName, allowedServices) {
  if (authName && allowedServices.includes(allConsumers)) {
    return
  }

  if (['ADMIN', ...allowedServices].includes(authName)) {
    return
  }

  throw new Unauthorized(schemaAccessDeniedMessage)
}

/**
 * A field guarded by @auth is usable by a service-account caller according to the following:
 * - if caller has ADMIN membership, always permitted
 * - if this is a mutation - service accounts are NOT permitted, but other consumer accounts are
 * - if this is a query - both service accounts and non-service accounts are permitted
 *
 * @throws {Unauthorized} if access is not granted
 */
export function checkServiceAccountAccess (serviceAccount, serviceAccountPermitted, adminCaller) {
  if (serviceAccount && !serviceAccountPermitted && !adminCaller) {
    throw new Unauthorized('Authorization failed, this field is not available to service accounts')
  }
}

/**
 * Derives the end user's access type from the request-level end-user auth context (see
 * `app/auth/end-user-auth-context.js`): an `email` header identifies an internal (Rural Payments
 * portal) user, an `x-forwarded-authorization` header identifies an external (Defra ID) user.
 *
 * @returns {'INTERNAL'|'EXTERNAL'|undefined}
 */
export function getUserAccessType(authContext) {
  if (authContext?.internalAuthHeader) {
    return 'INTERNAL'
  }
  if (authContext?.externalAuthHeader) {
    return 'EXTERNAL'
  }
  return undefined
}

/**
 * Checks that the requester's end-user access type (internal/external) satisfies the given
 * `@auth` allow-list.
 * Unlike `checkAuthEntity`, ADMIN group membership does not bypass this check - the restriction is
 * on the type of end user, not the calling system.
 * A field with no `userType` restriction, or one including `ALL`, is unaffected.
 *
 * @throws {Unauthorized} if access is not granted
 */
export function checkUserAccess (authContext, allowedAccess) {
  if (!allowedAccess?.length || allowedAccess.includes('ALL')) {
    return
  }
  const userAccessType = getUserAccessType(authContext)
  if (!userAccessType || !allowedAccess.includes(userAccessType)) {
    throw new Unauthorized('Authorization failed, this field is not available to this user type')
  }
}

/**
 * Denies access to a root field that has no `@auth` directive.
 *
 * @throws {Unauthorized} always
 */
function denyUnguardedField () {
  throw new Unauthorized(schemaAccessDeniedMessage)
}

/**
 * Transforms the GraphQL schema description to enforce the `@auth` directive behaviour on fields.
 *
 * Access is denied by default: a root field (on `Query`, `Mutation` or `Subscription`) without an
 * `@auth` directive is not available to any caller (ADMIN
 * included). All other fields can only be reached through a root field, so are protected by the
 * `@auth` of at least one of their parents, as well as any `@auth` of their own.
 * Use `@auth(consumers: [ALL_CONSUMERS])` to make a field available to any authorised DAL consumer.
 *
 * @param {*} schema the GraphQL schema
 * @returns the compiled/codified/runnable equivalent of the behaviour described in the schema
 */
export function authDirectiveTransformer (schema) {
  const directiveName = 'auth'
  const rootTypeNames = new Set(
    [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
      .filter(Boolean)
      .map(({ name }) => name)
  )
  return mapSchema(schema, {
    [MapperKind.OBJECT_FIELD] (fieldConfig, fieldName, typeName) {
      const authDirective = getDirective(schema, fieldConfig, directiveName)?.[0]

      const { resolve = defaultFieldResolver } = fieldConfig

      if (!authDirective) {
        if (rootTypeNames.has(typeName)) {
          fieldConfig.resolve = denyUnguardedField
          logger.warn(
            `@auth directive not found for root field ${typeName}.${fieldName}, access denied`
          )
        }
        return fieldConfig
      }

      fieldConfig.resolve = function (source, args, context, info) {
        checkAuthEntity(context.auth.authName, authDirective.consumers)
        checkServiceAccountAccess(
          isServiceAccount(context.authContext),
          isServiceAccountPermitted(schema, typeName),
          context.auth.authName === 'ADMIN'
        )
        checkUserAccess(context.authContext, authDirective.userType)
        return resolve(source, args, context, info)
      }
      return fieldConfig
    }
  })
}
