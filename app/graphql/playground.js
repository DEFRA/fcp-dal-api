import { ApolloServer } from '@apollo/server'
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default'
import { config } from '../config.js'
import { context } from './context.js'
import { formatError } from './formatError.js'
import { accessLogPlugin } from './plugins/access-log.js'
import { anonymousIntrospectionPlugin } from './plugins/anonymous-introspection.js'
import { auditPlugin } from './plugins/audit.js'
import { errorLoggingPlugin } from './plugins/error-logging.js'
import { createSchemaForConsumer } from './schema.js'

/**
 * Authorised entity names (`authName`, as used by `@auth(consumers: [...])`) the playground can
 * preview, one dedicated route/schema per consumer, so a developer can see exactly which fields a
 * given consumer's @auth access would show them.
 */
export const playgroundConsumers = Object.values(config.get('auth.entities')).map(
  ({ authName }) => authName
)

/**
 * End-user types (`@auth(userType: [...])`) the playground can preview alongside a consumer.
 */
export const playgroundUserTypes = ['INTERNAL', 'EXTERNAL']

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
    const schema = await createSchemaForConsumer(authName, userType)
    const apolloServer = new ApolloServer({
      schema,
      plugins: [
        ApolloServerPluginLandingPageLocalDefault(),
        // Same request-level auth handling as /graphql: unauthorised callers may only introspect
        anonymousIntrospectionPlugin(),
        auditPlugin(),
        errorLoggingPlugin(),
        accessLogPlugin()
      ],
      introspection: true,
      formatError
    })
    await apolloServer.start()
    apolloServerCache.set(cacheKey, apolloServer)
  }
  return apolloServerCache.get(cacheKey)
}

/**
 * Builds request context for a playground route. The caller's real token is still verified and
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
