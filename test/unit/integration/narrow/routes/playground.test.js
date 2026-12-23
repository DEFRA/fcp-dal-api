import hapi from '@hapi/hapi'
import jwt from 'jsonwebtoken'
import { generateKeyPairSync } from 'node:crypto'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { config } from '../../../../../app/config.js'

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })

const mocks = vi.hoisted(() => ({
  getPublicKey: vi.fn(),
  context: undefined,
  createFilteredSchema: undefined
}))

// only the key lookup is mocked - the JWT itself is verified for real
vi.doMock('../../../../../app/data-sources/JWKS.js', () => ({
  JWKS: class {
    getPublicKey (kid, version) {
      return mocks.getPublicKey(kid, version)
    }
  }
}))

// audit events are captured rather than published
vi.doMock('../../../../../app/audit/sns-publisher.js', () => ({ snsPublish: vi.fn() }))

// the real context, wrapped to count how often it is built
vi.doMock('../../../../../app/graphql/context.js', async (importOriginal) => {
  const actual = await importOriginal()
  mocks.context = vi.fn(actual.context)
  return { ...actual, context: mocks.context }
})

// the real schema build, wrapped to count and fail builds
vi.doMock('../../../../../app/graphql/schema.js', async (importOriginal) => {
  const actual = await importOriginal()
  mocks.createFilteredSchema = vi.fn(actual.createFilteredSchema)
  return { ...actual, createFilteredSchema: mocks.createFilteredSchema }
})

const { getPlaygroundApolloServer, playgroundRoute } =
  await import('../../../../../app/graphql/playground.js')
const { apolloServer } = await import('../../../../../app/graphql/server.js')

const signConsumerToken = (consumer) =>
  jwt.sign(
    {
      aud: 'api://dal',
      iss: `https://sts.windows.net/${config.get('oidc.tenantId')}/`,
      tid: config.get('oidc.tenantId'),
      ver: '1.0',
      appid: '40000000-0000-4000-8000-000000000001',
      oid: '50000000-0000-4000-8000-000000000001',
      groups: [config.get(`auth.entities.${consumer}.entityId`)]
    },
    privateKey,
    { algorithm: 'RS256', expiresIn: '1h', keyid: 'test-key-id' }
  )

// Where auth is disabled, a Defra ID token only has to decode, not verify
const base64Url = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const unsignedDefraIdToken = `${base64Url({ alg: 'none' })}.${base64Url({ contactId: '1', sub: 'x' })}.`

describe('playground route', () => {
  let server
  let configOverrides

  beforeAll(async () => {
    await apolloServer.start()
    server = hapi.server()
    server.route(playgroundRoute)
    await server.initialize()
  })

  beforeEach(() => {
    mocks.getPublicKey.mockResolvedValue(publicKey)
    configOverrides = {}
    const originalGet = config.get.bind(config)
    vi.spyOn(config, 'get').mockImplementation((path) =>
      path in configOverrides ? configOverrides[path] : originalGet(path)
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
    mocks.context.mockClear()
    mocks.createFilteredSchema.mockClear()
    mocks.getPublicKey.mockReset()
  })

  const introspectQueryFields = (headers) =>
    server.inject({
      method: 'POST',
      url: '/graphql-playground',
      headers: { 'content-type': 'application/json', ...headers },
      payload: { query: '{ __type(name: "Query") { fields { name } } }' }
    })

  const queryBusiness = (headers, directive = '') =>
    server.inject({
      method: 'POST',
      url: '/graphql-playground',
      headers: { 'content-type': 'application/json', ...headers },
      payload: { query: `{ business(sbi: "1") ${directive} { sbi } }` }
    })

  const queryFieldNames = (response) =>
    JSON.parse(response.payload).data.__type.fields.map(({ name }) => name)

  describe('where auth is disabled', () => {
    test('shows the simulated consumer the internal view for an email header', async () => {
      const response = await introspectQueryFields({
        'x-playground-consumer': 'SINGLE_FRONT_DOOR',
        email: 'test.user@example.com'
      })

      expect(response.statusCode).toBe(200)
      expect(queryFieldNames(response)).toEqual(
        expect.arrayContaining(['businessSearch', 'customerSearch', 'isCustomerEmailRegistered'])
      )
    })

    test('shows the simulated consumer the external view for a Defra ID header', async () => {
      const response = await introspectQueryFields({
        'x-playground-consumer': 'SINGLE_FRONT_DOOR',
        'x-forwarded-authorization': unsignedDefraIdToken
      })

      expect(response.statusCode).toBe(200)
      const fields = queryFieldNames(response)
      expect(fields).toContain('isCustomerEmailRegistered')
      expect(fields).not.toContain('businessSearch')
    })

    test('shows the simulated consumer the service account view, with no mutations', async () => {
      const response = await server.inject({
        method: 'POST',
        url: '/graphql-playground',
        headers: {
          'content-type': 'application/json',
          'x-playground-consumer': 'SINGLE_FRONT_DOOR',
          'service-account': 'service@example.com'
        },
        payload: {
          query: '{ __schema { queryType { fields { name } } mutationType { name } } }'
        }
      })

      expect(response.statusCode).toBe(200)
      const { queryType, mutationType } = JSON.parse(response.payload).data.__schema
      const fields = queryType.fields.map(({ name }) => name)
      expect(fields).toContain('business')
      expect(fields).not.toContain('businessSearch')
      expect(mutationType).toBeNull()
    })

    test('shows only ALL_CONSUMERS fields for an unknown consumer', async () => {
      const response = await introspectQueryFields({ 'x-playground-consumer': 'NOT_A_CONSUMER' })

      expect(queryFieldNames(response)).not.toContain('business')
      expect(queryFieldNames(response)).toContain('referenceData')
    })
  })

  test('allows cross-origin requests with the custom headers', async () => {
    const origin = 'https://studio.apollographql.com'
    const preflight = await server.inject({
      method: 'OPTIONS',
      url: '/graphql-playground',
      headers: {
        origin,
        'access-control-request-method': 'POST',
        'access-control-request-headers':
          'authorization,content-type,email,service-account,x-forwarded-authorization,x-playground-consumer'
      }
    })
    const response = await introspectQueryFields({
      origin,
      'x-playground-consumer': 'SINGLE_FRONT_DOOR'
    })

    expect(preflight.headers['access-control-allow-origin']).toBe(origin)
    expect(preflight.headers['access-control-allow-headers']).toContain('x-playground-consumer')
    expect(response.headers['access-control-allow-origin']).toBe(origin)
    expect(response.headers.vary).toContain('x-playground-consumer')
  })

  test('accepts a field hidden from the simulated consumer where auth is disabled', async () => {
    // Skipped, so that the query is validated against the schema without calling upstream
    const response = await queryBusiness(
      { 'x-playground-consumer': 'NOT_A_CONSUMER' },
      '@skip(if: true)'
    )

    expect(response.statusCode).toBe(200)
    expect(JSON.parse(response.payload)).toEqual({ data: {} })
  })

  describe('where auth is enabled', () => {
    beforeEach(() => {
      configOverrides['auth.disabled'] = false
    })

    test("shows the token's consumer its view, verifying the token once", async () => {
      const response = await introspectQueryFields({
        authorization: `Bearer ${signConsumerToken('SINGLE_FRONT_DOOR')}`,
        email: 'test.user@example.com'
      })

      expect(response.statusCode).toBe(200)
      expect(queryFieldNames(response)).toEqual(
        expect.arrayContaining(['businessSearch', 'isCustomerEmailRegistered'])
      )
      expect(mocks.context).toHaveBeenCalledTimes(1)
      expect(mocks.getPublicKey).toHaveBeenCalledTimes(1)
    })

    test("shows the token's consumer the view for its own service account", async () => {
      configOverrides['auth.entities'] = {
        ...config.get('auth.entities'),
        SINGLE_FRONT_DOOR: {
          ...config.get('auth.entities.SINGLE_FRONT_DOOR'),
          serviceAccountEmail: 'service@example.com'
        }
      }

      const response = await introspectQueryFields({
        authorization: `Bearer ${signConsumerToken('SINGLE_FRONT_DOOR')}`,
        'service-account': 'service@example.com'
      })

      expect(response.statusCode).toBe(200)
      expect(queryFieldNames(response)).toContain('business')
      expect(queryFieldNames(response)).not.toContain('businessSearch')
    })

    test("rejects a service account that is not the token's consumer's", async () => {
      const response = await introspectQueryFields({
        authorization: `Bearer ${signConsumerToken('SINGLE_FRONT_DOOR')}`,
        'service-account': 'someone-else@example.com'
      })

      expect(response.statusCode).toBe(403)
      expect(JSON.parse(response.payload).errors[0].extensions.code).toBe('FORBIDDEN')
    })

    test('ignores the simulated consumer header', async () => {
      const response = await introspectQueryFields({ 'x-playground-consumer': 'SINGLE_FRONT_DOOR' })

      expect(response.statusCode).toBe(200)
      expect(queryFieldNames(response)).not.toContain('isCustomerEmailRegistered')
    })

    test('returns the auth error, not a schema error, for a hidden field', async () => {
      // Auth errors are only deferred where the dashboard is enabled, as it is for this route
      configOverrides.graphqlDashboardEnabled = true

      const response = await queryBusiness()

      expect(response.statusCode).toBe(401)
      expect(JSON.parse(response.payload).errors[0].extensions.code).toBe('UNAUTHORIZED')
    })

    test('lets a caller with no token introspect the ALL_CONSUMERS view', async () => {
      const response = await introspectQueryFields({})

      expect(response.statusCode).toBe(200)
      expect(queryFieldNames(response)).toContain('referenceData')
      expect(queryFieldNames(response)).not.toContain('business')
    })
  })

  test('returns the context error through Apollo when the context cannot be built', async () => {
    const response = await introspectQueryFields({
      email: 'test.user@example.com',
      'x-forwarded-authorization': unsignedDefraIdToken
    })

    expect(response.statusCode).toBe(401)
    expect(JSON.parse(response.payload).errors[0]).toMatchObject({
      message: expect.stringContaining('headers may be supplied'),
      extensions: { code: 'UNAUTHORIZED' }
    })
    expect(mocks.context).toHaveBeenCalledTimes(1)
  })

  test('varies the response on the headers that pick the schema', async () => {
    const response = await introspectQueryFields({})

    expect(response.headers.vary).toBe(
      'authorization, email, service-account, x-forwarded-authorization, x-playground-consumer,origin'
    )
  })

  // Consumer names used only here, so that no other test has already cached their servers
  describe('server cache', () => {
    test('builds one server for concurrent first requests for the same view', async () => {
      const [first, second] = await Promise.all([
        getPlaygroundApolloServer('CONCURRENT_TEST', 'INTERNAL'),
        getPlaygroundApolloServer('CONCURRENT_TEST', 'INTERNAL')
      ])

      expect(second).toBe(first)
      expect(mocks.createFilteredSchema).toHaveBeenCalledTimes(1)
    })

    test("turns off Apollo's per-server caches", async () => {
      const { internals } = await getPlaygroundApolloServer('CACHES_TEST', 'INTERNAL')

      expect(internals.persistedQueries).toBeUndefined()
      expect(internals.state.schemaManager.getSchemaDerivedData().documentStore).toBeNull()
    })

    test('adds no termination signal listeners outside tests', async () => {
      // Apollo only adds them where NODE_ENV isn't 'test'
      vi.stubEnv('NODE_ENV', 'production')
      const listenerCounts = () => ['SIGINT', 'SIGTERM'].map((s) => process.listenerCount(s))
      const before = listenerCounts()

      await getPlaygroundApolloServer('SIGNALS_TEST', 'INTERNAL')

      expect(listenerCounts()).toEqual(before)
    })

    test('tries again after a failed build', async () => {
      mocks.createFilteredSchema.mockRejectedValueOnce(new Error('build failed'))

      await expect(getPlaygroundApolloServer('RETRY_TEST', 'INTERNAL')).rejects.toThrow(
        'build failed'
      )
      await expect(getPlaygroundApolloServer('RETRY_TEST', 'INTERNAL')).resolves.toBeDefined()
      expect(mocks.createFilteredSchema).toHaveBeenCalledTimes(2)
    })
  })
})
