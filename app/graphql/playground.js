import { HeaderMap } from '@apollo/server'
import { getOperationAST, parse } from 'graphql'
import StatusCodes from 'http-status-codes'
import { getUserAccessType, isServiceAccount } from '../auth/authenticate.js'
import { config } from '../config.js'
import { context } from './context.js'
import { SERVICE_ACCOUNT } from './directives/authVisibilityFilter.js'
import { fragmentsByName, rootFieldNodes } from './operation-fields.js'
import { INTROSPECTION_ROOT_FIELDS } from './plugins/anonymous-introspection.js'
import { createFilteredSchema } from './schema.js'
import { createApolloServer, apolloServer as fullApolloServer } from './server.js'

/**
 * Header that picks the consumer to simulate where auth is disabled (local dev), since there is
 * no verified token to identify one. Ignored where auth is enabled.
 */
const simulatedConsumerHeader = 'x-playground-consumer'
// Headers, besides authorization, that decide which schema the caller sees
const callerHeaders = [
  'email',
  'service-account',
  'x-forwarded-authorization',
  simulatedConsumerHeader
]

/**
 * Authorised entity names (`authName`, as used by `@auth(consumers: [...])`) the playground can
 * show a filtered schema for. Where auth is disabled, a simulated consumer must be one of these.
 */
const playgroundConsumers = new Set(
  Object.values(config.get('auth.entities')).map(({ authName }) => authName)
)

const apolloServerCache = new Map()

/**
 * Settings that would add up with a server per view, so are turned off here:
 * - Apollo gives every server its own persisted query and parsed document caches, of up to 30MB
 *   each, which could use up the container's memory.
 * - Every server also adds its own SIGINT and SIGTERM listeners to stop itself. These servers have
 *   nothing to clean up, and the /graphql server still handles the signals.
 */
const playgroundServerOptions = {
  persistedQueries: false,
  documentStore: null,
  stopOnTerminationSignals: false
}

async function startApolloServer (authName, callerType) {
  // Same plugins and settings as /graphql, apart from the options above
  const apolloServer = createApolloServer(
    await createFilteredSchema(authName, callerType),
    playgroundServerOptions
  )
  await apolloServer.start()
  return apolloServer
}

/**
 * Lazily builds (and caches) an ApolloServer whose schema only exposes fields visible to the
 * given consumer and, if given, caller type (`INTERNAL`/`EXTERNAL`/`SERVICE_ACCOUNT`; omitted,
 * `userType` restrictions are ignored), for the playground. Real @auth enforcement is unaffected -
 * this is purely about what's visible in the Docs/introspection panel.
 */
export function getPlaygroundApolloServer (authName, callerType) {
  const cacheKey = `${authName}|${callerType}`
  if (!apolloServerCache.has(cacheKey)) {
    // Cache the promise, not the server, so that concurrent first requests share one build
    const pending = startApolloServer(authName, callerType).catch((error) => {
      // Don't cache a failure: let the next request try again
      apolloServerCache.delete(cacheKey)
      throw error
    })
    apolloServerCache.set(cacheKey, pending)
  }
  return apolloServerCache.get(cacheKey)
}

/**
 * Identifies the caller, building the request context in exactly the same way as /graphql
 * (`context()` verifies the token and reads the end-user headers), and works out which filtered
 * schema to serve from it:
 * - consumer: the authorised entity for the verified token, or, where auth is disabled (local
 *   dev), the consumer named by the `x-playground-consumer` header, which the context then
 *   simulates. `undefined` (no or unrecognised token) gets a schema showing only `ALL_CONSUMERS`
 *   fields, so Sandbox still loads.
 * - caller type: from the same end-user headers @auth checks at execution, so `email` gives
 *   `INTERNAL`, `x-forwarded-authorization` gives `EXTERNAL` and `service-account` gives
 *   `SERVICE_ACCOUNT`. With none of them, `userType` restrictions are ignored.
 *
 * If the context can't be built (for example, an undecodable Defra ID token), the error is
 * returned rather than thrown, so that it can be raised inside Apollo and get its usual response.
 * `context()` has already logged and audited it.
 *
 * @returns {Promise<{ authName?: string, callerType?: string, ctx?: object, error?: Error }>}
 */
async function identifyCaller (request) {
  let ctx
  try {
    ctx = await context({ request })
  } catch (error) {
    return { error }
  }

  const callerType = isServiceAccount(ctx.authContext)
    ? SERVICE_ACCOUNT
    : getUserAccessType(ctx.authContext)

  if (!config.get('auth.disabled')) {
    return { authName: ctx.auth.authName, callerType, ctx }
  }

  const simulated = request.headers[simulatedConsumerHeader]
  const authName = playgroundConsumers.has(simulated) ? simulated : undefined
  return {
    authName,
    callerType,
    ctx: { ...ctx, auth: { ...ctx.auth, authenticated: true, authName } }
  }
}

/**
 * Whether the operation to run only selects introspection root fields. Anything that can't be
 * parsed or resolved counts as not introspection, so that the full server reports the error.
 */
function isIntrospectionOnly (request) {
  const { query, operationName } =
    (request.method === 'get' ? request.query : request.payload) ?? {}
  try {
    const document = parse(query)
    const operation = getOperationAST(document, operationName)
    return rootFieldNodes(operation.selectionSet, fragmentsByName(document)).every((field) =>
      INTROSPECTION_ROOT_FIELDS.has(field.name.value)
    )
  } catch {
    return false
  }
}

function toHeaderMap (headers) {
  const headerMap = new HeaderMap()
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      headerMap.set(key, Array.isArray(value) ? value.join(', ') : value)
    }
  }
  return headerMap
}

/**
 * The playground route: introspection is filtered per request by the caller's token and end-user
 * header, so it shows what that caller can use. Other queries run against the full schema with the
 * same context, so they behave as on /graphql: @auth is enforced, and its errors returned, unless
 * auth is disabled.
 */
async function handler (request, h) {
  const { authName, callerType, ctx, error } = await identifyCaller(request)
  const apolloServer = isIntrospectionOnly(request)
    ? await getPlaygroundApolloServer(authName, callerType)
    : fullApolloServer

  const { body, headers, status } = await apolloServer.executeHTTPGraphQLRequest({
    httpGraphQLRequest: {
      method: request.method.toUpperCase(),
      headers: toHeaderMap(request.headers),
      search: request.url.search,
      body: request.payload
    },
    context: async () => {
      if (error) {
        throw error
      }
      return ctx
    }
  })

  if (body.kind !== 'complete') {
    throw new Error('Incremental delivery not implemented')
  }

  const response = h.response(body.string).code(status ?? StatusCodes.OK)
  for (const [key, value] of headers) {
    response.header(key, value)
  }
  // Same path, different schema per token and user: stop anything caching one caller's view for
  // another
  response.header('vary', ['authorization', ...callerHeaders].join(', '))
  return response
}

export const playgroundRoute = {
  method: ['GET', 'POST'],
  path: '/graphql-playground',
  // As on /graphql, plus the custom headers, which hapi doesn't allow cross-origin by default
  options: { cors: { additionalHeaders: callerHeaders } },
  handler
}
