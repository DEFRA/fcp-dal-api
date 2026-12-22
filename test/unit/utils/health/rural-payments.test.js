import { beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../../app/config.js'

const mockLogger = {
  logger: {
    error: vi.fn(),
    info: vi.fn()
  }
}

const RuralPaymentsReferenceDataMock = vi.fn()
const getReferenceDataMock = vi.fn()

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)

vi.doMock('../../../../app/data-sources/rural-payments/RuralPaymentsReferenceData.js', () => ({
  RuralPaymentsReferenceData: RuralPaymentsReferenceDataMock
}))

const { externalHealthCheck, healthCheck, internalHealthCheck } =
  await import('../../../../app/utils/health/rural-payments.js')

describe('Rural payments health check', () => {
  beforeEach(() => {
    RuralPaymentsReferenceDataMock.mockImplementation(function () {
      return { getReferenceData: getReferenceDataMock }
    })
    getReferenceDataMock.mockResolvedValue()
  })

  test('should log success when rural payments connects for both internal and external gateways', async () => {
    await healthCheck()

    expect(getReferenceDataMock).toHaveBeenCalledTimes(2)
    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      {
        request: { headers: {} },
        upstreamAuth: {
          gatewayRoute: 'internal',
          authType: 'client-service-account',
          email: config.get('kits.dalServiceAccountEmail')
        }
      }
    )
    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      {
        request: { headers: {} },
        upstreamAuth: { gatewayRoute: 'external', authType: 'external', healthcheck: true }
      }
    )
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: HTTP connection to internal Rural Payments upstream succeeded'
    )
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: HTTP connection to external Rural Payments upstream succeeded'
    )
    expect(mockLogger.logger.info).toHaveBeenCalledTimes(2)
  })

  test('should log success, and not throw, when upstream responds with a 403 Forbidden', async () => {
    const forbiddenError = Object.assign(new Error('Forbidden'), {
      extensions: { http: { status: 403 } }
    })
    getReferenceDataMock.mockRejectedValue(forbiddenError)

    await expect(healthCheck()).resolves.toBeUndefined()

    expect(mockLogger.logger.error).not.toHaveBeenCalled()
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: HTTP connection to internal Rural Payments upstream succeeded (received expected 403 Forbidden)'
    )
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: HTTP connection to external Rural Payments upstream succeeded (received expected 403 Forbidden)'
    )
  })

  test('should log error and throw when the internal gateway fails to connect', async () => {
    const mockError = new Error('Rural payments connection failed')
    getReferenceDataMock.mockRejectedValueOnce(mockError)

    await expect(healthCheck()).rejects.toThrow('Rural payments connection failed')

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error connecting to internal Rural Payments upstream',
      {
        error: mockError,
        code: expect.any(String)
      }
    )
  })

  test('should log error and throw when only the external gateway fails to connect', async () => {
    const mockError = new Error('Rural payments connection failed')
    getReferenceDataMock.mockResolvedValueOnce().mockRejectedValueOnce(mockError)

    await expect(healthCheck()).rejects.toThrow('Rural payments connection failed')

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error connecting to external Rural Payments upstream',
      {
        error: mockError,
        code: expect.any(String)
      }
    )
  })

  test('should check only the internal gateway', async () => {
    await internalHealthCheck()

    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledTimes(1)
    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      expect.objectContaining({
        upstreamAuth: expect.objectContaining({ gatewayRoute: 'internal' })
      })
    )
  })

  test('should check only the external gateway', async () => {
    await externalHealthCheck()

    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledTimes(1)
    expect(RuralPaymentsReferenceDataMock).toHaveBeenCalledWith(
      { logger: mockLogger.logger },
      expect.objectContaining({
        upstreamAuth: expect.objectContaining({ gatewayRoute: 'external', healthcheck: true })
      })
    )
  })
})
