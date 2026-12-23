import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { db, mongoClient } from '../../../../app/mongo.js'

const mockLogger = {
  logger: {
    error: vi.fn(),
    info: vi.fn()
  }
}

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)

const { healthCheck, pingHealthCheck } = await import('../../../../app/utils/health/mongo.js')

describe('Mongo health check', () => {
  let createIndex

  beforeEach(() => {
    createIndex = vi.fn().mockResolvedValue('updatedAt_ttl')
    vi.spyOn(mongoClient, 'connect').mockResolvedValue()
    vi.spyOn(db, 'collection').mockReturnValue({ createIndex })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  test('should log success when MongoDB connects and ensure TTL indexes', async () => {
    await healthCheck()

    expect(mongoClient.connect).toHaveBeenCalled()
    expect(mockLogger.logger.info).toHaveBeenCalledWith('SUCCESS: Connected to MongoDB')
    expect(db.collection).toHaveBeenCalledWith('customers')
    expect(db.collection).toHaveBeenCalledWith('businesses')
    expect(createIndex).toHaveBeenCalledTimes(2)
    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: Ensured MongoDB cache TTL indexes'
    )
  })

  test('should log error and throw when MongoDB fails to connect', async () => {
    const mockError = new Error('MongoDB connection failed')
    mongoClient.connect.mockRejectedValueOnce(mockError)

    await expect(healthCheck()).rejects.toThrow('MongoDB connection failed')

    expect(createIndex).not.toHaveBeenCalled()
    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error connecting to MongoDB', {
      error: mockError,
      code: expect.any(String)
    })
  })

  test('should log error and throw when TTL index creation fails', async () => {
    const mockError = new Error('createIndex failed')
    createIndex.mockRejectedValue(mockError)

    await expect(healthCheck()).rejects.toThrow('createIndex failed')

    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error connecting to MongoDB', {
      error: mockError,
      code: expect.any(String)
    })
  })

  test('should ping the existing connection for the deep health check', async () => {
    vi.spyOn(db, 'command').mockResolvedValue({ ok: 1 })

    await pingHealthCheck()

    expect(db.command).toHaveBeenCalledWith({ ping: 1 })
    expect(mongoClient.connect).not.toHaveBeenCalled()
    expect(createIndex).not.toHaveBeenCalled()
  })

  test('should log error and throw when the ping fails', async () => {
    const mockError = new Error('ping failed')
    vi.spyOn(db, 'command').mockRejectedValue(mockError)

    await expect(pingHealthCheck()).rejects.toThrow('ping failed')

    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error pinging MongoDB', {
      error: mockError,
      code: expect.any(String)
    })
  })
})
