import { ApolloServer } from '@apollo/server'
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled'
import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default'
import { mappedDefraIdApolloPlugin } from '../auth/mapped-defra-id.js'
import { config, dummyCrnToSbiMapping } from '../config.js'
import { formatError } from './formatError.js'
import { createSchema } from './schema.js'
import { anonymousIntrospectionPlugin } from './plugins/anonymous-introspection.js'
import { auditPlugin } from './plugins/audit.js'
import { accessLogPlugin } from './plugins/access-log.js'
import { errorLoggingPlugin } from './plugins/error-logging.js'

export const schema = await createSchema()

export const enableApolloLandingPage = () => {
  if (config.get('graphqlDashboardEnabled')) {
    return ApolloServerPluginLandingPageLocalDefault()
  }

  return ApolloServerPluginLandingPageDisabled()
}

/**
 * Creates an ApolloServer for the given schema with the DAL's standard plugins and settings. Used
 * for `/graphql` and for the playground's filtered schemas, so that queries behave the same in
 * both.
 *
 * @param {import('graphql').GraphQLSchema} schema
 * @param {object} [options] extra ApolloServer options, such as cache settings
 */
export const createApolloServer = (schema, options = {}) =>
  new ApolloServer({
    ...options,
    schema,
    plugins: [
      enableApolloLandingPage(),
      anonymousIntrospectionPlugin(),
      auditPlugin(),
      errorLoggingPlugin(),
      accessLogPlugin(),
      // Only enabled in dev/test. Used to map dummy Defra ID CRNs onto actual businesses.
      ...(dummyCrnToSbiMapping.size ? [mappedDefraIdApolloPlugin()] : [])
    ],
    introspection: config.get('graphqlDashboardEnabled'),
    formatError
  })

export const apolloServer = createApolloServer(schema)
