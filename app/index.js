import hapiApollo from '@as-integrations/hapi'
import tls from 'node:tls'

import { secureContext } from '@defra/hapi-secure-context'

import { mappedDefraIdHapiPlugin } from './auth/mapped-defra-id.js'
import { config, dummyCrnToSbiMapping } from './config.js'
import { context } from './graphql/context.js'
import {
  getPlaygroundApolloServer,
  playgroundConsumers,
  playgroundContext,
  playgroundUserTypes
} from './graphql/playground.js'
import { playgroundByTokenPath, playgroundByTokenRoute } from './graphql/playground-by-token.js'
import { apolloServer } from './graphql/server.js'
import { DAL_UNHANDLED_ERROR_001 } from './logger/codes.js'
import { logger } from './logger/logger.js'
import { mongoClient } from './mongo.js'
import { server } from './server.js'
import { runHealthChecks } from './utils/health/index.js'

const playgroundConsumerPath = (consumer, userType) =>
  `/graphql-playground/${consumer}${userType ? `/${userType.toLowerCase()}` : ''}`

const registerPlaygroundRoutes = async () => {
  if (!config.get('graphqlDashboardEnabled')) {
    return
  }

  // Per consumer: one route ignoring userType restrictions, plus one per end-user type
  for (const consumer of playgroundConsumers) {
    for (const userType of [undefined, ...playgroundUserTypes]) {
      await server.register({
        plugin: { ...hapiApollo.default, multiple: true },
        options: {
          apolloServer: await getPlaygroundApolloServer(consumer, userType),
          path: playgroundConsumerPath(consumer, userType),
          context: (args) => playgroundContext(args, consumer)
        }
      })
    }
  }

  // Builds the fallback (ALL_CONSUMERS only) schema up front, like the per-consumer ones above
  await getPlaygroundApolloServer(undefined)
  server.route(playgroundByTokenRoute)

  server.route({
    method: 'GET',
    path: '/graphql-playground',
    handler: (_request, h) =>
      h.response(
        '<!doctype html><body><h1>DAL playground</h1><ul>' +
          playgroundConsumers
            .map(
              (consumer) =>
                `<li><a href="${playgroundConsumerPath(consumer)}">${consumer}</a> (` +
                playgroundUserTypes
                  .map((userType) => {
                    const href = playgroundConsumerPath(consumer, userType)
                    return `<a href="${href}">${userType.toLowerCase()}</a>`
                  })
                  .join(' | ') +
                ')</li>'
            )
            .join('') +
          `</ul><p><a href="${playgroundByTokenPath}">Filtered by Authorization token</a>` +
          ' - set the header in Sandbox connection settings, plus <code>email</code> (internal)' +
          ' or <code>x-forwarded-authorization</code> (external) to filter by user type</p></body>'
      )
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
