import { afterAll, beforeAll, afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { generateKeyPairSync } from 'node:crypto'
import { jwtVerify } from 'jose'
import jwt from 'jsonwebtoken'
import nock from 'nock'
import { config } from '../../../app/config.js'

const { DefraIdJWKS } = await import('../../../app/data-sources/DefraIdJWKS.js')

describe('DefraIdJWKS', () => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048
  })

  const wellKnownUrl = new URL(config.get('defraId.wellKnownUrl'))
  const issuer = config.get('defraId.issuer')
  const issuerOrigin = new URL(issuer).origin
  const jwksUri = `${issuerOrigin}/discovery/v2.0/keys`

  beforeAll(() => {
    nock.disableNetConnect()
  })

  // jwksSet is cached at module scope once resolved, so without clearing it a successful test
  // would leave later tests unable to exercise the fetch path at all - clearing it before every
  // test makes each one self-contained, regardless of run order.
  beforeEach(() => {
    new DefraIdJWKS().clearJwksSet()
  })

  afterEach(() => {
    nock.cleanAll()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  test.each([
    'http://identity.example.com/discovery',
    'https://user:password@identity.example.com/discovery',
    'https://identity.example.com/discovery#fragment'
  ])('rejects an unsuitable discovery URL: %s', async (url) => {
    const originalUrl = config.get('defraId.wellKnownUrl')
    const fetchSpy = vi.spyOn(globalThis, 'fetch')

    config.set('defraId.wellKnownUrl', url)

    try {
      const jwks = new DefraIdJWKS()

      await expect(jwks.getPublicKey('mock-key-id-123')).rejects.toThrow(
        'Invalid Defra ID discovery URL'
      )

      expect(fetchSpy).not.toHaveBeenCalled()
    } finally {
      config.set('defraId.wellKnownUrl', originalUrl)
      fetchSpy.mockRestore()
    }
  })

  test('discovers jwks_uri from the well known configuration and returns the matching public key', async () => {
    nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(200, {
      issuer,
      jwks_uri: jwksUri
    })
    nock(issuerOrigin)
      .get('/discovery/v2.0/keys')
      .reply(200, {
        keys: [
          {
            kty: 'RSA',
            kid: 'mock-key-id-123',
            alg: 'RS256',
            use: 'sig',
            n: publicKey.export({ format: 'jwk' }).n,
            e: publicKey.export({ format: 'jwk' }).e
          }
        ]
      })

    const jwks = new DefraIdJWKS()
    const mockTokenPayload = {
      iat: Math.floor(Date.now() / 1000)
    }
    const mockToken = jwt.sign(mockTokenPayload, privateKey, {
      algorithm: 'RS256'
    })

    expect(
      (
        await jwtVerify(mockToken, await jwks.getPublicKey('mock-key-id-123'), {
          algorithms: ['RS256']
        })
      ).payload
    ).toMatchObject(mockTokenPayload)
  })

  test('throws when the well known configuration request is unsuccessful', async () => {
    nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(500)

    const jwks = new DefraIdJWKS()

    await expect(jwks.getPublicKey('mock-key-id-123')).rejects.toThrow(
      'Failed to fetch OIDC well known configuration, status: 500'
    )
  })

  test('throws when the well known configuration does not contain a jwks_uri', async () => {
    nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(200, { issuer })

    const jwks = new DefraIdJWKS()

    await expect(jwks.getPublicKey('mock-key-id-123')).rejects.toThrow(
      'Must be a valid HTTP or HTTPS URL'
    )
  })

  test.each([undefined, null, '', 'https://unexpected-issuer.example.com'])(
    'rejects unexpected issuer metadata: %s',
    async (actualIssuer) => {
      nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(200, {
        issuer: actualIssuer,
        jwks_uri: jwksUri
      })

      const jwks = new DefraIdJWKS()

      await expect(jwks.getPublicKey('mock-key-id-123')).rejects.toThrow(
        'Unexpected issuer in OIDC well known configuration'
      )
    }
  )

  test.each([
    'https://unexpected-host.example.com',
    wellKnownUrl.origin,
    issuerOrigin.replace('https:', 'http:')
  ])('rejects a JWKS URI from an unexpected origin: %s', async (origin) => {
    const unexpectedJwks = nock(origin).get('/keys').reply(200, { keys: [] })

    nock(wellKnownUrl.origin)
      .get(wellKnownUrl.pathname)
      .reply(200, {
        issuer,
        jwks_uri: `${origin}/keys`
      })

    const jwks = new DefraIdJWKS()

    await expect(jwks.getPublicKey('mock-key-id-123')).rejects.toThrow(
      'Unexpected Defra ID JWKS origin'
    )

    expect(unexpectedJwks.isDone()).toBe(false)
  })

  test('clearJwksSet forces a fresh discovery on the next call', async () => {
    const discovery = nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(200, {
      issuer,
      jwks_uri: jwksUri
    })

    const jwks = new DefraIdJWKS()
    const firstJwksSet = await jwks.getRemoteJwksSet()

    expect(discovery.isDone()).toBe(true)
    expect(await jwks.getRemoteJwksSet()).toBe(firstJwksSet)

    jwks.clearJwksSet()

    const freshDiscovery = nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(200, {
      issuer,
      jwks_uri: jwksUri
    })

    const secondJwksSet = await jwks.getRemoteJwksSet()

    expect(secondJwksSet).not.toBe(firstJwksSet)
    expect(freshDiscovery.isDone()).toBe(true)
  })
})
