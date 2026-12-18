import { config } from '../config.js'
import { context } from './context.js'
import { createSchemaForConsumer } from './schema.js'
import { createApolloServer } from './server.js'

/**
 * Authorised entity names (`authName`, as used by `@auth(consumers: [...])`) the playground can
 * show a filtered schema for. Where auth is disabled, a simulated consumer must be one of these.
 */
export const playgroundConsumers = Object.values(config.get('auth.entities')).map(
  ({ authName }) => authName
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
    const apolloServer = createApolloServer(await createSchemaForConsumer(authName, userType))
    await apolloServer.start()
    apolloServerCache.set(cacheKey, apolloServer)
  }
  return apolloServerCache.get(cacheKey)
}

/**
 * Builds request context for the playground route. The caller's real token is still verified and
 * used for query execution; only where auth is disabled (local dev) is the given consumer
 * simulated, so query execution behaves consistently with what the filtered schema shows.
 */
export async function playgroundContext({ request }, authName) {
  const ctx = await context({ request })

  if (!config.get('auth.disabled')) {
    return ctx
  }

  return {
    ...ctx,
    auth: { ...ctx.auth, authenticated: true, authName }
  }
}
