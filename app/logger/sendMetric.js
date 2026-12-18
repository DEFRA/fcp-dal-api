import { createMetricsLogger, StorageResolution, Unit } from 'aws-embedded-metrics'
import { config } from '../config.js'
import { DAL_METRICS_ERROR_001 } from './codes.js'
import { logger } from './logger.js'

async function publishMetric (metricName, value, unit, dimensions, storageResolution) {
  const metricsLogger = createMetricsLogger()

  if (Object.keys(dimensions).length > 0) {
    metricsLogger.setDimensions(dimensions)
  }

  metricsLogger.putMetric(metricName, value, unit, storageResolution)
  await metricsLogger.flush()
}

const sendMetric =
  config.get('nodeEnv') === 'production'
    ? (
        metricName,
        value = 1,
        unit = Unit.Count,
        dimensions = {},
        storageResolution = StorageResolution.Standard
      ) => {
        publishMetric(metricName, value, unit, dimensions, storageResolution)
          .catch((error) => {
            logger.error('#DAL - failed to send metric', {
              error,
              code: DAL_METRICS_ERROR_001
            })
          })
      }
    : () => undefined

export { sendMetric }
