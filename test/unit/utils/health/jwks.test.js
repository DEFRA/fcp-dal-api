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
vi.doMock('../../../../app/data-sources/JWKS.js', () => ({
  JWKS: class {
    getPublicKey = mockGetPublicKey
    getRemoteJwksSet = mockGetRemoteJwksSet
  }
}))

const { healthCheck } = await import('../../../../app/utils/health/jwks.js')

describe('JWKS health check', () => {
  const originalAuthDisabled = config.get('auth.disabled')

  const fixtures = {
    '1.0': {
      kid: 'mock-key-id-123',
      reload: vi.fn(),
      jwks: vi.fn()
    },
    '2.0': {
      kid: 'mock-key-id-456',
      reload: vi.fn(),
      jwks: vi.fn()
    }
  }

  beforeEach(() => {
    vi.resetAllMocks()

    mockGetPublicKey.mockResolvedValue('public-key')

    for (const [version, fixture] of Object.entries(fixtures)) {
      fixture.reload.mockResolvedValue(undefined)
      fixture.jwks.mockReturnValue({
        keys: [
          {
            kid: fixture.kid,
            kty: 'RSA',
            ...(version === '1.0' ? { use: 'sig' } : { alg: 'RS256' })
          }
        ]
      })
    }

    mockGetRemoteJwksSet.mockImplementation(async (version) => fixtures[version])

    config.set('auth.disabled', false)
  })

  afterEach(() => {
    config.set('auth.disabled', originalAuthDisabled)
  })

  test('should fetch JWKS keys and resolve a public key for both access token versions', async () => {
    await healthCheck()

    expect(mockGetRemoteJwksSet).toHaveBeenCalledTimes(2)
    expect(mockGetRemoteJwksSet).toHaveBeenCalledWith('1.0')
    expect(mockGetRemoteJwksSet).toHaveBeenCalledWith('2.0')

    expect(mockGetPublicKey).toHaveBeenCalledTimes(2)

    for (const [version, fixture] of Object.entries(fixtures)) {
      expect(fixture.reload).toHaveBeenCalledOnce()
      expect(fixture.jwks).toHaveBeenCalledOnce()
      expect(mockGetPublicKey).toHaveBeenCalledWith(fixture.kid, version)

      expect(mockLogger.logger.info).toHaveBeenCalledWith(
        `SUCCESS: Resolved first JWKS key for kid: ${fixture.kid}`,
        { version }
      )
    }
  })

  describe.each(['1.0', '2.0'])('Entra %s health check failures', (version) => {
    test('should log and throw when OIDC discovery fails', async () => {
      mockGetRemoteJwksSet.mockImplementation(async (requestedVersion) => {
        if (requestedVersion === version) {
          throw new Error('Discovery failed')
        }

        return fixtures[requestedVersion]
      })

      await expect(healthCheck()).rejects.toThrow('Discovery failed')

      expect(fixtures[version].reload).not.toHaveBeenCalled()
      expect(mockGetPublicKey).not.toHaveBeenCalledWith(expect.anything(), version)

      expect(mockGetRemoteJwksSet).toHaveBeenCalledTimes(version === '1.0' ? 1 : 2)

      expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
        error: expect.any(Error),
        version,
        code: 'JWKS_FETCH_ERROR_001'
      })
    })

    test('should log and throw when JWKS retrieval fails', async () => {
      fixtures[version].reload.mockRejectedValueOnce(new Error('JWKS retrieval failed'))

      await expect(healthCheck()).rejects.toThrow('JWKS retrieval failed')

      expect(mockGetPublicKey).not.toHaveBeenCalledWith(expect.anything(), version)

      expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
        error: expect.any(Error),
        version,
        code: 'JWKS_FETCH_ERROR_001'
      })
    })

    test.each([
      undefined,
      { keys: [] },
      { keys: [{ kty: 'RSA' }] },
      { keys: [{ kid: 'ec-key', kty: 'EC' }] },
      { keys: [{ kid: 'encryption-key', kty: 'RSA', use: 'enc' }] },
      { keys: [{ kid: 'unsupported-alg', kty: 'RSA', alg: 'RS512' }] }
    ])('should log and throw when no suitable JWKS keys are returned: %j', async (jwks) => {
      fixtures[version].jwks.mockReturnValue(jwks)

      await expect(healthCheck()).rejects.toThrow('Missing JWKS keys')

      expect(mockGetPublicKey).not.toHaveBeenCalledWith(expect.anything(), version)

      expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
        error: expect.any(Error),
        version,
        code: 'JWKS_FETCH_ERROR_001'
      })
    })

    test('should log and throw when JWKS public key retrieval fails', async () => {
      mockGetPublicKey.mockImplementation(async (_kid, requestedVersion) => {
        if (requestedVersion === version) {
          throw new Error('Unable to resolve key')
        }

        return 'public-key'
      })

      await expect(healthCheck()).rejects.toThrow('Unable to resolve key')

      expect(mockLogger.logger.error).toHaveBeenCalledWith('#DAL - Error checking JWKS keys', {
        error: expect.any(Error),
        version,
        code: 'JWKS_FETCH_ERROR_001'
      })
    })
  })

  test('should skip JWKS health check when auth is disabled', async () => {
    config.set('auth.disabled', true)

    await healthCheck()

    expect(mockGetRemoteJwksSet).not.toHaveBeenCalled()
    expect(mockGetPublicKey).not.toHaveBeenCalled()

    for (const fixture of Object.values(fixtures)) {
      expect(fixture.reload).not.toHaveBeenCalled()
      expect(fixture.jwks).not.toHaveBeenCalled()
    }
  })
})
