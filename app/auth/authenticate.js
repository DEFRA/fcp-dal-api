import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'
import { Unit } from 'aws-embedded-metrics'
import { defaultFieldResolver } from 'graphql'
import { decodeProtectedHeader, errors, jwtVerify } from 'jose'
import { authorisedEntities, config } from '../config.js'
import { Forbidden, Unauthorized } from '../errors/graphql.js'
import { DAL_REQUEST_AUTHENTICATION_001 } from '../logger/codes.js'
import { logger } from '../logger/logger.js'
import { sendMetric } from '../logger/sendMetric.js'
import { getErrorDetails } from '../logger/utils.js'

const unauthedAppid = config.get('auth.disabled')
  ? 'auth-disabled-no-entityId'
  : 'no-entityId--no-auth-provided'
const unknownService = 'unknown-unauthorised-service'
const missingTokenReason = 'missing-token'
const invalidTokenReason = 'invalid-token'
const expiredTokenReason = 'expired-token'
const schemaAccessDeniedMessage =
  'Authorization failed, requester is not able to access this part of the schema'

/**
 * @typedef {object} AuthenticationResult
 * @property {boolean} authenticated Whether the supplied token was successfully verified.
 * @property {string} entityId The matched entity ID or an identifier for an unsuccessful match.
 * @property {string} [authName] The authorised entity name used by the `@auth` directive.
 * @property {string} serviceName The service identifier used for auditing and metrics.
 * @property {typeof missingTokenReason|typeof invalidTokenReason|typeof expiredTokenReason}
 *  [failureReason] The reason authentication was unsuccessful, if applicable.
 */

const identifyService = (appid, groups) => {
  const entityFromAppId = authorisedEntities[appid]
  if (entityFromAppId) {
    return entityFromAppId
  }

  const entityMatchingGroup =
    Array.isArray(groups) &&
    groups.length &&
    Object.keys(authorisedEntities).find((allowedId) => groups.includes(allowedId))
  if (entityMatchingGroup) {
    return authorisedEntities[entityMatchingGroup]
  }

  return { entityId: 'no-entityId--no-approved-app-or-groups', serviceName: unknownService }
}

/**
 * Extracts authentication error diagnostics without exposing sensitive information that may be
 * contained in JOSE exceptions.
 *
 * @param {unknown} error
 * @returns {import('../logger/winstonFormatters.js').LogError}
 */
function getAuthenticationErrorDetails(error) {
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
 * Gets the authorised entity info from Authorization header contents in the `request` object.
 * Matches the `appid` (or `azp`), then `groups` claims from the JWT against the authorised
 * entities from the config (in that order, until the first matching ID) - otherwise the request
 * is considered unauthorised (and the `entityId` and `serviceName` are set accordingly).
 *
 * @param {*} request the incoming HTTP request
 * @param {*} jwkDatasource the JWKS keystore for verifying the JWT
 * @returns {Promise<AuthenticationResult>}
 *  whether a token was supplied and verified (`authenticated`), the matching `entityId` from the
 *  token, `authName` for the `@auth` directive (only set for an authorised entity), and
 *  `serviceName` for the audit/metrics identifier. `failureReason` identifies why authentication
 *  was unsuccessful, if applicable.
 */
export async function getAuthorisedEntity(request, jwkDatasource) {
  try {
    const token = request?.headers?.authorization?.split(' ')[1]
    if (!token) {
      return {
        authenticated: false,
        failureReason: missingTokenReason,
        entityId: unauthedAppid,
        serviceName: unknownService
      }
    }

    const decodedToken = decodeProtectedHeader(token)
    const requestStart = Date.now()
    const signingKey = await jwkDatasource.getPublicKey(decodedToken.kid)
    const { payload: verified } = await jwtVerify(token, signingKey, { algorithms: ['RS256'] })
    const requestTimeMs = Date.now() - requestStart
    void sendMetric('RequestTime', requestTimeMs, Unit.Milliseconds, {
      code: DAL_REQUEST_AUTHENTICATION_001
    })

    const entity = identifyService(verified.appid ?? verified.azp, verified.groups)
    logger.info('#DAL Request authentication - JWT verified', {
      type: 'http',
      code: DAL_REQUEST_AUTHENTICATION_001,
      traceId: request?.traceId,
      requestTimeMs,
      request: { remoteAddress: request?.info?.remoteAddress },
      tenant: {
        message: JSON.stringify({
          serviceName: entity.serviceName,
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
    const errorDetails = getAuthenticationErrorDetails(error)
    const tokenExpired = error instanceof errors.JWTExpired

    if (tokenExpired) {
      logger.warn('#DAL - request authentication - token expired', {
        error: errorDetails,
        code: DAL_REQUEST_AUTHENTICATION_001,
        traceId: request?.traceId,
        request: { remoteAddress: request?.info?.remoteAddress }
      })
    } else {
      logger.error('#DAL - request authentication - Error verifying jwt', {
        error: errorDetails,
        code: DAL_REQUEST_AUTHENTICATION_001,
        traceId: request?.traceId,
        request: { remoteAddress: request?.info?.remoteAddress }
      })
    }
    return {
      authenticated: false,
      failureReason: tokenExpired ? expiredTokenReason : invalidTokenReason,
      entityId: 'no-entityId--token-verification-failed',
      serviceName: unknownService
    }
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
 */
export function requireAuthorisedEntity(auth) {
  if (config.get('auth.disabled')) {
    return
  }

  if (!auth?.authenticated) {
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
function isServiceAccount(authContext) {
  return !!authContext?.serviceAccount
}

/**
 * Mutations can't be called by service accounts, queries are permitted by service accounts and
 * non-service accounts.
 */
function isServiceAccountPermitted(schema, typeName) {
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
export function checkAuthEntity(authName, allowedServices) {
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
export function checkServiceAccountAccess(serviceAccount, serviceAccountPermitted, adminCaller) {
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
function getUserAccessType(authContext) {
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
export function checkUserAccess(authContext, allowedAccess) {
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
export function denyUnguardedField() {
  throw new Unauthorized(schemaAccessDeniedMessage)
}

/**
 * Transforms the GraphQL schema description to enforce the `@auth` directive behaviour on types
 * and fields.
 *
 * Access is denied by default: a root field (on `Query`, `Mutation` or `Subscription`) without an
 * `@auth` directive, on either the field or its type, is not available to any caller (ADMIN
 * included). All other fields can only be reached through a root field, so are protected by the
 * `@auth` of at least one of their parents, as well as any `@auth` of their own.
 * Use `@auth(consumers: [ALL_CONSUMERS])` to make a field available to any authorised DAL consumer.
 *
 * @param {*} schema the GraphQL schema
 * @returns the compiled/codified/runnable equivalent of the behaviour described in the schema
 */
export function authDirectiveTransformer(schema) {
  const typeDirectiveArgumentMaps = {}
  const directiveName = 'auth'
  const rootTypeNames = new Set(
    [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
      .filter(Boolean)
      .map(({ name }) => name)
  )
  return mapSchema(schema, {
    [MapperKind.TYPE](type) {
      const authDirective = getDirective(schema, type, directiveName)?.[0]
      if (authDirective) {
        typeDirectiveArgumentMaps[type.name] = authDirective
      }
      return undefined
    },
    [MapperKind.OBJECT_FIELD](fieldConfig, fieldName, typeName) {
      const authDirective =
        getDirective(schema, fieldConfig, directiveName)?.[0] ?? typeDirectiveArgumentMaps[typeName]

      const { resolve = defaultFieldResolver } = fieldConfig

      if (!authDirective) {
        if (rootTypeNames.has(typeName)) {
          fieldConfig.resolve = denyUnguardedField
          logger.info(
            `@auth directive not found for root field ${typeName}.${fieldName}, access denied`
          )
          throw new Error('test')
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
