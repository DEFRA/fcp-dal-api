import { config } from '../../config.js'
import { DAL_HEALTH_CHECK_001 } from '../../logger/codes.js'
import { logger } from '../../logger/logger.js'
import { DeepHealthProbeError, runDeclarativeProbe } from './declarative-probe.js'
import { healthCheck as defraId } from './defra-id.js'
import { healthCheck as hitachi } from './hitachi.js'
import { healthCheck as jwks } from './jwks.js'
import { pingHealthCheck as mongo } from './mongo.js'
import { externalHealthCheck, internalHealthCheck } from './rural-payments.js'

/**
 * The checks that can be listed by name in `health.deep.probes`. These are the start-up checks
 * (except Mongo, which only pings the existing connection). The audit and metrics checks are left
 * out because they publish events.
 */
const builtInProbes = {
  mongo,
  jwks,
  'defra-id': defraId,
  'rp-internal': internalHealthCheck,
  'rp-external': externalHealthCheck,
  hitachi
}

const runProbe = async (probe) => {
  const name = typeof probe === 'string' ? probe : probe.name
  const start = Date.now()
  try {
    const outcome =
      typeof probe === 'string' ? await builtInProbes[probe]() : await runDeclarativeProbe(probe)
    return {
      name,
      status: 'pass',
      ...(outcome?.httpStatus && { httpStatus: outcome.httpStatus }),
      latencyMs: Date.now() - start
    }
  } catch (error) {
    const latencyMs = Date.now() - start
    // The error isn't logged here: a failed upstream call has already been logged by its data
    // source or built-in check, and the summary log gives every failure's reason. Only the reason
    // and status are kept, as error messages can include upstream URLs
    const httpStatus = error?.httpStatus ?? error?.extensions?.http?.status
    return {
      name,
      status: 'fail',
      reason: error instanceof DeepHealthProbeError ? error.reason : 'error',
      ...(httpStatus && { httpStatus }),
      latencyMs
    }
  }
}

/**
 * Describes a probe's result for the summary log, e.g. `mongo ok 6ms` or
 * `party-notes fail 33ms (unexpected-status 403)`. A pass is logged as `ok`, because the CDP log
 * pipeline masks the value after the word `pass` as if it were a password.
 */
const describeResult = ({ name, status, latencyMs, reason, httpStatus }) => {
  if (status === 'pass') {
    return `${name} ok ${latencyMs}ms`
  }
  return `${name} fail ${latencyMs}ms (${[reason, httpStatus].filter(Boolean).join(' ')})`
}

/**
 * Runs probes in parallel and logs one summary line, with each probe's result and how long it
 * took, and the reason for any failure. It is logged at error level when any probe fails. The
 * probe name goes in the message, because the log formatter drops fields it doesn't recognise.
 *
 * @param {Array<string|object>} probes built-in probe names and declarative probes
 * @param {string} label how the summary log names the run
 */
const runProbes = async (probes, label) => {
  const checkedAt = new Date()

  // runProbe never rejects, so every probe reports a result
  const results = await Promise.all(probes.map((probe) => runProbe(probe)))
  const status = results.every((result) => result.status === 'pass') ? 'pass' : 'fail'

  const nextAllowedAt = new Date(
    checkedAt.getTime() + config.get('health.deep.minIntervalSeconds') * 1000
  )

  const summary = results.map(describeResult).join(', ')
  if (status === 'pass') {
    logger.info(`${label} passed: ${summary}`, { code: DAL_HEALTH_CHECK_001 })
  } else {
    logger.error(`${label} failed: ${summary}`, { code: DAL_HEALTH_CHECK_001 })
  }

  return {
    status,
    checkedAt: checkedAt.toISOString(),
    nextAllowedAt: nextAllowedAt.toISOString(),
    probes: results
  }
}

let lastResult = null
let inFlight = null

/**
 * Runs the configured deep health check probes, at most once every
 * `health.deep.minIntervalSeconds`. This is a per-instance throttle, so multiple instances
 * throttle independently. Calls in between get the last result, marked `cached: true`, and calls
 * made while a run is in progress share that run.
 *
 * @returns {Promise<{ status: 'pass'|'fail', cached: boolean, checkedAt: string,
 *   nextAllowedAt: string, probes: object[] }>}
 */
export const runDeepHealthCheck = async () => {
  if (inFlight) {
    return inFlight
  }

  if (lastResult && Date.now() < Date.parse(lastResult.nextAllowedAt)) {
    return { ...lastResult, cached: true }
  }

  inFlight = runProbes(config.get('health.deep.probes'), 'Deep health check')
    .then((result) => {
      lastResult = result
      return { ...result, cached: false }
    })
    .finally(() => {
      inFlight = null
    })

  return inFlight
}

/**
 * Runs the configured declarative probes once at startup, when the deep health check is enabled,
 * so a missing route or an unavailable endpoint shows up in the deploy logs. Failures are only
 * logged: these probes check single endpoints, and one of them being unavailable shouldn't stop
 * the whole service starting. The built-in probes are left out because the startup health checks
 * already cover them.
 *
 * This doesn't count as a deep health check run, so it doesn't affect the throttle.
 *
 * @returns {Promise<void>} never rejects
 */
export const runStartupProbes = async () => {
  if (!config.get('health.deep.enabled')) {
    return
  }

  const declarativeProbes = config
    .get('health.deep.probes')
    .filter((probe) => typeof probe !== 'string')
  if (declarativeProbes.length) {
    await runProbes(declarativeProbes, 'Startup deep health check')
  }
}

// Used by tests
export const resetDeepHealthCheck = () => {
  lastResult = null
  inFlight = null
}
