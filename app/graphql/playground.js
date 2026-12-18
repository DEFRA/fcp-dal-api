import { HeaderMap } from '@apollo/server'
import { getUserAccessType } from '../auth/authenticate.js'
import { config } from '../config.js'
import { context } from './context.js'
import { createFilteredSchema } from './schema.js'
import { createApolloServer } from './server.js'

/**
 * Header that picks the consumer to simulate where auth is disabled (local dev), since there is
 * no verified token to identify one. Ignored where auth is enabled.
 */
const simulatedConsumerHeader = 'x-playground-consumer'

/**
 * Authorised entity names (`authName`, as used by `@auth(consumers: [...])`) the playground can
 * show a filtered schema for. Where auth is disabled, a simulated consumer must be one of these.
 */
const playgroundConsumers = new Set(
  Object.values(config.get('auth.entities')).map(({ authName }) => authName)
)

const apolloServerCache = new Map()

/**
 * Lazily builds (and caches) an ApolloServer whose schema only exposes fields visible to the
 * given consumer and, if given, end-user type (`INTERNAL`/`EXTERNAL`; omitted, `userType`
 * restrictions are ignored), for the playground. Real @auth enforcement is unaffected - this is
 * purely about what's visible in the Docs/introspection panel.
 */
export async function getPlaygroundApolloServer(authName, userType) {
  const cacheKey = `${authName}|${userType}`
  if (!apolloServerCache.has(cacheKey)) {
    // Same plugins and settings as /graphql, so playground queries behave the same
    const apolloServer = createApolloServer(await createFilteredSchema(authName, userType))
    await apolloServer.start()
    apolloServerCache.set(cacheKey, apolloServer)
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
 * - user type: from the same end-user headers @auth(userType) checks at execution, so `email`
 *   gives `INTERNAL` and `x-forwarded-authorization` gives `EXTERNAL`. With neither, `userType`
 *   restrictions are ignored.
 *
 * If the context can't be built (for example, an undecodable Defra ID token), the error is
 * returned rather than thrown, so that it can be raised inside Apollo and get its usual response.
 * `context()` has already logged and audited it.
 *
 * @returns {Promise<{ authName?: string, userType?: string, ctx?: object, error?: Error }>}
 */
async function identifyCaller(request) {
  let ctx
  try {
    ctx = await context({ request })
  } catch (error) {
    return { error }
  }

  const userType = getUserAccessType(ctx.authContext)

  if (!config.get('auth.disabled')) {
    return { authName: ctx.auth.authName, userType, ctx }
  }

  const simulated = request.headers[simulatedConsumerHeader]
  const authName = playgroundConsumers.has(simulated) ? simulated : undefined
  return {
    authName,
    userType,
    ctx: { ...ctx, auth: { ...ctx.auth, authenticated: true, authName } }
  }
}

function toHeaderMap(headers) {
  const headerMap = new HeaderMap()
  for (const [key, value] of Object.entries(headers)) {
    if (value !== undefined) {
      headerMap.set(key, Array.isArray(value) ? value.join(', ') : value)
    }
  }
  return headerMap
}

/**
 * The playground route: its schema is filtered per request by the caller's token and end-user
 * header, so it shows what that caller can use. Queries run with the same context, so @auth is
 * enforced as normal.
 */
async function handler(request, h) {
  const { authName, userType, ctx, error } = await identifyCaller(request)
  const apolloServer = await getPlaygroundApolloServer(authName, userType)

  const { body, headers, status } = await apolloServer.executeHTTPGraphQLRequest({
    httpGraphQLRequest: {
      method: request.method.toUpperCase(),
      headers: toHeaderMap(request.headers),
      search: request.url.search,
      body: request.payload
    },
    context: async () => {
      if (error) throw error
      return ctx
    }
  })

  if (body.kind !== 'complete') {
    throw new Error('Incremental delivery not implemented')
  }

  const response = h.response(body.string).code(status ?? 200)
  for (const [key, value] of headers) {
    response.header(key, value)
  }
  // Same path, different schema per token and user: stop anything caching one caller's view for
  // another
  response.header('vary', 'authorization, email, x-forwarded-authorization')
  return response
}

export const playgroundRoute = {
  method: ['GET', 'POST'],
  path: '/graphql-playground',
  handler
}
