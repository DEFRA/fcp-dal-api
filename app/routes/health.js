import { StatusCodes } from 'http-status-codes'
import { config } from '../config.js'
import { runDeepHealthCheck } from '../utils/health/deep.js'

export const healthRoute = {
  method: 'GET',
  path: '/health',
  handler: async (request, h) => {
    if (request.query.deep !== 'true') {
      return h.response('ok').code(StatusCodes.OK)
    }

    if (!config.get('health.deep.enabled')) {
      return h.response({ message: 'Deep health check is disabled' }).code(StatusCodes.NOT_FOUND)
    }

    const result = await runDeepHealthCheck()

    return h
      .response(result)
      .code(result.status === 'pass' ? StatusCodes.OK : StatusCodes.SERVICE_UNAVAILABLE)
  }
}
