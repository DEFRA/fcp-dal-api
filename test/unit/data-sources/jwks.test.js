import { errors, jwtVerify } from 'jose'
import jwt from 'jsonwebtoken'
import nock from 'nock'
import { generateKeyPairSync } from 'node:crypto'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from 'vitest'
import { config } from '../../../app/config.js'
import { JWKS } from '../../../app/data-sources/JWKS.js'

describe.each([
  [
    '1.0',
    'https://sts.windows.net/{tenantid}/',
    '/.well-known/openid-configuration',
    '/common/discovery/keys'
  ],
  [
    '2.0',
    'https://login.microsoftonline.com/{tenantid}/v2.0',
    '/v2.0/.well-known/openid-configuration',
    '/common/discovery/v2.0/keys'
  ]
])('getJwtPublicKey (Entra %s)', (version, issuerTemplate, discoverySuffix, jwksPath) => {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048
  })

  const tenantId = config.get('oidc.tenantId')
  const wellKnownUrl = new URL(`https://login.microsoftonline.com/${tenantId}${discoverySuffix}`)
  const issuer = issuerTemplate.replace('{tenantid}', tenantId)
  const jwksUri = `${wellKnownUrl.origin}${jwksPath}`

  const otherIssuer =
    version === '1.0'
      ? `https://login.microsoftonline.com/${tenantId}/v2.0`
      : `https://sts.windows.net/${tenantId}/`
  const otherVersion = version === '1.0' ? '2.0' : '1.0'
  const otherDiscoverySuffix =
    version === '1.0'
      ? '/v2.0/.well-known/openid-configuration'
      : '/.well-known/openid-configuration'
  const otherJwksPath = version === '1.0' ? '/common/discovery/v2.0/keys' : '/common/discovery/keys'

  const publicJwk = {
    ...publicKey.export({ format: 'jwk' }),
    kid: 'mock-key-id-123',
    alg: 'RS256',
    use: 'sig'
  }

  const mockDiscovery = (overrides = {}) =>
    nock(wellKnownUrl.origin)
      .get(wellKnownUrl.pathname)
      .reply(200, {
        issuer,
        jwks_uri: jwksUri,
        ...overrides
      })

  const mockKeys = (keys = [publicJwk]) =>
    nock(wellKnownUrl.origin).get(jwksPath).reply(200, { keys })

  beforeAll(() => {
    nock.disableNetConnect()
  })

  beforeEach(() => {
    new JWKS().clearJwksSet()
  })

  afterEach(() => {
    nock.cleanAll()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  test('should return the public key specified by Key ID and algorithm', async () => {
    mockDiscovery()
    mockKeys()

    const jwks = new JWKS()
    const mockTokenPayload = {
      iat: Math.floor(Date.now() / 1000)
    }

    const mockToken = jwt.sign(mockTokenPayload, privateKey, {
      algorithm: 'RS256'
    })

    const signingKey = await jwks.getPublicKey(publicJwk.kid, version)

    expect(
      (await jwtVerify(mockToken, signingKey, { algorithms: ['RS256'] })).payload
    ).toMatchObject(mockTokenPayload)
  })

  test('discovers signing keys using the canonical tenant ID', async () => {
    const originalTenantId = config.get('oidc.tenantId')
    const canonicalTenantId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

    try {
      config.set('oidc.tenantId', canonicalTenantId.toUpperCase())

      const discovery = nock(wellKnownUrl.origin)
        .get(`/${canonicalTenantId}${discoverySuffix}`)
        .reply(200, {
          issuer: issuerTemplate.replace('{tenantid}', canonicalTenantId),
          jwks_uri: jwksUri
        })

      const keys = mockKeys([
        {
          ...publicJwk,
          issuer: issuerTemplate
        }
      ])

      await expect(new JWKS().getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

      expect(discovery.isDone()).toBe(true)
      expect(keys.isDone()).toBe(true)
    } finally {
      config.set('oidc.tenantId', originalTenantId)
      new JWKS().clearJwksSet()
    }
  })

  test.each([
    'https://unexpected-issuer.example.com',
    issuerTemplate.replace('{tenantid}', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'),
    otherIssuer
  ])('rejects discovery metadata for an unexpected issuer: %s', async (unexpectedIssuer) => {
    const discovery = mockDiscovery({ issuer: unexpectedIssuer })

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      'Unexpected issuer in OIDC well known configuration'
    )

    expect(discovery.isDone()).toBe(true)
  })

  test.each([null, '', 'invalid-tenant', 'common', 'organizations'])(
    'rejects invalid tenant configuration before discovery: %s',
    async (invalidTenantId) => {
      const originalTenantId = config.get('oidc.tenantId')

      try {
        config.set('oidc.tenantId', invalidTenantId)

        await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
          'Must be a valid UUID'
        )
      } finally {
        config.set('oidc.tenantId', originalTenantId)
      }
    }
  )

  test('rejects a JWKS URI from an unexpected origin', async () => {
    mockDiscovery({
      jwks_uri: 'https://unexpected-host.example.com/keys'
    })

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      'Unexpected Entra JWKS origin'
    )
  })

  test('does not follow JWKS redirects to an unexpected origin', async () => {
    const discovery = mockDiscovery()

    const redirectedKeys = nock('https://unexpected-host.example.com')
      .get('/keys')
      .reply(200, { keys: [publicJwk] })

    const keys = nock(wellKnownUrl.origin).get(jwksPath).reply(302, '', {
      location: 'https://unexpected-host.example.com/keys'
    })

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow()

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
    expect(redirectedKeys.isDone()).toBe(false)
  })

  test('retrieves signing keys from the discovered JWKS endpoint', async () => {
    const path = '/alternative/discovery/keys'
    const discovery = mockDiscovery({
      jwks_uri: `${wellKnownUrl.origin}${path}`
    })

    const keys = nock(wellKnownUrl.origin)
      .get(path)
      .reply(200, { keys: [publicJwk] })

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test('reuses the discovered signing key set across instances', async () => {
    const discovery = mockDiscovery()
    const keys = mockKeys()

    await new JWKS().getPublicKey(publicJwk.kid, version)
    await new JWKS().getPublicKey(publicJwk.kid, version)

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test('shares discovery between concurrent requests', async () => {
    const discovery = mockDiscovery()
    const keys = mockKeys()

    await Promise.all([
      new JWKS().getPublicKey(publicJwk.kid, version),
      new JWKS().getPublicKey(publicJwk.kid, version)
    ])

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test('maintains independent JWKS caches for each access token version', async () => {
    const discovery = mockDiscovery()
    const keys = mockKeys()

    const otherDiscovery = nock(wellKnownUrl.origin)
      .get(`/${tenantId}${otherDiscoverySuffix}`)
      .reply(200, {
        issuer: otherIssuer,
        jwks_uri: `${wellKnownUrl.origin}${otherJwksPath}`
      })

    const otherKeys = nock(wellKnownUrl.origin)
      .get(otherJwksPath)
      .reply(200, {
        keys: [{ ...publicJwk, issuer: otherIssuer }]
      })

    const jwks = new JWKS()

    const jwksSet = await jwks.getRemoteJwksSet(version)
    const otherJwksSet = await jwks.getRemoteJwksSet(otherVersion)

    expect(jwksSet).not.toBe(otherJwksSet)

    await expect(jwks.getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    await expect(jwks.getPublicKey(publicJwk.kid, otherVersion)).resolves.toBeDefined()

    expect(await new JWKS().getRemoteJwksSet(version)).toBe(jwksSet)
    expect(await new JWKS().getRemoteJwksSet(otherVersion)).toBe(otherJwksSet)

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
    expect(otherDiscovery.isDone()).toBe(true)
    expect(otherKeys.isDone()).toBe(true)
  })

  test('retries discovery following a failed discovery request', async () => {
    nock(wellKnownUrl.origin).get(wellKnownUrl.pathname).reply(503)

    const jwks = new JWKS()

    await expect(jwks.getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      'Failed to fetch OIDC well known configuration, status: 503'
    )

    mockDiscovery()
    mockKeys()

    await expect(jwks.getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()
  })

  test('preserves the other version cache when discovery fails', async () => {
    const discovery = mockDiscovery()
    const keys = mockKeys()

    const failedDiscovery = nock(wellKnownUrl.origin)
      .get(`/${tenantId}${otherDiscoverySuffix}`)
      .reply(503)

    const jwks = new JWKS()
    const jwksSet = await jwks.getRemoteJwksSet(version)

    await expect(jwks.getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    await expect(jwks.getRemoteJwksSet(otherVersion)).rejects.toThrow(
      'Failed to fetch OIDC well known configuration, status: 503'
    )

    expect(await jwks.getRemoteJwksSet(version)).toBe(jwksSet)

    await expect(jwks.getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
    expect(failedDiscovery.isDone()).toBe(true)
  })

  test('retries signing key retrieval following a failed JWKS request', async () => {
    const discovery = mockDiscovery()
    const failedKeys = nock(wellKnownUrl.origin).get(jwksPath).reply(503)

    const jwks = new JWKS()

    await expect(jwks.getPublicKey(publicJwk.kid, version)).rejects.toThrow(errors.JOSEError)

    expect(discovery.isDone()).toBe(true)
    expect(failedKeys.isDone()).toBe(true)

    const keys = mockKeys()

    await expect(jwks.getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    expect(keys.isDone()).toBe(true)
  })

  test.each([
    {},
    { keys: null },
    { keys: 'invalid' },
    { keys: {} },
    { keys: [null] },
    { keys: ['invalid'] },
    { keys: [123] },
    { keys: [[]] },
    { keys: [publicJwk, null] }
  ])('rejects a malformed JWKS response: %j', async (body) => {
    const discovery = mockDiscovery()
    const keys = nock(wellKnownUrl.origin).get(jwksPath).reply(200, body)

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      errors.JWKSInvalid
    )

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test('rejects a JWKS response containing invalid JSON', async () => {
    const discovery = mockDiscovery()
    const keys = nock(wellKnownUrl.origin).get(jwksPath).reply(200, 'invalid JSON', {
      'Content-Type': 'application/json'
    })

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(SyntaxError)

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test.each([
    ['empty key set', []],
    ['different key ID', [{ ...publicJwk, kid: 'different-key-id' }]]
  ])('rejects a valid JWKS without a matching signing key: %s', async (_description, keySet) => {
    const discovery = mockDiscovery()
    const keys = mockKeys(keySet)

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      errors.JWKSNoMatchingKey
    )

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test.each([
    {},
    { cloud_instance_name: 'microsoftonline.com' },
    { issuer },
    { issuer: issuerTemplate }
  ])('accepts a trusted signing key with metadata %j', async (metadata) => {
    mockDiscovery()
    mockKeys([{ ...publicJwk, ...metadata }])

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()
  })

  test.each([
    { cloud_instance_name: 'microsoftonline.us' },
    {
      issuer: issuerTemplate.replace('{tenantid}', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
    },
    { issuer: otherIssuer }
  ])('rejects a signing key with untrusted metadata %j', async (metadata) => {
    mockDiscovery()
    mockKeys([{ ...publicJwk, ...metadata }])

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      errors.JWKSNoMatchingKey
    )
  })

  test.each([
    { cloud_instance_name: 'microsoftonline.us' },
    {
      issuer: issuerTemplate.replace('{tenantid}', 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee')
    },
    { issuer: otherIssuer },
    { issuer: null },
    { issuer: 123 }
  ])('excludes untrusted signing keys before key selection: %j', async (metadata) => {
    const discovery = mockDiscovery()
    const keys = mockKeys([{ ...publicJwk, ...metadata }, publicJwk])

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).resolves.toBeDefined()

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })

  test('rejects multiple matching trusted signing keys', async () => {
    const discovery = mockDiscovery()
    const keys = mockKeys([publicJwk, publicJwk])

    await expect(new JWKS().getPublicKey(publicJwk.kid, version)).rejects.toThrow(
      errors.JWKSMultipleMatchingKeys
    )

    expect(discovery.isDone()).toBe(true)
    expect(keys.isDone()).toBe(true)
  })
})
