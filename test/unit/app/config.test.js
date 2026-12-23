import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { decodeBase64Config } from '../../../app/config.js'

const loadFreshConfig = async () => {
  vi.resetModules()
  return await import('../../../app/config.js')
}

const consumerIdentities = {
  ADMIN: {
    entityId: '10000000-0000-4000-8000-000000000001',
    servicePrincipalId: '20000000-0000-4000-8000-000000000001'
  },
  CONSOLIDATED_VIEW: {
    entityId: '10000000-0000-4000-8000-000000000002',
    servicePrincipalId: '20000000-0000-4000-8000-000000000002'
  },
  SINGLE_FRONT_DOOR: {
    entityId: '10000000-0000-4000-8000-000000000003',
    adGroupId: '10000000-0000-4000-8000-000000000003',
    servicePrincipalId: '20000000-0000-4000-8000-000000000003'
  },
  GRANTS_UI: {
    entityId: '10000000-0000-4000-8000-000000000004',
    adGroupId: '30000000-0000-4000-8000-000000000004',
    servicePrincipalId: '20000000-0000-4000-8000-000000000004'
  },
  LAND_GRANTS_API: {
    entityId: '10000000-0000-4000-8000-000000000005',
    servicePrincipalId: '20000000-0000-4000-8000-000000000005'
  },
  LAND_APP_TECH_SPIKES: {
    entityId: '10000000-0000-4000-8000-000000000006',
    servicePrincipalId: '20000000-0000-4000-8000-000000000006'
  }
}

const stubConsumerIdentities = () => {
  for (const [name, identity] of Object.entries(consumerIdentities)) {
    vi.stubEnv(`${name}_ENTITY_ID`, identity.entityId)
    vi.stubEnv(`${name}_AD_GROUP_ID`, identity.adGroupId)
    vi.stubEnv(`${name}_SERVICE_PRINCIPAL_ID`, identity.servicePrincipalId)
  }
}

const unsetConsumerIdentities = () => {
  for (const name of Object.keys(consumerIdentities)) {
    vi.stubEnv(`${name}_ENTITY_ID`, undefined)
    vi.stubEnv(`${name}_AD_GROUP_ID`, undefined)
    vi.stubEnv(`${name}_SERVICE_PRINCIPAL_ID`, undefined)
    vi.stubEnv(`${name}_SERVICE_ACCOUNT_EMAIL`, undefined)
  }
}

const stubEnabledAuthentication = () => {
  vi.stubEnv('DISABLE_AUTH', 'false')
  vi.stubEnv('OIDC_TENANT_ID', '11111111-2222-4333-8444-555555555555')
  vi.stubEnv('OIDC_AUDIENCES', 'api://appid,api://dal')
  vi.stubEnv('OIDC_TIMEOUT_MS', '5000')
  vi.stubEnv('DEFRA_ID_WELL_KNOWN_URL', 'https://example.com/defra-id-well-known')
  vi.stubEnv('DEFRA_ID_ISSUER', 'https://defra-id.example.test')
  vi.stubEnv('DEFRA_ID_TIMEOUT_MS', '4500')

  stubConsumerIdentities()
}

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('config', () => {
  beforeEach(() => {
    const unsetVariables = [
      'NODE_ENV',
      'ENVIRONMENT',
      'HTTPS_PROXY',
      'DISABLE_PROXY',
      'PORT',
      'LOG_LEVEL',
      'SERVICE_VERSION',
      'GRAPHQL_DASHBOARD_ENABLED',
      'KITS_REQUEST_PAGE_SIZE',
      'KITS_INTERNAL_CONNECTION_CERT',
      'KITS_INTERNAL_CONNECTION_KEY',
      'KITS_EXTERNAL_CONNECTION_CERT',
      'KITS_EXTERNAL_CONNECTION_KEY',
      'KITS_CA_CERT',
      'OIDC_TENANT_ID',
      'OIDC_AUDIENCES',
      'OIDC_TIMEOUT_MS',
      'DEFRA_ID_WELL_KNOWN_URL',
      'DEFRA_ID_ISSUER',
      'DEFRA_ID_TIMEOUT_MS',
      'HITACHI_ENTRA_TENANT_ID',
      'HITACHI_ENTRA_CLIENT_ID',
      'HITACHI_ENTRA_CLIENT_SECRET',
      'DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING'
    ]

    for (const name of unsetVariables) {
      vi.stubEnv(name, undefined)
    }

    unsetConsumerIdentities()

    vi.stubEnv('DISABLE_AUTH', 'true')
    vi.stubEnv('KITS_DISABLE_MTLS', 'true')
    vi.stubEnv('HITACHI_DISABLE_AUTH', 'true')
  })

  test('should have default values when optional env vars are unset', async () => {
    const { config, authorisedEntities } = await loadFreshConfig()

    expect(config.get('nodeEnv')).toBe('production')
    expect(config.get('cdp.env')).toBe(null)
    expect(config.get('cdp.httpsProxy')).toBe(null)
    expect(config.get('port')).toBe(3000)
    expect(config.get('logLevel')).toBe('info')
    expect(config.get('auth.disabled')).toBe(true)
    expect(config.get('auth.entities.ADMIN.entityId')).toBe(null)
    expect(config.get('auth.entities.ADMIN.adGroupId')).toBeNull()
    expect(config.get('auth.entities.ADMIN.servicePrincipalId')).toBeNull()
    expect(config.get('auth.entities.ADMIN.serviceAccountEmail')).toBeNull()
    expect(config.get('graphqlDashboardEnabled')).toBe(false)
    expect(config.get('serviceVersion')).toBe(null)
    expect(config.get('kits.requestPageSize')).toBe(100)
    expect(config.get('kits.disableMTLS')).toBe(true)
    expect(config.get('kits.internal.connectionCert')).toBe(null)
    expect(config.get('kits.internal.connectionKey')).toBe(null)
    expect(config.get('kits.external.connectionCert')).toBe(null)
    expect(config.get('kits.external.connectionKey')).toBe(null)
    expect(config.get('oidc.tenantId')).toBe(null)
    expect(config.get('oidc.audiences')).toBe(null)
    expect(config.get('oidc.timeoutMs')).toBe(null)
    expect(config.get('defraId.wellKnownUrl')).toBe(null)
    expect(config.get('defraId.issuer')).toBe(null)
    expect(config.get('defraId.timeoutMs')).toBe(null)
    expect(authorisedEntities).toEqual({})
  })

  test('should read values from the environment when supplied', async () => {
    stubEnabledAuthentication()

    vi.stubEnv('NODE_ENV', 'development')
    vi.stubEnv('ENVIRONMENT', 'test')
    vi.stubEnv('HTTPS_PROXY', 'http://proxy.example.com')
    vi.stubEnv('PORT', '4000')
    vi.stubEnv('LOG_LEVEL', 'debug')
    vi.stubEnv('GRAPHQL_DASHBOARD_ENABLED', 'true')
    vi.stubEnv('DAL_REQUEST_TIMEOUT_MS', '1500')
    vi.stubEnv('SERVICE_VERSION', '1.2.3')

    vi.stubEnv('KITS_INTERNAL_CONNECTION_CERT', 'internal-cert-value')
    vi.stubEnv('KITS_INTERNAL_CONNECTION_KEY', 'internal-key-value')
    vi.stubEnv('KITS_INTERNAL_GATEWAY_URL', 'https://internal.example.com')
    vi.stubEnv('KITS_EXTERNAL_CONNECTION_CERT', 'external-cert-value')
    vi.stubEnv('KITS_EXTERNAL_CONNECTION_KEY', 'external-key-value')
    vi.stubEnv('KITS_EXTERNAL_GATEWAY_URL', 'https://external.example.com')
    vi.stubEnv('KIT_EXT_PERSON_ID_OVERRIDE', '123456')
    vi.stubEnv('KITS_CA_CERT', 'ca-cert-value')
    vi.stubEnv('KITS_GATEWAY_TIMEOUT_MS', '2000')
    vi.stubEnv('KITS_REQUEST_PAGE_SIZE', '50')
    vi.stubEnv('KITS_DAL_SERVICE_ACCOUNT_EMAIL', 'service-account@example.com')

    vi.stubEnv('HITACHI_DISABLE_AUTH', 'false')
    vi.stubEnv('HITACHI_BASE_URL', 'https://hitachi.example.com')
    vi.stubEnv('HITACHI_TIMEOUT_MS', '2500')
    vi.stubEnv('HITACHI_ENTRA_TENANT_ID', 'hitachi-tenant-id')
    vi.stubEnv('HITACHI_ENTRA_CLIENT_ID', 'hitachi-client-id')
    vi.stubEnv('HITACHI_ENTRA_CLIENT_SECRET', 'hitachi-client-secret')

    vi.stubEnv('MONGO_URI', 'mongodb://example.com:27017')
    vi.stubEnv('MONGO_DATABASE', 'test-database')
    vi.stubEnv('MONGO_RETRY_WRITES', 'false')
    vi.stubEnv('MONGO_READ_PREFERENCE', 'secondary')
    vi.stubEnv('MONGO_TIMEOUT_MS', '4000')
    vi.stubEnv('MONGO_CUSTOMER_CACHE_TTL_SECONDS', '3600')
    vi.stubEnv('MONGO_BUSINESS_CACHE_TTL_SECONDS', '7200')

    const { config } = await loadFreshConfig()

    expect(config.get('nodeEnv')).toBe('development')
    expect(config.get('cdp.env')).toBe('test')
    expect(config.get('cdp.httpsProxy')).toBe('http://proxy.example.com')
    expect(config.get('port')).toBe(4000)
    expect(config.get('logLevel')).toBe('debug')
    expect(config.get('graphqlDashboardEnabled')).toBe(true)
    expect(config.get('requestTimeoutMs')).toBe(1500)
    expect(config.get('serviceVersion')).toBe('1.2.3')

    expect(config.get('oidc.tenantId')).toBe('11111111-2222-4333-8444-555555555555')
    expect(config.get('oidc.audiences')).toEqual(['api://appid', 'api://dal'])
    expect(config.get('oidc.timeoutMs')).toBe(5000)
    expect(config.get('defraId.wellKnownUrl')).toBe('https://example.com/defra-id-well-known')
    expect(config.get('defraId.issuer')).toBe('https://defra-id.example.test')
    expect(config.get('defraId.timeoutMs')).toBe(4500)
    expect(config.get('auth.disabled')).toBe(false)

    expect(config.get('auth.entities.ADMIN.entityId')).toBe(consumerIdentities.ADMIN.entityId)
    expect(config.get('auth.entities.ADMIN.servicePrincipalId')).toBe(
      consumerIdentities.ADMIN.servicePrincipalId
    )
    expect(config.get('auth.entities.CONSOLIDATED_VIEW.entityId')).toBe(
      consumerIdentities.CONSOLIDATED_VIEW.entityId
    )
    expect(config.get('auth.entities.CONSOLIDATED_VIEW.servicePrincipalId')).toBe(
      consumerIdentities.CONSOLIDATED_VIEW.servicePrincipalId
    )
    expect(config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')).toBe(
      consumerIdentities.SINGLE_FRONT_DOOR.entityId
    )
    expect(config.get('auth.entities.SINGLE_FRONT_DOOR.adGroupId')).toBe(
      consumerIdentities.SINGLE_FRONT_DOOR.adGroupId
    )
    expect(config.get('auth.entities.SINGLE_FRONT_DOOR.servicePrincipalId')).toBe(
      consumerIdentities.SINGLE_FRONT_DOOR.servicePrincipalId
    )
    expect(config.get('auth.entities.GRANTS_UI.entityId')).toBe(
      consumerIdentities.GRANTS_UI.entityId
    )
    expect(config.get('auth.entities.GRANTS_UI.adGroupId')).toBe(
      consumerIdentities.GRANTS_UI.adGroupId
    )
    expect(config.get('auth.entities.GRANTS_UI.servicePrincipalId')).toBe(
      consumerIdentities.GRANTS_UI.servicePrincipalId
    )
    expect(config.get('auth.entities.LAND_GRANTS_API.entityId')).toBe(
      consumerIdentities.LAND_GRANTS_API.entityId
    )
    expect(config.get('auth.entities.LAND_GRANTS_API.servicePrincipalId')).toBe(
      consumerIdentities.LAND_GRANTS_API.servicePrincipalId
    )
    expect(config.get('auth.entities.LAND_APP_TECH_SPIKES.entityId')).toBe(
      consumerIdentities.LAND_APP_TECH_SPIKES.entityId
    )
    expect(config.get('auth.entities.LAND_APP_TECH_SPIKES.servicePrincipalId')).toBe(
      consumerIdentities.LAND_APP_TECH_SPIKES.servicePrincipalId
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

  test('requires trust and mandatory consumer configuration when authentication is enabled', async () => {
    vi.stubEnv('DISABLE_AUTH', 'false')
    vi.stubEnv('ENVIRONMENT', 'dev')
    vi.stubEnv('HTTPS_PROXY', 'http://proxy.example.com')

    const expectedErrors = [
      'oidc.tenantId: Must be a valid UUID',
      'oidc.audiences: Must be a comma-separated list of audiences',
      'oidc.timeoutMs: must be an integer',
      'defraId.wellKnownUrl: must be of type String',
      'defraId.issuer: Must be a valid HTTP or HTTPS URL',
      'defraId.timeoutMs: must be an integer',
      'auth.entities.ADMIN.entityId: Must be a valid UUID',
      'auth.entities.CONSOLIDATED_VIEW.entityId: Must be a valid UUID',
      'auth.entities.SINGLE_FRONT_DOOR.entityId: Must be a valid UUID',
      'auth.entities.GRANTS_UI.entityId: Must be a valid UUID',
      'auth.entities.LAND_APP_TECH_SPIKES.entityId: Must be a valid UUID'
    ]

    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
  })

  test('requires certificates and keys when KITS mTLS is enabled', async () => {
    vi.stubEnv('KITS_DISABLE_MTLS', 'false')

    const expectedErrors = [
      'kits.internal.connectionCert: must be of type String',
      'kits.internal.connectionKey: must be of type String',
      'kits.external.connectionCert: must be of type String',
      'kits.external.connectionKey: must be of type String'
    ]

    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
  })

  test('requires Entra configuration when Hitachi authentication is enabled', async () => {
    vi.stubEnv('HITACHI_DISABLE_AUTH', 'false')

    const expectedErrors = [
      'hitachi.entra.tenantId: must be of type String',
      'hitachi.entra.clientId: must be of type String',
      'hitachi.entra.clientSecret: must be of type String'
    ]

    await expect(loadFreshConfig()).rejects.toEqual(new Error(expectedErrors.join('\n')))
  })

  test('requires the KITS DAL service account email', async () => {
    vi.stubEnv('KITS_DAL_SERVICE_ACCOUNT_EMAIL', undefined)

    await expect(loadFreshConfig()).rejects.toEqual(
      new Error('kits.dalServiceAccountEmail: must be of type String')
    )
  })

  test('should throw on invalid values', async () => {
    vi.stubEnv('NODE_ENV', 'invalid')
    await expect(loadFreshConfig()).rejects.toThrow(
      'nodeEnv: must be one of the possible values: ["production","development","test"]: value was "invalid"'
    )
  })

  test('should require the HTTPS_PROXY on CDP, i.e. when ENVIRONMENT is set', async () => {
    vi.stubEnv('ENVIRONMENT', 'dev')
    vi.stubEnv('HTTPS_PROXY', undefined)

    await expect(loadFreshConfig()).rejects.toEqual(
      new Error('cdp.httpsProxy: must be of type String')
    )
  })

  test('should unpack base64 encoded config values', async () => {
    vi.stubEnv('KITS_DISABLE_MTLS', 'false')
    vi.stubEnv('KITS_INTERNAL_CONNECTION_CERT', Buffer.from('internal-cert').toString('base64'))
    vi.stubEnv('KITS_INTERNAL_CONNECTION_KEY', Buffer.from('internal-key').toString('base64'))
    vi.stubEnv('KITS_EXTERNAL_CONNECTION_CERT', Buffer.from('external-cert').toString('base64'))
    vi.stubEnv('KITS_EXTERNAL_CONNECTION_KEY', Buffer.from('external-key').toString('base64'))
    vi.stubEnv('KITS_CA_CERT', Buffer.from('ca-cert').toString('base64'))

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
      stubEnabledAuthentication()
      vi.stubEnv('ENVIRONMENT', 'test')
      vi.stubEnv('HTTPS_PROXY', 'http://proxy.example.com')
    })

    test('builds authorised entities from configured consumer identities', async () => {
      const { authorisedEntities } = await loadFreshConfig()

      expect(authorisedEntities).toStrictEqual({
        '10000000-0000-4000-8000-000000000001': {
          entityId: '10000000-0000-4000-8000-000000000001',
          authName: 'ADMIN',
          serviceName: 'admin',
          authType: 'application',
          servicePrincipalId: '20000000-0000-4000-8000-000000000001'
        },
        '10000000-0000-4000-8000-000000000002': {
          entityId: '10000000-0000-4000-8000-000000000002',
          authName: 'CONSOLIDATED_VIEW',
          serviceName: 'consolidated-view',
          authType: 'application',
          servicePrincipalId: '20000000-0000-4000-8000-000000000002'
        },
        '10000000-0000-4000-8000-000000000003': {
          entityId: '10000000-0000-4000-8000-000000000003',
          authName: 'SINGLE_FRONT_DOOR',
          serviceName: 'single-front-door',
          authType: 'group',
          servicePrincipalId: null
        },
        '10000000-0000-4000-8000-000000000004': {
          entityId: '10000000-0000-4000-8000-000000000004',
          authName: 'GRANTS_UI',
          serviceName: 'sfi-reform',
          authType: 'application',
          servicePrincipalId: '20000000-0000-4000-8000-000000000004'
        },
        '10000000-0000-4000-8000-000000000005': {
          entityId: '10000000-0000-4000-8000-000000000005',
          authName: 'LAND_GRANTS_API',
          serviceName: 'land-grants-api',
          authType: 'application',
          servicePrincipalId: '20000000-0000-4000-8000-000000000005'
        },
        '10000000-0000-4000-8000-000000000006': {
          entityId: '10000000-0000-4000-8000-000000000006',
          authName: 'LAND_APP_TECH_SPIKES',
          serviceName: 'land-app-tech-spikes-api',
          authType: 'application',
          servicePrincipalId: '20000000-0000-4000-8000-000000000006'
        }
      })
    })

    test('configures service account emails independently for each consumer', async () => {
      const serviceAccountEmail = 'robot-account.land-grants-api@example.com'

      vi.stubEnv('LAND_GRANTS_API_SERVICE_ACCOUNT_EMAIL', serviceAccountEmail)

      const { config } = await loadFreshConfig()

      expect(config.get('auth.entities.LAND_GRANTS_API.serviceAccountEmail')).toBe(
        serviceAccountEmail
      )
      expect(config.get('auth.entities.CONSOLIDATED_VIEW.serviceAccountEmail')).toBeNull()
    })

    describe('consumer trust configuration', () => {
      beforeEach(() => {
        vi.stubEnv('ADMIN_ENTITY_ID', '10000000-0000-4000-8000-000000000001')
      })

      test('stores the trusted tenant ID in canonical form', async () => {
        const tenantId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

        vi.stubEnv('OIDC_TENANT_ID', tenantId.toUpperCase())

        const { config } = await loadFreshConfig()

        expect(config.get('oidc.tenantId')).toBe(tenantId)
      })

      test.each(['', 'invalid-tenant', 'common', 'organizations'])(
        'rejects invalid tenant configuration: %s',
        async (tenantId) => {
          vi.stubEnv('OIDC_TENANT_ID', tenantId)

          await expect(loadFreshConfig()).rejects.toThrow('oidc.tenantId: Must be a valid UUID')
        }
      )

      test.each([
        ['api://dal', ['api://dal']],
        ['api://dal,api://other', ['api://dal', 'api://other']],
        [' api://dal, api://other ', ['api://dal', 'api://other']],
        ['API://DAL', ['API://DAL']],
        ['11111111-2222-4333-8444-555555555555', ['11111111-2222-4333-8444-555555555555']]
      ])('stores configured audiences as an array: %s', async (value, expected) => {
        vi.stubEnv('OIDC_AUDIENCES', value)

        const { config } = await loadFreshConfig()

        expect(config.get('oidc.audiences')).toEqual(expected)
      })

      test.each(['', ' ', 'api://dal,', 'api://dal,,api://other'])(
        'rejects invalid audience configuration: %j',
        async (audiences) => {
          vi.stubEnv('OIDC_AUDIENCES', audiences)

          await expect(loadFreshConfig()).rejects.toThrow(
            'oidc.audiences: Must be a comma-separated list of audiences'
          )
        }
      )
    })

    describe('Defra ID trust configuration', () => {
      beforeEach(() => {
        vi.stubEnv('DISABLE_AUTH', 'false')
        vi.stubEnv('DEFRA_ID_ISSUER', 'https://defra-id.example.test')
      })

      test('requires an issuer when authentication is enabled', async () => {
        vi.stubEnv('DEFRA_ID_ISSUER', undefined)

        await expect(loadFreshConfig()).rejects.toThrow('defraId.issuer')
      })

      test.each(['', 'not-a-url', 'ftp://defra-id.example.test'])(
        'rejects an invalid issuer: %s',
        async (issuer) => {
          vi.stubEnv('DEFRA_ID_ISSUER', issuer)

          await expect(loadFreshConfig()).rejects.toThrow('defraId.issuer')
        }
      )

      test('allows the issuer to be omitted when authentication is disabled', async () => {
        vi.stubEnv('DISABLE_AUTH', 'true')
        vi.stubEnv('DEFRA_ID_ISSUER', undefined)

        const { config } = await loadFreshConfig()

        expect(config.get('defraId.issuer')).toBeNull()
      })

      test.each([
        'https://defra-id.example.test',
        'https://defra-id.example.test/',
        'https://defra-id.example.test/SomePath/',
        'https://defra-id.example.test:443'
      ])('preserves the exact issuer identifier: %s', async (issuer) => {
        vi.stubEnv('DEFRA_ID_ISSUER', issuer)

        const { config } = await loadFreshConfig()

        expect(config.get('defraId.issuer')).toBe(issuer)
      })
    })

    describe('consumer identity configuration', () => {
      const adminId = consumerIdentities.ADMIN.entityId
      const adminPrincipalId = consumerIdentities.ADMIN.servicePrincipalId
      const groupId = '30000000-0000-4000-8000-000000000001'

      test('requires a service principal ID for application-based authorisation', async () => {
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', undefined)

        await expect(loadFreshConfig()).rejects.toThrow(
          'ADMIN_SERVICE_PRINCIPAL_ID must be configured'
        )
      })

      test('does not require a service principal ID for group-based authorisation', async () => {
        vi.stubEnv('ADMIN_ENTITY_ID', groupId)
        vi.stubEnv('ADMIN_AD_GROUP_ID', groupId)
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', undefined)

        const { authorisedEntities } = await loadFreshConfig()

        expect(authorisedEntities[groupId]).toStrictEqual({
          entityId: groupId,
          authName: 'ADMIN',
          serviceName: 'admin',
          authType: 'group',
          servicePrincipalId: null
        })
      })

      test('ignores inactive service principal configuration for a group', async () => {
        vi.stubEnv('ADMIN_ENTITY_ID', groupId)
        vi.stubEnv('ADMIN_AD_GROUP_ID', groupId)
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', adminPrincipalId)

        const { authorisedEntities } = await loadFreshConfig()

        expect(authorisedEntities[groupId]).toMatchObject({
          authType: 'group',
          servicePrincipalId: null
        })
      })

      test('ignores inactive group configuration for an application', async () => {
        vi.stubEnv('ADMIN_AD_GROUP_ID', groupId)

        const { authorisedEntities } = await loadFreshConfig()

        expect(authorisedEntities[adminId]).toMatchObject({
          authType: 'application',
          servicePrincipalId: adminPrincipalId
        })

        expect(authorisedEntities).not.toHaveProperty(groupId)
      })

      test.each([
        ['ENTITY_ID', 'entityId', 'invalid-uuid'],
        ['AD_GROUP_ID', 'adGroupId', 'invalid-uuid'],
        ['SERVICE_PRINCIPAL_ID', 'servicePrincipalId', 'invalid-uuid'],
        ['SERVICE_PRINCIPAL_ID', 'servicePrincipalId', '']
      ])('rejects malformed %s configuration: %j (%j)', async (suffix, property, value) => {
        vi.stubEnv(`ADMIN_${suffix}`, value)

        await expect(loadFreshConfig()).rejects.toThrow(
          `auth.entities.ADMIN.${property}: Must be a valid UUID`
        )
      })

      test('rejects a malformed inactive service principal ID for a group', async () => {
        vi.stubEnv('ADMIN_ENTITY_ID', groupId)
        vi.stubEnv('ADMIN_AD_GROUP_ID', groupId)
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', 'invalid-uuid')

        await expect(loadFreshConfig()).rejects.toThrow(
          'auth.entities.ADMIN.servicePrincipalId: Must be a valid UUID'
        )
      })

      test('does not authorise an unconfigured consumer with retained auxiliary configuration', async () => {
        vi.stubEnv('ENVIRONMENT', 'prod')
        vi.stubEnv('HTTPS_PROXY', 'http://proxy.example.com')
        vi.stubEnv('LAND_GRANTS_API_ENTITY_ID', undefined)
        vi.stubEnv('LAND_GRANTS_API_AD_GROUP_ID', groupId)

        const { authorisedEntities } = await loadFreshConfig()

        expect(authorisedEntities).not.toHaveProperty(groupId)
        expect(
          Object.values(authorisedEntities).some((entity) => entity.authName === 'LAND_GRANTS_API')
        ).toBe(false)
      })

      test.each([false, true])(
        'rejects duplicate active entity IDs with different case: %s',
        async (differentCase) => {
          const entityId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

          vi.stubEnv('ADMIN_ENTITY_ID', entityId)
          vi.stubEnv(
            'CONSOLIDATED_VIEW_ENTITY_ID',
            differentCase ? entityId.toUpperCase() : entityId
          )

          await expect(loadFreshConfig()).rejects.toThrow(
            'Duplicate authorised entity ID configured for CONSOLIDATED_VIEW'
          )
        }
      )

      test('selects group authorisation irrespective of UUID case', async () => {
        const groupId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'

        vi.stubEnv('ADMIN_ENTITY_ID', groupId)
        vi.stubEnv('ADMIN_AD_GROUP_ID', groupId.toUpperCase())
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', undefined)

        const { config, authorisedEntities } = await loadFreshConfig()

        expect(config.get('auth.entities.ADMIN.adGroupId')).toBe(groupId)

        expect(authorisedEntities[groupId]).toStrictEqual({
          entityId: groupId,
          authName: 'ADMIN',
          serviceName: 'admin',
          authType: 'group',
          servicePrincipalId: null
        })
      })

      test('stores application and service principal IDs in canonical form', async () => {
        const entityId = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee'
        const principalId = 'bbbbbbbb-cccc-4ddd-8eee-ffffffffffff'

        vi.stubEnv('ADMIN_ENTITY_ID', entityId.toUpperCase())
        vi.stubEnv('ADMIN_SERVICE_PRINCIPAL_ID', principalId.toUpperCase())

        const { config, authorisedEntities } = await loadFreshConfig()

        expect(config.get('auth.entities.ADMIN.entityId')).toBe(entityId)
        expect(config.get('auth.entities.ADMIN.servicePrincipalId')).toBe(principalId)

        expect(authorisedEntities[entityId]).toStrictEqual({
          entityId,
          authName: 'ADMIN',
          serviceName: 'admin',
          authType: 'application',
          servicePrincipalId: principalId
        })
      })
    })

    describe('environment-specific consumer requirements', () => {
      const consumerRequirements = {
        dev: [
          'ADMIN',
          'CONSOLIDATED_VIEW',
          'SINGLE_FRONT_DOOR',
          'GRANTS_UI',
          'LAND_APP_TECH_SPIKES'
        ],
        test: [
          'ADMIN',
          'CONSOLIDATED_VIEW',
          'SINGLE_FRONT_DOOR',
          'GRANTS_UI',
          'LAND_GRANTS_API',
          'LAND_APP_TECH_SPIKES'
        ],
        'ext-test': ['ADMIN', 'CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR', 'LAND_APP_TECH_SPIKES'],
        'perf-test': ['ADMIN', 'CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR'],
        prod: ['ADMIN', 'CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR', 'GRANTS_UI']
      }

      const requiredConsumers = Object.entries(consumerRequirements).flatMap(
        ([environment, consumers]) => consumers.map((consumer) => [environment, consumer])
      )

      const optionalConsumers = Object.entries(consumerRequirements).flatMap(
        ([environment, consumers]) =>
          Object.keys(consumerIdentities)
            .filter((consumer) => !consumers.includes(consumer))
            .map((consumer) => [environment, consumer])
      )

      test.each(requiredConsumers)(
        'requires %s configuration for consumer %s',
        async (environment, consumer) => {
          vi.stubEnv('ENVIRONMENT', environment)
          vi.stubEnv(`${consumer}_ENTITY_ID`, undefined)

          await expect(loadFreshConfig()).rejects.toEqual(
            new Error(`auth.entities.${consumer}.entityId: Must be a valid UUID`)
          )
        }
      )

      test.each(optionalConsumers)(
        'allows %s configuration without consumer %s',
        async (environment, consumer) => {
          vi.stubEnv('ENVIRONMENT', environment)
          vi.stubEnv(`${consumer}_ENTITY_ID`, undefined)

          const { config, authorisedEntities } = await loadFreshConfig()

          expect(config.get(`auth.entities.${consumer}.entityId`)).toBeNull()

          expect(authorisedEntities).not.toHaveProperty(consumerIdentities[consumer].entityId)
        }
      )
    })
  })
})

describe('dummy Defra ID CRN to SBI mapping', () => {
  beforeEach(() => {
    vi.stubEnv('DISABLE_AUTH', 'true')
    vi.stubEnv('KITS_DISABLE_MTLS', 'true')
    vi.stubEnv('HITACHI_DISABLE_AUTH', 'true')
    vi.stubEnv('HTTPS_PROXY', 'some-proxy')
    vi.stubEnv('ENVIRONMENT', undefined)
    vi.stubEnv('DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING', undefined)
  })

  test('is empty when unset', async () => {
    const { dummyCrnToSbiMapping } = await loadFreshConfig()
    expect(dummyCrnToSbiMapping).toEqual(new Map())
  })

  test('rejects a malformed value at startup', async () => {
    vi.stubEnv('DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING', 'not-a-mapping')
    await expect(loadFreshConfig()).rejects.toThrow(
      'Invalid DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING entry 1'
    )
  })

  test.each([undefined, 'dev', 'test'])('is allowed when ENVIRONMENT is %s', async (environment) => {
    if (environment) {
      vi.stubEnv('ENVIRONMENT', environment)
    }
    vi.stubEnv('DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING', '9100000001:810000000')

    const { dummyCrnToSbiMapping } = await loadFreshConfig()

    expect(dummyCrnToSbiMapping).toEqual(new Map([['9100000001', new Set(['810000000'])]]))
  })

  test.each(['ext-test', 'perf-test', 'prod'])(
    'prevents startup when ENVIRONMENT is %s',
    async (environment) => {
      vi.stubEnv('ENVIRONMENT', environment)
      vi.stubEnv('DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING', '9100000001:810000000')

      await expect(loadFreshConfig()).rejects.toThrow(
        `DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING must not be set in the ${environment} environment`
      )
    }
  )
})

describe('deep health check', () => {
  beforeEach(() => {
    vi.stubEnv('DISABLE_AUTH', 'true')
    vi.stubEnv('KITS_DISABLE_MTLS', 'true')
    vi.stubEnv('HITACHI_DISABLE_AUTH', 'true')
    vi.stubEnv('ENVIRONMENT', undefined)
    vi.stubEnv('HEALTH_DEEP_ENABLED', undefined)
    vi.stubEnv('HEALTH_DEEP_PROBES', undefined)
    vi.stubEnv('HEALTH_DEEP_MIN_INTERVAL_SECONDS', undefined)
  })

  test('is disabled by default and runs the built-in probes every 5 minutes at most', async () => {
    const { config } = await loadFreshConfig()

    expect(config.get('health.deep.enabled')).toBe(false)
    expect(config.get('health.deep.probes')).toEqual([
      'mongo',
      'jwks',
      'defra-id',
      'rp-internal',
      'rp-external',
      'hitachi'
    ])
    expect(config.get('health.deep.minIntervalSeconds')).toBe(300)
  })

  test('reads the settings and probes from the environment', async () => {
    const probe = {
      name: 'rp-update-person',
      gateway: 'internal',
      method: 'PUT',
      path: 'person/0',
      body: {},
      acceptStatuses: [400]
    }
    vi.stubEnv('HEALTH_DEEP_ENABLED', 'true')
    vi.stubEnv('HEALTH_DEEP_PROBES', JSON.stringify(['mongo', probe]))
    vi.stubEnv('HEALTH_DEEP_MIN_INTERVAL_SECONDS', '60')

    const { config } = await loadFreshConfig()

    expect(config.get('health.deep.enabled')).toBe(true)
    expect(config.get('health.deep.probes')).toEqual(['mongo', probe])
    expect(config.get('health.deep.minIntervalSeconds')).toBe(60)
  })

  test.each([
    ['invalid JSON', 'mongo,jwks', 'Must be a JSON array of health probes'],
    ['an unknown probe', '["redis"]', 'is not a built-in probe'],
    [
      'a probe with no path',
      '[{"name":"x","gateway":"internal","method":"GET","acceptStatuses":[200]}]',
      'path must be'
    ]
  ])('prevents startup with %s', async (_description, value, message) => {
    vi.stubEnv('HEALTH_DEEP_PROBES', value)

    await expect(loadFreshConfig()).rejects.toThrow(message)
  })

  test('accepts a minimum interval of 60 seconds', async () => {
    vi.stubEnv('HEALTH_DEEP_MIN_INTERVAL_SECONDS', '60')

    const { config } = await loadFreshConfig()

    expect(config.get('health.deep.minIntervalSeconds')).toBe(60)
  })

  test.each(['0', '59', '60.5', 'five'])(
    'prevents startup with a minimum interval of %s seconds',
    async (value) => {
      vi.stubEnv('HEALTH_DEEP_MIN_INTERVAL_SECONDS', value)

      await expect(loadFreshConfig()).rejects.toThrow(
        'health.deep.minIntervalSeconds: must be a whole number of at least 60'
      )
    }
  )
})

describe('decodeBase64Config', () => {
  test('should decode base64 strings from config', async () => {
    const encodedString = Buffer.from('test-string').toString('base64')
    const decoded = decodeBase64Config(encodedString)
    expect(decoded).toBe('test-string')
  })
})
