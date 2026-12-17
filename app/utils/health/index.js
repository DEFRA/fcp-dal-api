import { logger } from '../../logger/logger.js'
import { healthCheck as audit } from './audit.js'
import { runStartupProbes } from './deep.js'
import { healthCheck as defraId } from './defra-id.js'
import { healthCheck as hitachi } from './hitachi.js'
import { healthCheck as jwks } from './jwks.js'
import { healthCheck as metrics } from './metrics.js'
import { healthCheck as mongo } from './mongo.js'
import { healthCheck as ruralPayments } from './rural-payments.js'

// runStartupProbes only logs failures, so it never stops the service starting
const healthChecks = [
  mongo,
  jwks,
  defraId,
  ruralPayments,
  hitachi,
  audit,
  metrics,
  runStartupProbes
]

/**
 * Runs all registered health checks.
 *
 * If a check fails, then it should log the failure at error-level and terminate the process
 */
export const runHealthChecks = async () => {
  try {
    await Promise.all(healthChecks.map((check) => check()))
  } catch (err) {
    logger.error('#DAL - unrecoverable healthcheck error, shutting down...', err)
    process.exit(1)
  }
}
