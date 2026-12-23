import {
  parseHealthProbes,
  validateHealthDeepInterval,
  validateHealthProbes
} from '../config-validators.js'
import { BUILT_IN_PROBE_NAMES } from './probe-names.js'

/** The convict formats used by the deep health check settings */
export const healthConfigFormats = {
  healthProbes: {
    validate: validateHealthProbes,
    coerce: parseHealthProbes
  },
  healthDeepInterval: {
    validate: validateHealthDeepInterval,
    coerce: Number
  }
}

/** The `health` section of the config schema (see config.js) */
export const healthConfigSchema = {
  deep: {
    enabled: {
      doc: 'Whether GET /health?deep=true runs the deep health check probes',
      format: Boolean,
      default: false,
      env: 'HEALTH_DEEP_ENABLED'
    },
    probes: {
      doc:
        'JSON array of the probes the deep health check runs. Each entry is either a built-in ' +
        `probe name (${BUILT_IN_PROBE_NAMES.join(', ')}) or a declarative probe: ` +
        '{ name, gateway: internal|external|hitachi, method: GET|POST|PUT|PATCH|OPTIONS, path, ' +
        'body?, acceptStatuses: [...], expectBodyContains? }. Paths are relative to the gateway ' +
        'URL. An OPTIONS probe logs the Allow header it gets back.',
      format: 'healthProbes',
      default: [...BUILT_IN_PROBE_NAMES],
      env: 'HEALTH_DEEP_PROBES'
    },
    minIntervalSeconds: {
      doc:
        'Minimum seconds between deep health check runs on each instance, at least 60. ' +
        'Requests in between are given the last result',
      format: 'healthDeepInterval',
      default: 300,
      env: 'HEALTH_DEEP_MIN_INTERVAL_SECONDS'
    }
  }
}
