import hapiApollo from '@as-integrations/hapi'
import tls from 'node:tls'

import { secureContext } from '@defra/hapi-secure-context'

import { mappedDefraIdHapiPlugin } from './auth/mapped-defra-id.js'
import { config, dummyCrnToSbiMapping } from './config.js'
import { context } from './graphql/context.js'
import { getPlaygroundApolloServer } from './graphql/playground.js'
import { playgroundByTokenPath, playgroundByTokenRoute } from './graphql/playground-by-token.js'
import { apolloServer } from './graphql/server.js'
import { DAL_UNHANDLED_ERROR_001 } from './logger/codes.js'
import { logger } from './logger/logger.js'
import { mongoClient } from './mongo.js'
import { server } from './server.js'
import { runHealthChecks } from './utils/health/index.js'

const registerPlaygroundRoutes = async () => {
  if (!config.get('graphqlDashboardEnabled')) {
    return
  }

  // Builds the fallback (ALL_CONSUMERS only) schema up front, so a misconfigured schema fails at
  // startup; the per-consumer schemas are built when first requested
  await getPlaygroundApolloServer(undefined)
  server.route(playgroundByTokenRoute)

  server.route({
    method: 'GET',
    path: '/graphql-playground',
    handler: (_request, h) => h.redirect(playgroundByTokenPath)
  })
}

const init = async () => {
  await apolloServer.start()
  await server.register([
    secureContext,
    {
      plugin: hapiApollo.default,
      options: {
        context,
        apolloServer,
        path: '/graphql'
      }
    }
  ])
  // Only enabled in dev/test. Used to map dummy Defra ID CRNs onto actual businesses.
  if (dummyCrnToSbiMapping.size) {
    await server.register(mappedDefraIdHapiPlugin)
  }

  await registerPlaygroundRoutes()

  mongoClient.secureContext = tls.createSecureContext()

  await runHealthChecks()

  await server.start()

  logger.info(`Server running on ${server.info.uri}`)
}

const abort = async () => {
  await Promise.allSettled([mongoClient.close(), server.stop()])
  process.exit(1)
}

process.on('unhandledRejection', async (error) => {
  logger.error('#DAL - unhandled rejection', { error, code: DAL_UNHANDLED_ERROR_001 })
  await abort()
})

process.on('uncaughtException', async (error) => {
  logger.error('#DAL - uncaught exception', { error, code: DAL_UNHANDLED_ERROR_001 })
  await abort()
})

await init()
