import nock from 'nock'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
import { discoverJwksUri } from '../../../app/utils/oidc.js'

describe('discoverJwksUri', () => {
  const origin = 'https://identity.example.com'
  const path = '/.well-known/openid-configuration'
  const wellKnownUrl = `${origin}${path}`
  const issuer = `${origin}/issuer`
  const jwksUri = `${origin}/keys`
  const timeoutMs = 3000

  beforeAll(() => {
    nock.disableNetConnect()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  afterEach(() => {
    nock.cleanAll()
  })

  test('discovers the JWKS URI for the expected issuer', async () => {
    nock(origin).get(path).reply(200, {
      issuer,
      jwks_uri: jwksUri
    })

    expect(await discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).toEqual(new URL(jwksUri))
  })

  test.each([undefined, null, '', 'https://another-issuer.example.com'])(
    'rejects unexpected issuer metadata: %s',
    async (actualIssuer) => {
      nock(origin).get(path).reply(200, {
        issuer: actualIssuer,
        jwks_uri: jwksUri
      })

      await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow(
        'Unexpected issuer in OIDC well known configuration'
      )
    }
  )

  test.each([undefined, null, '', '/keys', 'file:///tmp/keys.json'])(
    'rejects invalid JWKS URI metadata: %s',
    async (uri) => {
      nock(origin).get(path).reply(200, {
        issuer,
        jwks_uri: uri
      })

      await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow(
        'Must be a valid HTTP or HTTPS URL'
      )
    }
  )

  test.each([
    'https://user:password@identity.example.com/keys',
    'https://identity.example.com/keys#fragment'
  ])('rejects an unsuitable JWKS URI: %s', async (uri) => {
    nock(origin).get(path).reply(200, {
      issuer,
      jwks_uri: uri
    })

    await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow(
      'Invalid JWKS URI in OIDC well known configuration'
    )
  })

  test('rejects missing expected issuer configuration', async () => {
    await expect(discoverJwksUri(wellKnownUrl, undefined, timeoutMs)).rejects.toThrow(
      'Expected OIDC issuer is not configured'
    )
  })

  test('rejects an unsuccessful discovery response', async () => {
    nock(origin).get(path).reply(503)

    await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow(
      'Failed to fetch OIDC well known configuration, status: 503'
    )
  })

  test('rejects malformed discovery metadata', async () => {
    nock(origin).get(path).reply(200, 'not-json')

    await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow()
  })

  test('does not follow discovery redirects', async () => {
    const redirectedDiscovery = nock('https://another-issuer.example.com')
      .get('/discovery')
      .reply(200, {
        issuer,
        jwks_uri: jwksUri
      })

    const discovery = nock(origin).get(path).reply(302, '', {
      location: 'https://another-issuer.example.com/discovery'
    })

    await expect(discoverJwksUri(wellKnownUrl, issuer, timeoutMs)).rejects.toThrow()

    expect(discovery.isDone()).toBe(true)
    expect(redirectedDiscovery.isDone()).toBe(false)
  })
})
