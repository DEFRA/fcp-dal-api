import { HeaderMap } from '@apollo/server'
import { getAuthorisedEntity, getUserAccessType } from '../auth/authenticate.js'
import { endUserAuthContext } from '../auth/end-user-auth-context.js'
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

/**
 * Works out which end-user type's view to serve, from the same headers @auth(userType) checks at
 * execution: `email` gives `INTERNAL`, `x-forwarded-authorization` gives `EXTERNAL`. With neither
 * (or an invalid combination, which execution rejects anyway) `userType` restrictions are ignored.
 */
function resolvePlaygroundUserType(request) {
  try {
    return getUserAccessType(endUserAuthContext(request))
  } catch {
    return undefined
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
 * A single playground route whose schema is filtered per request by the caller's token and
 * end-user header, to compare with the per-consumer `/graphql-playground/{consumer}` routes.
 * Query execution is unchanged: the token is verified again when the context is built and @auth
 * is enforced as normal.
 */
async function handler(request, h) {
  const authName = await resolvePlaygroundConsumer(request)
  const userType = resolvePlaygroundUserType(request)
  const apolloServer = await getPlaygroundApolloServer(authName, userType)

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
  // Same path, different schema per token and user: stop anything caching one caller's view for
  // another
  response.header('vary', 'authorization, email, x-forwarded-authorization')
  return response
}

export const playgroundByTokenRoute = {
  method: ['GET', 'POST'],
  path: playgroundByTokenPath,
  handler
}
