import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../app/config.js'
import { DAL_METRICS_ERROR_001 } from '../../../app/logger/codes.js'

const mockStorageResolution = { Standard: 'Standard', High: 'High' }
const mockUnits = { Count: 'Count', Seconds: 'Seconds' }

const mockPutMetric = vi.fn()
const mockSetDimensions = vi.fn()
const mockFlush = vi.fn().mockResolvedValue(undefined)
const mockMetricsLoggerReturnValue = {
  putMetric: mockPutMetric,
  setDimensions: mockSetDimensions,
  flush: mockFlush
}

const mockCreateMetricsLogger = vi.fn()
const mockawsEmbeddedReturnValue = {
  createMetricsLogger: mockCreateMetricsLogger,
  StorageResolution: mockStorageResolution,
  Unit: mockUnits
}

const metricError = new Error('Metric Error')
const errorMockMetricsLoggerReturnValue = {
  putMetric: () => {
    throw metricError
  },
  setDimensions: mockSetDimensions,
  flush: mockFlush
}

const mockLogger = {
  logger: {
    error: vi.fn()
  }
}
vi.doMock('../../../app/logger/logger.js', () => mockLogger)

describe('sendMetric - with NODE_ENV=production', () => {
  let configMockPath
  let sendMetric

  beforeEach(async () => {
    vi.clearAllMocks()
    configMockPath = {
      nodeEnv: 'production'
    }
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
    )

    vi.doMock('aws-embedded-metrics', () => mockawsEmbeddedReturnValue)
    const importedSendMetric = await import('../../../app/logger/sendMetric.js')
    sendMetric = importedSendMetric.sendMetric
  })

  afterEach(async () => {
    vi.restoreAllMocks()
  })

  test('logs a metric with default values and no dimensions', () => {
    mockCreateMetricsLogger.mockReturnValue(mockMetricsLoggerReturnValue)

    sendMetric('TestMetric')

    expect(mockCreateMetricsLogger).toHaveBeenCalled()
    expect(mockSetDimensions).not.toHaveBeenCalled()
    expect(mockPutMetric).toHaveBeenCalledWith(
      'TestMetric',
      1,
      mockUnits.Count,
      mockStorageResolution.Standard
    )
    expect(mockFlush).toHaveBeenCalled()
  })

  test('logs a metric with custom value, unit, dimensions and storage resolution', () => {
    mockCreateMetricsLogger.mockReturnValue(mockMetricsLoggerReturnValue)

    const customDimension = { exampleDimension: 'dimension value' }

    sendMetric(
      'TestMetric',
      100,
      mockUnits.Seconds,
      customDimension,
      mockStorageResolution.High
    )

    expect(mockCreateMetricsLogger).toHaveBeenCalled()
    expect(mockSetDimensions).toHaveBeenCalledWith(customDimension)
    expect(mockPutMetric).toHaveBeenCalledWith(
      'TestMetric',
      100,
      mockUnits.Seconds,
      mockStorageResolution.High
    )
    expect(mockFlush).toHaveBeenCalled()
  })

  test('logs an error when custom metric sending fails', async () => {
    mockCreateMetricsLogger.mockReturnValue(errorMockMetricsLoggerReturnValue)

    sendMetric('TestMetric')

    await vi.waitFor(() => {
      expect(mockLogger.logger.error).toHaveBeenCalledWith(
        '#DAL - failed to send metric',
        {
          error: metricError,
          code: DAL_METRICS_ERROR_001
        }
      )
    })
  })

  test('logs an error when flushing metrics fails', async () => {
    const error = new Error('Metric flush failed')

    mockCreateMetricsLogger.mockReturnValue(mockMetricsLoggerReturnValue)
    mockFlush.mockRejectedValueOnce(error)

    sendMetric('TestMetric')

    await vi.waitFor(() => {
      expect(mockLogger.logger.error).toHaveBeenCalledWith(
        '#DAL - failed to send metric',
        {
          error,
          code: DAL_METRICS_ERROR_001
        }
      )
    })
  })
})
