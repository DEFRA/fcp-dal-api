import hapi from '@hapi/hapi'

import { Unit } from 'aws-embedded-metrics'
import { v4 as uuidv4 } from 'uuid'
import { config } from './config.js'
import { DAL_APPLICATION_REQUEST_001, DAL_APPLICATION_RESPONSE_001 } from './logger/codes.js'
import { logger } from './logger/logger.js'
import { sendMetric } from './logger/sendMetric.js'
import { healthRoute } from './routes/health.js'

export const server = hapi.server({
  port: config.get('port')
})

server.ext('onPreStart', () => {
  server.listener.setTimeout(config.get('requestTimeoutMs'))
})

server.route([healthRoute])

const SERVICE_VERSION_HEADER_NAME = 'x-dal-service-version'

server.ext({
  type: 'onPreResponse',
  method: function (request, h) {
    const response = request.response

    if (response.isBoom) {
      response.output.headers[SERVICE_VERSION_HEADER_NAME] = config.get('serviceVersion')
    } else {
      response.header(SERVICE_VERSION_HEADER_NAME, config.get('serviceVersion'))
    }

    return h.continue
  }
})

server.ext({
  type: 'onRequest',
  method: function (request, h) {
    // CDP always sets x-cdp-request-id; fall back to a uuid so downstream consumers (audit
    // correlationid, Hitachi correlationId) always have a value outside CDP
    request.traceId = request.headers['x-cdp-request-id'] || uuidv4()

    logger.debug('FCP - Access log', {
      request: {
        id: request.traceId,
        method: request.method.toUpperCase(),
        path: request.path,
        url: `${server.info.uri}${request.path}`,
        params: request.params,
        payload: request.payload,
        body: request.body,
        headers: request.headers,
        remoteAddress: request.info.remoteAddress
      },
      code: DAL_APPLICATION_REQUEST_001,
      traceId: request.traceId
    })

    return h.continue
  }
})

// tenant.id identifies the calling service, tenant.message identifies the service account (from
// the service-account header) and/or the domain of the email header the request was made on behalf
// of. Only the domain of the email is logged, as the full address identifies an end user.
const getEmailDomain = (email) => {
  const atIndex = email?.lastIndexOf('@') ?? -1
  return atIndex === -1 ? undefined : email.slice(atIndex + 1) || undefined
}

const buildAccessLogTenant = (request) => {
  const emailDomain = getEmailDomain(request.headers?.email)
  const serviceAccount = request.headers?.['service-account']
  const tenant = {
    ...(request.requestingService && { id: request.requestingService }),
    ...((emailDomain || serviceAccount) && {
      message: JSON.stringify({ emailDomain, serviceAccount })
    })
  }
  return Object.keys(tenant).length ? { tenant } : {}
}

// Logs which graphql operation was run (its type and the operations of this API it called, e.g.
// 'business, customer') and, when the request had errors, their codes: a graphql request can fail
// and still answer with a 200, so the status code alone does not show that it went wrong. These
// values are left on the request by the accessLogPlugin. The operation is missing when the query
// failed to parse or validate.
const buildAccessLogGraphql = (request) => {
  const graphql = {
    ...(request.graphqlOperation?.type && { operationType: request.graphqlOperation.type }),
    ...(request.graphqlOperation?.operations && {
      operations: request.graphqlOperation.operations
    }),
    ...(request.graphqlErrorCodes?.length && {
      reason: `graphql errors: ${request.graphqlErrorCodes.join(', ')}`
    })
  }
  return Object.keys(graphql).length ? { graphql } : {}
}

server.events.on('response', function (request) {
  // @hapi/hapi leaves request.info.responded at its initial value of 0 when the
  // response is never fully written (e.g. the client disconnects mid-response).
  // This produces a negative duration in the logs
  const requestTimeMs =
    request.info.responded === 0 ? null : request.info.responded - request.info.received

  if (request.path !== healthRoute.path) {
    // Only send metrics and logs for non-health check paths
    if (requestTimeMs !== null) {
      void sendMetric('RequestTime', requestTimeMs, Unit.Milliseconds, {
        code: DAL_APPLICATION_REQUEST_001
      })
    }

    logger.info('FCP - Access log', {
      type: 'http',
      code: DAL_APPLICATION_REQUEST_001,
      traceId: request.traceId,
      requestTimeMs,
      request: {
        id: request.traceId,
        method: request.method.toUpperCase(),
        url: `${server.info.uri}${request.path}`,
        params: request.params,
        payload: request.payload,
        body: request.body,
        headers: request.headers,
        remoteAddress: request.info.remoteAddress
      },
      response: {
        statusCode: request.response.statusCode
      },
      ...buildAccessLogGraphql(request),
      ...buildAccessLogTenant(request)
    })
  }

  logger.debug('FCP - Response log', {
    response: {
      statusCode: request.response.statusCode,
      headers: request.response.headers,
      body: request.response.source
    },
    requestTimeMs,
    traceId: request.traceId,
    code: DAL_APPLICATION_RESPONSE_001
  })
})
