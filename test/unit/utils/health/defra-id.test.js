import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../../app/config.js'

const mockGetPublicKey = vi.fn()
const mockGetRemoteJwksSet = vi.fn()

const mockLogger = {
  logger: {
    error: vi.fn(),
    info: vi.fn()
  }
}

vi.doMock('../../../../app/logger/logger.js', () => mockLogger)
vi.doMock('../../../../app/data-sources/DefraIdJWKS.js', () => ({
  DefraIdJWKS: class {
    getPublicKey = mockGetPublicKey
    getRemoteJwksSet = mockGetRemoteJwksSet
  }
}))

const { healthCheck } = await import('../../../../app/utils/health/defra-id.js')

describe('Defra ID health check', () => {
  const originalAuthDisabled = config.get('auth.disabled')

  const kid = 'mock-defra-id-key-id'
  const reload = vi.fn()
  const jwks = vi.fn()

  beforeEach(() => {
    vi.resetAllMocks()

    reload.mockResolvedValue(undefined)
    jwks.mockReturnValue({
      keys: [{ kid, kty: 'RSA', use: 'sig', alg: 'RS256' }]
    })

    mockGetRemoteJwksSet.mockResolvedValue({ reload, jwks })
    mockGetPublicKey.mockResolvedValue('public-key')

    config.set('auth.disabled', false)
  })

  afterEach(() => {
    config.set('auth.disabled', originalAuthDisabled)
  })

  test('should fetch Defra ID JWKS keys and resolve a public key', async () => {
    await healthCheck()

    expect(mockGetRemoteJwksSet).toHaveBeenCalledOnce()
    expect(reload).toHaveBeenCalledOnce()
    expect(jwks).toHaveBeenCalledOnce()
    expect(mockGetPublicKey).toHaveBeenCalledExactlyOnceWith(kid)

    expect(mockLogger.logger.info).toHaveBeenCalledWith(
      `SUCCESS: Resolved first Defra ID JWKS key for kid: ${kid}`
    )
  })

  test.each([
    { kid, kty: 'RSA' },
    { kid, kty: 'RSA', use: 'sig' },
    { kid, kty: 'RSA', alg: 'RS256' }
  ])('should resolve a suitable key with optional metadata omitted: %j', async (key) => {
    jwks.mockReturnValue({ keys: [key] })

    await healthCheck()

    expect(mockGetPublicKey).toHaveBeenCalledExactlyOnceWith(kid)
  })

  test('should skip unsuitable JWKS keys', async () => {
    jwks.mockReturnValue({
      keys: [
        { kty: 'RSA' },
        { kid: 'ec-key', kty: 'EC' },
        { kid: 'encryption-key', kty: 'RSA', use: 'enc' },
        { kid: 'unsupported-alg', kty: 'RSA', alg: 'RS512' },
        { kid, kty: 'RSA', use: 'sig', alg: 'RS256' }
      ]
    })

    await healthCheck()

    expect(mockGetPublicKey).toHaveBeenCalledExactlyOnceWith(kid)
  })

  test('should log and throw when OIDC discovery fails', async () => {
    mockGetRemoteJwksSet.mockRejectedValueOnce(new Error('Discovery failed'))

    await expect(healthCheck()).rejects.toThrow('Discovery failed')

    expect(reload).not.toHaveBeenCalled()
    expect(mockGetPublicKey).not.toHaveBeenCalled()

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error checking Defra ID JWKS keys',
      {
        error: expect.any(Error),
        code: 'DEFRA_ID_JWKS_FETCH_ERROR_001'
      }
    )
  })

  test('should log and throw when JWKS retrieval fails', async () => {
    reload.mockRejectedValueOnce(new Error('JWKS retrieval failed'))

    await expect(healthCheck()).rejects.toThrow('JWKS retrieval failed')

    expect(mockGetPublicKey).not.toHaveBeenCalled()

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error checking Defra ID JWKS keys',
      {
        error: expect.any(Error),
        code: 'DEFRA_ID_JWKS_FETCH_ERROR_001'
      }
    )
  })

  test.each([
    undefined,
    { keys: [] },
    { keys: [{ kty: 'RSA' }] },
    { keys: [{ kid: 'ec-key', kty: 'EC' }] },
    { keys: [{ kid: 'encryption-key', kty: 'RSA', use: 'enc' }] },
    { keys: [{ kid: 'unsupported-alg', kty: 'RSA', alg: 'RS512' }] }
  ])('should log and throw when no suitable JWKS keys are returned: %j', async (keys) => {
    jwks.mockReturnValue(keys)

    await expect(healthCheck()).rejects.toThrow('Missing Defra ID JWKS keys')

    expect(mockGetPublicKey).not.toHaveBeenCalled()

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error checking Defra ID JWKS keys',
      {
        error: expect.any(Error),
        code: 'DEFRA_ID_JWKS_FETCH_ERROR_001'
      }
    )
  })

  test('should log and throw when Defra ID public key retrieval fails', async () => {
    mockGetPublicKey.mockRejectedValueOnce(new Error('Unable to resolve key'))

    await expect(healthCheck()).rejects.toThrow('Unable to resolve key')

    expect(mockLogger.logger.error).toHaveBeenCalledWith(
      '#DAL - Error checking Defra ID JWKS keys',
      {
        error: expect.any(Error),
        code: 'DEFRA_ID_JWKS_FETCH_ERROR_001'
      }
    )
  })

  test('should skip the health check when auth is disabled', async () => {
    config.set('auth.disabled', true)

    await healthCheck()

    expect(mockGetRemoteJwksSet).not.toHaveBeenCalled()
    expect(reload).not.toHaveBeenCalled()
    expect(jwks).not.toHaveBeenCalled()
    expect(mockGetPublicKey).not.toHaveBeenCalled()
  })
})
