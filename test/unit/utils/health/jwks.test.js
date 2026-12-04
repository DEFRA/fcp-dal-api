import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { config } from '../../../../app/config.js'

const mockGetPublicKey = vi.fn()
const mockGetRemoteJwksSet = vi.fn()
const mockReload = vi.fn()
const mockJwks = vi.fn()

const mockLogger = {
  logger: {
    error: vi.fn(),
    info: vi.fn()
  }
}

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)
vi.doMock('../../../../app/data-sources/JWKS.js', () => ({
  JWKS: class {
    getPublicKey = mockGetPublicKey
    getRemoteJwksSet = mockGetRemoteJwksSet
  }
}))

const { healthCheck } = await import('../../../../app/utils/health/jwks.js')

describe('JWKS health check', () => {
  const originalAuthDisabled = config.get('auth.disabled')

  beforeEach(() => {
    vi.resetAllMocks()

    mockGetPublicKey.mockResolvedValue('public-key')
    mockReload.mockResolvedValue(undefined)
    mockJwks.mockReturnValue({
      keys: [
        {
          kid: 'mock-key-id-123',
          kty: 'RSA',
          use: 'sig'
        }
      ]
    })

    mockGetRemoteJwksSet.mockResolvedValue({
      reload: mockReload,
      jwks: mockJwks
    })

    config.set('auth.disabled', false)
  })

  afterEach(() => {
    config.set('auth.disabled', originalAuthDisabled)
  })

  it('should fetch JWKS keys and resolve a public key', async () => {
    await healthCheck()

    expect(mockGetRemoteJwksSet).toHaveBeenCalledOnce()
    expect(mockReload).toHaveBeenCalledOnce()
    expect(mockGetPublicKey).toHaveBeenCalledWith('mock-key-id-123')

    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      'SUCCESS: Resolved first JWKS key for kid: mock-key-id-123'
    )
  })

  it('should log and throw when OIDC discovery fails', async () => {
    mockGetRemoteJwksSet.mockRejectedValueOnce(new Error('Discovery failed'))

    await expect(healthCheck()).rejects.toThrow('Discovery failed')

    expect(mockReload).not.toHaveBeenCalled()
    expect(mockGetPublicKey).not.toHaveBeenCalled()
    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
      error: expect.any(Error),
      code: 'JWKS_FETCH_ERROR_001'
    })
  })

  it('should log and throw when JWKS retrieval fails', async () => {
    mockReload.mockRejectedValueOnce(new Error('JWKS retrieval failed'))

    await expect(healthCheck()).rejects.toThrow('JWKS retrieval failed')

    expect(mockGetPublicKey).not.toHaveBeenCalled()
    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
      error: expect.any(Error),
      code: 'JWKS_FETCH_ERROR_001'
    })
  })

  it.each([
    undefined,
    { keys: [] },
    { keys: [{ kty: 'RSA' }] },
    { keys: [{ kid: 'ec-key', kty: 'EC' }] },
    { keys: [{ kid: 'encryption-key', kty: 'RSA', use: 'enc' }] },
    { keys: [{ kid: 'unsupported-alg', kty: 'RSA', alg: 'RS512' }] }
  ])('should log and throw when no suitable JWKS keys are returned: %j', async (jwks) => {
    mockJwks.mockReturnValue(jwks)

    await expect(healthCheck()).rejects.toThrow('Missing JWKS keys')

    expect(mockGetPublicKey).not.toHaveBeenCalled()
  })

  it('should log and throw when JWKS public key retrieval fails', async () => {
    mockGetPublicKey.mockRejectedValueOnce(new Error('Unable to resolve key'))

    await expect(healthCheck()).rejects.toThrow('Unable to resolve key')

    expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
      error: expect.any(Error),
      code: 'JWKS_FETCH_ERROR_001'
    })
  })

  it('should skip JWKS health check when auth is disabled', async () => {
    config.set('auth.disabled', true)

    await healthCheck()

    expect(mockGetRemoteJwksSet).not.toHaveBeenCalled()
    expect(mockReload).not.toHaveBeenCalled()
    expect(mockGetPublicKey).not.toHaveBeenCalled()
  })
})
