import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { decodeBase64Config } from '../../../app/config.js'

const existingEnvVars = process.env

const loadFreshConfig = async () => {
  vi.resetModules()
  return await import('../../../app/config.js')
}

describe('config', () => {
  afterAll(() => {
    process.env = existingEnvVars
  })

  beforeEach(() => {
    delete process.env.NODE_ENV
    delete process.env.ENVIRONMENT
    delete process.env.HTTPS_PROXY
    delete process.env.PORT
    delete process.env.LOG_LEVEL
    delete process.env.GRAPHQL_DASHBOARD_ENABLED
    delete process.env.KITS_REQUEST_PAGE_SIZE
    delete process.env.KITS_KEEP_ALIVE_TIMEOUT_MS
    delete process.env.KITS_INTERNAL_CONNECTION_CERT
    delete process.env.KITS_INTERNAL_CONNECTION_KEY
    delete process.env.KITS_EXTERNAL_CONNECTION_CERT
    delete process.env.KITS_EXTERNAL_CONNECTION_KEY
    delete process.env.ADMIN_ENTITY_ID
    delete process.env.OIDC_JWKS_TIMEOUT_MS
    delete process.env.OIDC_JWKS_URI
    delete process.env.DEFRA_ID_WELL_KNOWN_URL
    delete process.env.DEFRA_ID_TIMEOUT_MS
    delete process.env.DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING
  })

  it('should have default values when optional env vars are unset', async () => {
    process.env.DISABLE_AUTH = 'true'
    process.env.KITS_DISABLE_MTLS = 'true'
    process.env.HITACHI_DISABLE_AUTH = 'true'

    const { config } = await loadFreshConfig()

    expect(config.get('nodeEnv')).toBe('production')
    expect(config.get('cdp.env')).toBe(null)
    expect(config.get('cdp.httpsProxy')).toBe(null)
    expect(config.get('port')).toBe(3000)
    expect(config.get('logLevel')).toBe('info')
    expect(config.get('auth.disabled')).toBe(true)
    expect(config.get('auth.entities.ADMIN.entityId')).toBe(null)
    expect(config.get('graphqlDashboardEnabled')).toBe(false)
    expect(config.get('serviceVersion')).toBe(null)
    expect(config.get('kits.requestPageSize')).toBe(100)
    expect(config.get('kits.disableMTLS')).toBe(true)
    expect(config.get('kits.internal.connectionCert')).toBe(null)
    expect(config.get('kits.internal.connectionKey')).toBe(null)
    expect(config.get('kits.external.connectionCert')).toBe(null)
    expect(config.get('kits.external.connectionKey')).toBe(null)
    expect(config.get('oidc.jwksURI')).toBe(null)
    expect(config.get('oidc.timeoutMs')).toBe(null)
    expect(config.get('defraId.wellKnownUrl')).toBe(null)
    expect(config.get('defraId.timeoutMs')).toBe(null)
    expect(config.get('kits.keepAliveTimeoutMs')).toBe(4000)
  })

  it.each(['0', '-1', '1.5', 'abc'])(
    'should reject a KITS keep-alive timeout of %s',
    async (timeout) => {
      process.env.DISABLE_AUTH = 'true'
      process.env.KITS_DISABLE_MTLS = 'true'
      process.env.HITACHI_DISABLE_AUTH = 'true'
      process.env.KITS_KEEP_ALIVE_TIMEOUT_MS = timeout

      await expect(loadFreshConfig()).rejects.toThrow(
        'kits.keepAliveTimeoutMs: must be a positive integer'
      )
    }
  )

  it('should read values from the environment when supplied', async () => {
    process.env.NODE_ENV = 'development'
    process.env.ENVIRONMENT = 'test'
    process.env.HTTPS_PROXY = 'http://proxy.example.com'
    process.env.PORT = '4000'
    process.env.LOG_LEVEL = 'debug'
    process.env.GRAPHQL_DASHBOARD_ENABLED = 'true'
    process.env.DAL_REQUEST_TIMEOUT_MS = '1500'
    process.env.SERVICE_VERSION = '1.2.3'
    process.env.OIDC_JWKS_URI = 'https://example.com/jwks'
    process.env.OIDC_JWKS_TIMEOUT_MS = '5000'
    process.env.DEFRA_ID_WELL_KNOWN_URL = 'https://example.com/defra-id-well-known'
    process.env.DEFRA_ID_TIMEOUT_MS = '4500'
    process.env.ADMIN_ENTITY_ID = 'some-entity-id'
    process.env.CONSOLIDATED_VIEW_ENTITY_ID = 'consolidated-view-entity-id'
    process.env.SINGLE_FRONT_DOOR_ENTITY_ID = 'single-front-door-entity-id'
    process.env.GRANTS_UI_ENTITY_ID = 'sfi-reform-entity-id'
    process.env.LAND_GRANTS_API_ENTITY_ID = 'land-grants-api-entity-id'
    process.env.LAND_APP_TECH_SPIKES_ENTITY_ID = 'land-app-tech-spikes-entity-id'
    process.env.DISABLE_AUTH = 'false'
    process.env.ADMIN_ENTITY_ID = 'admin-entity-id'
    process.env.CONSOLIDATED_VIEW_ENTITY_ID = 'consolidated-view-entity-id'
    process.env.SINGLE_FRONT_DOOR_ENTITY_ID = 'single-front-door-entity-id'
    process.env.GRANTS_UI_ENTITY_ID = 'sfi-reform-entity-id'
    process.env.LAND_GRANTS_API_ENTITY_ID = 'land-grants-api-entity-id'
    process.env.LAND_APP_TECH_SPIKES_ENTITY_ID = 'land-app-tech-spikes-entity-id'
    process.env.KITS_INTERNAL_CONNECTION_CERT = 'internal-cert-value'
    process.env.KITS_INTERNAL_CONNECTION_KEY = 'internal-key-value'
    process.env.KITS_INTERNAL_GATEWAY_URL = 'https://internal.example.com'
    process.env.KITS_EXTERNAL_CONNECTION_CERT = 'external-cert-value'
    process.env.KITS_EXTERNAL_CONNECTION_KEY = 'external-key-value'
    process.env.KITS_EXTERNAL_GATEWAY_URL = 'https://external.example.com'
    process.env.KIT_EXT_PERSON_ID_OVERRIDE = '123456'
    process.env.KITS_DISABLE_MTLS = 'true'
    process.env.KITS_CA_CERT = 'ca-cert-value'
    process.env.KITS_GATEWAY_TIMEOUT_MS = '2000'
    process.env.KITS_KEEP_ALIVE_TIMEOUT_MS = '15000'
    process.env.KITS_REQUEST_PAGE_SIZE = '50'
    process.env.KITS_DAL_SERVICE_ACCOUNT_EMAIL = 'service-account@example.com'
    process.env.HITACHI_DISABLE_AUTH = 'false'
    process.env.HITACHI_BASE_URL = 'https://hitachi.example.com'
    process.env.HITACHI_TIMEOUT_MS = '2500'
    process.env.HITACHI_ENTRA_TENANT_ID = 'hitachi-tenant-id'
    process.env.HITACHI_ENTRA_CLIENT_ID = 'hitachi-client-id'
    process.env.HITACHI_ENTRA_CLIENT_SECRET = 'hitachi-client-secret'
    process.env.MONGO_URI = 'mongodb://example.com:27017'
    process.env.MONGO_DATABASE = 'test-database'
    process.env.MONGO_RETRY_WRITES = 'false'
    process.env.MONGO_READ_PREFERENCE = 'secondary'
    process.env.MONGO_TIMEOUT_MS = '4000'
    process.env.MONGO_CUSTOMER_CACHE_TTL_SECONDS = '3600'
    process.env.MONGO_BUSINESS_CACHE_TTL_SECONDS = '7200'

    const { config } = await loadFreshConfig()

    expect(config.get('nodeEnv')).toBe('development')
    expect(config.get('cdp.env')).toBe('test')
    expect(config.get('cdp.httpsProxy')).toBe('http://proxy.example.com')
    expect(config.get('port')).toBe(4000)
    expect(config.get('logLevel')).toBe('debug')
    expect(config.get('graphqlDashboardEnabled')).toBe(true)
    expect(config.get('requestTimeoutMs')).toBe(1500)
    expect(config.get('serviceVersion')).toBe('1.2.3')
    expect(config.get('oidc.jwksURI')).toBe('https://example.com/jwks')
    expect(config.get('oidc.timeoutMs')).toBe(5000)
    expect(config.get('defraId.wellKnownUrl')).toBe('https://example.com/defra-id-well-known')
    expect(config.get('defraId.timeoutMs')).toBe(4500)
    expect(config.get('auth.disabled')).toBe(false)
    expect(config.get('auth.entities.ADMIN.entityId')).toBe('admin-entity-id')
    expect(config.get('auth.entities.CONSOLIDATED_VIEW.entityId')).toBe(
      'consolidated-view-entity-id'
    )
    expect(config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')).toBe(
      'single-front-door-entity-id'
    )
    expect(config.get('auth.entities.GRANTS_UI.entityId')).toBe('sfi-reform-entity-id')
    expect(config.get('auth.entities.LAND_APP_TECH_SPIKES.entityId')).toBe(
      'land-app-tech-spikes-entity-id'
    )
    expect(config.get('kits.internal.connectionCert')).toBe('internal-cert-value')
    expect(config.get('kits.internal.connectionKey')).toBe('internal-key-value')
    expect(config.get('kits.internal.gatewayUrl')).toBe('https://internal.example.com')
    expect(config.get('kits.external.connectionCert')).toBe('external-cert-value')
    expect(config.get('kits.external.connectionKey')).toBe('external-key-value')
    expect(config.get('kits.external.gatewayUrl')).toBe('https://external.example.com')
    expect(config.get('kits.external.personIdOverride')).toBe(123456)
    expect(config.get('kits.disableMTLS')).toBe(true)
    expect(config.get('kits.caCert')).toBe('ca-cert-value')
    expect(config.get('kits.gatewayTimeoutMs')).toBe(2000)
    expect(config.get('kits.keepAliveTimeoutMs')).toBe(15000)
    expect(config.get('kits.requestPageSize')).toBe(50)
    expect(config.get('kits.dalServiceAccountEmail')).toBe('service-account@example.com')
    expect(config.get('hitachi.disableAuth')).toBe(false)
    expect(config.get('hitachi.baseUrl')).toBe('https://hitachi.example.com')
    expect(config.get('hitachi.timeoutMs')).toBe(2500)
    expect(config.get('hitachi.entra.tenantId')).toBe('hitachi-tenant-id')
    expect(config.get('hitachi.entra.clientId')).toBe('hitachi-client-id')
    expect(config.get('hitachi.entra.clientSecret')).toBe('hitachi-client-secret')
    expect(config.get('mongo.mongoUrl')).toBe('mongodb://example.com:27017')
    expect(config.get('mongo.databaseName')).toBe('test-database')
    expect(config.get('mongo.mongoOptions.retryWrites')).toBe(false)
    expect(config.get('mongo.mongoOptions.readPreference')).toBe('secondary')
    expect(config.get('mongo.mongoOptions.timeoutMS')).toBe(4000)
    expect(config.get('mongo.cacheTtlSeconds.customers')).toBe(3600)
    expect(config.get('mongo.cacheTtlSeconds.businesses')).toBe(7200)
  })

  it('should throw an error with any invalid combinations of env vars', async () => {
    // These are in a single test to avoid race conditions when setting env vars
    process.env.DISABLE_AUTH = 'true'
    process.env.KITS_DISABLE_MTLS = 'true'
    let expectedErrors

    // PROXY check
    process.env.ENVIRONMENT = 'dev'
    delete process.env.HTTPS_PROXY
    await expect(loadFreshConfig()).rejects.toEqual(
      new Error('cdp.httpsProxy: must be of type String')
    )
    process.env.HTTPS_PROXY = 'some-proxy'

    // DISABLE_AUTH check
    process.env.DISABLE_AUTH = 'false'
    expectedErrors = [
      'oidc.jwksURI: must be of type String',
      'oidc.timeoutMs: must be an integer',
      'defraId.wellKnownUrl: must be of type String',
      'defraId.timeoutMs: must be an integer',
      'auth.entities.ADMIN.entityId: must be of type String'
    ]
    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
    process.env.DISABLE_AUTH = 'true'

    // KITS_DISABLE_MTLS check
    process.env.KITS_DISABLE_MTLS = 'false'
    expectedErrors = [
      'kits.internal.connectionCert: must be of type String',
      'kits.internal.connectionKey: must be of type String',
      'kits.external.connectionCert: must be of type String',
      'kits.external.connectionKey: must be of type String'
    ]
    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
    process.env.KITS_DISABLE_MTLS = 'true'

    // HITACHI_DISABLE_AUTH check
    process.env.HITACHI_DISABLE_AUTH = 'false'
    delete process.env.HITACHI_ENTRA_TENANT_ID
    delete process.env.HITACHI_ENTRA_CLIENT_ID
    delete process.env.HITACHI_ENTRA_CLIENT_SECRET
    expectedErrors = [
      'hitachi.entra.tenantId: must be of type String',
      'hitachi.entra.clientId: must be of type String',
      'hitachi.entra.clientSecret: must be of type String'
    ]
    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
    process.env.HITACHI_DISABLE_AUTH = 'true'

    // KITS_DAL_SERVICE_ACCOUNT_EMAIL check
    const dalServiceAccountEmail = process.env.KITS_DAL_SERVICE_ACCOUNT_EMAIL
    delete process.env.KITS_DAL_SERVICE_ACCOUNT_EMAIL
    expectedErrors = ['kits.dalServiceAccountEmail: must be of type String']
    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
    process.env.KITS_DAL_SERVICE_ACCOUNT_EMAIL = dalServiceAccountEmail
  })

  it('should throw on invalid values', async () => {
    process.env.NODE_ENV = 'invalid'
    await expect(loadFreshConfig()).rejects.toThrow(
      'nodeEnv: must be one of the possible values: ["production","development","test"]: value was "invalid"'
    )
  })

  it('should require the HTTPS_PROXY on CDP, i.e. when ENVIRONMENT is set', async () => {
    process.env.ENVIRONMENT = 'dev'
    delete process.env.HTTPS_PROXY
    await expect(loadFreshConfig()).rejects.toEqual(
      new Error('cdp.httpsProxy: must be of type String')
    )
  })

  it('should allow optional fields to be unset', async () => {
    const { config } = await loadFreshConfig()

    expect(() => config.set('oidc.timeoutMs', null)).not.toThrow()
    expect(() => config.set('oidc.jwksURI', null)).not.toThrow()
    expect(() => config.set('defraId.wellKnownUrl', null)).not.toThrow()
    expect(() => config.set('defraId.timeoutMs', null)).not.toThrow()
    expect(() => config.set('kits.internal.connectionCert', null)).not.toThrow()
    expect(() => config.set('kits.internal.connectionKey', null)).not.toThrow()
    expect(() => config.set('kits.external.connectionCert', null)).not.toThrow()
    expect(() => config.set('kits.external.connectionKey', null)).not.toThrow()
    expect(() => config.set('auth.entities.ADMIN', null)).not.toThrow()
  })

  it('should unpack base64 encoded config values', async () => {
    process.env.KITS_DISABLE_MTLS = 'false'
    process.env.KITS_INTERNAL_CONNECTION_CERT = Buffer.from('internal-cert').toString('base64')
    process.env.KITS_INTERNAL_CONNECTION_KEY = Buffer.from('internal-key').toString('base64')
    process.env.KITS_EXTERNAL_CONNECTION_CERT = Buffer.from('external-cert').toString('base64')
    process.env.KITS_EXTERNAL_CONNECTION_KEY = Buffer.from('external-key').toString('base64')
    process.env.KITS_CA_CERT = Buffer.from('ca-cert').toString('base64')

    const { config } = await loadFreshConfig()
    expect(config.internalMTLS).toEqual({
      cert: 'internal-cert',
      key: 'internal-key',
      ca: 'ca-cert'
    })
    expect(config.externalMTLS).toEqual({
      cert: 'external-cert',
      key: 'external-key',
      ca: 'ca-cert'
    })
  })

  describe('auth settings', () => {
    beforeEach(() => {
      process.env.DISABLE_AUTH = 'false'
      process.env.KITS_INTERNAL_CONNECTION_CERT = 'internal-cert'
      process.env.KITS_INTERNAL_CONNECTION_KEY = 'internal-key'
      process.env.KITS_EXTERNAL_CONNECTION_CERT = 'external-cert'
      process.env.KITS_EXTERNAL_CONNECTION_KEY = 'external-key'
      process.env.OIDC_JWKS_URI = 'https://example.com/jwks'
      process.env.OIDC_JWKS_TIMEOUT_MS = '5000'
      process.env.DEFRA_ID_WELL_KNOWN_URL = 'https://example.com/defra-id-well-known'
      process.env.DEFRA_ID_TIMEOUT_MS = '4500'
    })

    it('should have authorisedEntities config matching .env.test setup, with names', async () => {
      process.env.ADMIN_ENTITY_ID = 'some-entity-id'
      const { authorisedEntities } = await loadFreshConfig()

      expect(authorisedEntities).toStrictEqual({
        'some-entity-id': { entityId: 'some-entity-id', authName: 'ADMIN', serviceName: 'admin' },
        'consolidated-view-entity-id': {
          entityId: 'consolidated-view-entity-id',
          authName: 'CONSOLIDATED_VIEW',
          serviceName: 'consolidated-view'
        },
        'land-grants-api-entity-id': {
          entityId: 'land-grants-api-entity-id',
          authName: 'LAND_GRANTS_API',
          serviceName: 'land-grants-api'
        },
        'sfi-reform-entity-id': {
          entityId: 'sfi-reform-entity-id',
          authName: 'GRANTS_UI',
          serviceName: 'sfi-reform'
        },
        'single-front-door-entity-id': {
          entityId: 'single-front-door-entity-id',
          authName: 'SINGLE_FRONT_DOOR',
          serviceName: 'single-front-door'
        },
        'land-app-tech-spikes-entity-id': {
          entityId: 'land-app-tech-spikes-entity-id',
          authName: 'LAND_APP_TECH_SPIKES',
          serviceName: 'land-app-tech-spikes-api'
        }
      })
    })

    describe('ALL entity config MUST be set with auth enabled to allow consumer access', () => {
      it.each([
        'ADMIN',
        'CONSOLIDATED_VIEW',
        'SINGLE_FRONT_DOOR',
        'LAND_GRANTS_API',
        'GRANTS_UI',
        'LAND_APP_TECH_SPIKES'
      ])('should throw an error if the %s entity config is missing', async (entity) => {
        process.env.ENVIRONMENT = 'test'
        delete process.env[`${entity}_ENTITY_ID`]
        await expect(loadFreshConfig()).rejects.toThrow(
          `auth.entities.${entity}.entityId: must be of type String`
        )
      })

      it.each(['ADMIN', 'CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR', 'GRANTS_UI'])(
        'should throw an error if the %s entity config is missing from PROD config',
        async (entity) => {
          process.env.ENVIRONMENT = 'test'
          delete process.env[`${entity}_ENTITY_ID`]
          await expect(loadFreshConfig()).rejects.toThrow(
            `auth.entities.${entity}.entityId: must be of type String`
          )
        }
      )
    })
  })
})

describe('dummy Defra ID CRN to SBI mapping', () => {
  afterAll(() => {
    process.env = existingEnvVars
  })

  beforeEach(() => {
    process.env.DISABLE_AUTH = 'true'
    process.env.KITS_DISABLE_MTLS = 'true'
    process.env.HITACHI_DISABLE_AUTH = 'true'
    process.env.HTTPS_PROXY = 'some-proxy'
    delete process.env.ENVIRONMENT
    delete process.env.DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING
  })

  it('is empty when unset', async () => {
    const { dummyCrnToSbiMapping } = await loadFreshConfig()
    expect(dummyCrnToSbiMapping).toEqual(new Map())
  })

  it('rejects a malformed value at startup', async () => {
    process.env.DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING = 'not-a-mapping'
    await expect(loadFreshConfig()).rejects.toThrow(
      'Invalid DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING entry 1'
    )
  })

  it.each([undefined, 'dev', 'test'])('is allowed when ENVIRONMENT is %s', async (environment) => {
    if (environment) {
      process.env.ENVIRONMENT = environment
    }
    process.env.DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING = '9100000001:810000000'

    const { dummyCrnToSbiMapping } = await loadFreshConfig()

    expect(dummyCrnToSbiMapping).toEqual(new Map([['9100000001', new Set(['810000000'])]]))
  })

  it.each(['ext-test', 'perf-test', 'prod'])(
    'prevents startup when ENVIRONMENT is %s',
    async (environment) => {
      process.env.ENVIRONMENT = environment
      process.env.DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING = '9100000001:810000000'

      await expect(loadFreshConfig()).rejects.toThrow(
        `DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING must not be set in the ${environment} environment`
      )
    }
  )
})

describe('decodeBase64Config', () => {
  it('should decode base64 strings from config', async () => {
    const encodedString = Buffer.from('test-string').toString('base64')
    const decoded = decodeBase64Config(encodedString)
    expect(decoded).toBe('test-string')
  })
})
