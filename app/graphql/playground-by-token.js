import { HeaderMap } from '@apollo/server'
import { getAuthorisedEntity } from '../auth/authenticate.js'
import { config } from '../config.js'
import { JWKS } from '../data-sources/JWKS.js'
import { getPlaygroundApolloServer, playgroundConsumers, playgroundContext } from './playground.js'

export const playgroundByTokenPath = '/graphql-playground-by-token'

/**
 * Header that picks the consumer to simulate where auth is disabled (local dev), since there is
 * no verified token to identify one. Ignored where auth is enabled.
 */
const simulatedConsumerHeader = 'x-playground-consumer'

/**
 * Works out which consumer's filtered schema to serve for this request: the authorised entity
 * identified by the verified `Authorization` token, or (auth disabled only) the
 * `x-playground-consumer` header. `undefined` (no or unrecognised token) gets a schema showing
 * only `ALL_CONSUMERS` fields, so Sandbox still loads.
 */
async function resolvePlaygroundConsumer(request) {
  if (config.get('auth.disabled')) {
    const simulated = request.headers[simulatedConsumerHeader]
    return playgroundConsumers.includes(simulated) ? simulated : undefined
  }

  const { authName } = await getAuthorisedEntity(request, new JWKS())
  return authName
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
 * A single playground route whose schema is filtered per request by the caller's token, to
 * compare with the per-consumer `/graphql-playground/{consumer}` routes. Query execution is
 * unchanged: the token is verified again when the context is built and @auth is enforced as
 * normal.
 */
async function handler(request, h) {
  const authName = await resolvePlaygroundConsumer(request)
  const apolloServer = await getPlaygroundApolloServer(authName)

  const { body, headers, status } = await apolloServer.executeHTTPGraphQLRequest({
    httpGraphQLRequest: {
      method: request.method.toUpperCase(),
      headers: toHeaderMap(request.headers),
      search: request.url.search,
      body: request.payload
    },
    context: () => playgroundContext({ request }, authName)
  })

  if (body.kind !== 'complete') {
    throw new Error('Incremental delivery not implemented')
  }

  const response = h.response(body.string).code(status ?? 200)
  for (const [key, value] of headers) {
    response.header(key, value)
  }
  // Same path, different schema per token: stop anything caching one caller's view for another
  response.header('vary', 'authorization')
  return response
}

export const playgroundByTokenRoute = {
  method: ['GET', 'POST'],
  path: playgroundByTokenPath,
  handler
}
