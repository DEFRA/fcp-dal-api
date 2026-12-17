import convict from 'convict'
import { parseDummyCrnToSbiMapping } from './auth/dummy-crn-to-sbi-mapping.js'
import {
  parseHealthProbes,
  validateAudiences,
  validateHealthProbes,
  validateHttpUrl,
  validateUuid
} from './utils/config-validators.js'
import { BUILT_IN_PROBE_NAMES } from './utils/health/probe-names.js'

convict.addFormats({
  uuid: {
    validate: validateUuid,
    coerce: (value) => value.toLowerCase()
  },
  audiences: {
    validate: validateAudiences,
    coerce: (value) => value.split(',').map((audience) => audience.trim())
  },
  healthProbes: {
    validate: validateHealthProbes,
    coerce: parseHealthProbes
  }
})

export const cdpEnvironments = ['dev', 'test', 'ext-test', 'perf-test', 'prod']
const entityConfig = {
  ADMIN: {
    serviceName: 'admin',
    required: true
  },
  CONSOLIDATED_VIEW: {
    serviceName: 'consolidated-view',
    required: true
  },
  SINGLE_FRONT_DOOR: {
    serviceName: 'single-front-door',
    required: true
  },
  GRANTS_UI: {
    serviceName: 'sfi-reform', // NOTE: maintain previous value for log/metrics/dashboard carryover
    // NOTE: grants ui is only on test and prod
    required: !['perf-test', 'ext-test'].includes(process.env.ENVIRONMENT)
  },
  LAND_GRANTS_API: {
    serviceName: 'land-grants-api',
    // NOTE: the land grants api is currently only on test
    required: process.env.ENVIRONMENT === 'test'
  },
  LAND_APP_TECH_SPIKES: {
    serviceName: 'land-app-tech-spikes-api',
    // NOTE: no prod access for the tech spikes, and no need to perf-test
    required: !['perf-test', 'prod'].includes(process.env.ENVIRONMENT)
  }
}

const authEntitySchema = Object.fromEntries(
  Object.entries(entityConfig).map(([key, entity]) => [
    key,
    {
      entityId: {
        doc: `Entra application or AD group ID for ${key}`,
        format: 'uuid',
        default: null,
        nullable: process.env.DISABLE_AUTH === 'true' || !entity.required,
        env: `${key}_ENTITY_ID`
      },
      adGroupId: {
        doc: `Legacy AD group ID for ${key}`,
        format: 'uuid',
        default: null,
        nullable: true,
        env: `${key}_AD_GROUP_ID`
      },
      servicePrincipalId: {
        doc: `Entra service principal Object ID for ${key}`,
        format: 'uuid',
        default: null,
        nullable: true,
        env: `${key}_SERVICE_PRINCIPAL_ID`
      },
      serviceAccountEmail: {
        doc: `Permitted service account email address for ${key}`,
        format: String,
        default: null,
        nullable: true,
        env: `${key}_SERVICE_ACCOUNT_EMAIL`
      },
      authName: {
        doc: 'Name used by the @auth directive',
        format: String,
        default: key
      },
      serviceName: {
        doc: 'Name used to identify the calling service in logs and metrics',
        format: String,
        default: entity.serviceName
      }
    }
  ])
)

export const config = convict({
  nodeEnv: {
    doc: 'The application environment',
    format: ['production', 'development', 'test'],
    default: 'production',
    env: 'NODE_ENV'
  },
  cdp: {
    env: {
      doc: 'CDP environment, automatically set on CDP',
      format: cdpEnvironments,
      default: null,
      nullable: true,
      env: 'ENVIRONMENT'
    },
    httpsProxy: {
      doc: 'CDP HTTPS proxy, NOT automatically set on CDP (it comes from the "default" config)',
      format: String,
      default: null,
      // only nullable locally (no environment) or in docker acceptance tests (explicit opt out via
      // DISABLE_PROXY)
      nullable: !process.env.ENVIRONMENT || process.env.DISABLE_PROXY,
      env: 'HTTPS_PROXY'
    }
  },
  port: {
    doc: 'The port to bind',
    format: 'port',
    default: 3000,
    env: 'PORT'
  },
  logLevel: {
    doc: 'The log level to use',
    format: ['error', 'warn', 'info', 'debug'],
    default: 'info',
    env: 'LOG_LEVEL'
  },
  graphqlDashboardEnabled: {
    doc: 'Enable GraphQL dashboard (the Apollo client UI)',
    format: Boolean,
    default: false,
    env: 'GRAPHQL_DASHBOARD_ENABLED'
  },
  requestTimeoutMs: {
    doc: 'Timeout for DAL requests in milliseconds',
    format: 'int',
    default: null,
    env: 'DAL_REQUEST_TIMEOUT_MS'
  },
  serviceVersion: {
    doc: 'The running version of the DAL service, returned in the x-dal-service-version response header',
    format: String,
    default: null,
    nullable: true,
    env: 'SERVICE_VERSION'
  },
  oidc: {
    tenantId: {
      doc: 'The trusted Entra tenant ID for consumer authentication',
      format: 'uuid',
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'OIDC_TENANT_ID'
    },
    audiences: {
      doc: 'The permitted audiences for consumer access tokens, separated by commas',
      format: 'audiences',
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'OIDC_AUDIENCES'
    },
    timeoutMs: {
      doc: 'Timeout for consumer OIDC discovery and JWKS requests in milliseconds',
      format: 'int',
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'OIDC_TIMEOUT_MS'
    }
  },
  defraId: {
    wellKnownUrl: {
      doc:
        'The Defra Identity well known URL, used to discover the jwks_uri for verifying Defra ID ' +
        'tokens. Required unless DISABLE_AUTH is true, in which case token verification is disabled.',
      format: String,
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'DEFRA_ID_WELL_KNOWN_URL'
    },
    issuer: {
      doc: 'The expected issuer of Defra ID tokens',
      format: validateHttpUrl,
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'DEFRA_ID_ISSUER'
    },
    timeoutMs: {
      doc: 'Timeout of Defra ID well known/JWKS requests in milliseconds',
      format: 'int',
      default: null,
      nullable: process.env.DISABLE_AUTH === 'true',
      env: 'DEFRA_ID_TIMEOUT_MS'
    },
    dummyCrnToSbiMapping: {
      doc:
        'Maps dummy Defra ID CRNs to the SBIs they may access, as a comma separated ' +
        'list of "crn:sbi|sbi" entries. Mapped requests are routed internally as the DAL service ' +
        'account and can only query the listed businesses.  This can only be used in dev and test',
      format: String,
      default: null,
      nullable: true,
      sensitive: true,
      env: 'DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING'
    }
  },
  customer: {
    protectedCrns: {
      doc:
        'Comma separated list of CRNs that are protected from deactivate ' +
        'and lock/unlock operations',
      format: String,
      default: null,
      nullable: true,
      sensitive: true,
      env: 'CUSTOMER_PROTECTED_CRNS'
    }
  },
  auth: {
    entities: authEntitySchema,
    disabled: {
      doc: 'Whether authentication is disabled, used for testing',
      format: Boolean,
      default: false,
      env: 'DISABLE_AUTH'
    }
  },
  kits: {
    internal: {
      connectionCert: {
        doc: 'Base64 encoded mTLS certificate for the KITS internal gateway connection',
        format: String,
        default: null,
        sensitive: true,
        nullable: process.env.KITS_DISABLE_MTLS === 'true',
        env: 'KITS_INTERNAL_CONNECTION_CERT'
      },
      connectionKey: {
        doc: 'Base64 encoded mTLS key for the KITS internal gateway connection',
        format: String,
        default: null,
        sensitive: true,
        nullable: process.env.KITS_DISABLE_MTLS === 'true',
        env: 'KITS_INTERNAL_CONNECTION_KEY'
      },
      gatewayUrl: {
        doc: 'KITS internal gateway URL',
        format: String,
        default: null,
        env: 'KITS_INTERNAL_GATEWAY_URL'
      }
    },
    external: {
      connectionCert: {
        doc: 'Base64 encoded mTLS certificate for the KITS external gateway connection',
        format: String,
        default: null,
        sensitive: true,
        nullable: process.env.KITS_DISABLE_MTLS === 'true',
        env: 'KITS_EXTERNAL_CONNECTION_CERT'
      },
      connectionKey: {
        doc: 'Base64 encoded mTLS key for the KITS external gateway connection',
        format: String,
        default: null,
        sensitive: true,
        nullable: process.env.KITS_DISABLE_MTLS === 'true',
        env: 'KITS_EXTERNAL_CONNECTION_KEY'
      },
      gatewayUrl: {
        doc: 'KITS external gateway URL',
        format: String,
        default: null,
        env: 'KITS_EXTERNAL_GATEWAY_URL'
      },
      personIdOverride: {
        doc:
          'Magic person ID value, used in URL path instead of target person ID which comes ' +
          "from external user's CRN",
        format: 'int',
        default: null,
        env: 'KIT_EXT_PERSON_ID_OVERRIDE'
      }
    },
    disableMTLS: {
      doc: 'Disables mTLS for KITS connection',
      format: Boolean,
      default: false,
      env: 'KITS_DISABLE_MTLS'
    },
    caCert: {
      doc:
        'Base64 encoded CA certificate for KITS mTLS connection, ' +
        'used for testing self-signed certs only',
      format: String,
      default: null,
      sensitive: true,
      nullable: true,
      env: 'KITS_CA_CERT'
    },
    gatewayTimeoutMs: {
      doc: 'KITS gateway timeout in milliseconds',
      format: 'int',
      default: 29_000,
      env: 'KITS_GATEWAY_TIMEOUT_MS'
    },
    requestPageSize: {
      doc: 'Default number of responses from KITS/RP Portal search endpoints (pagination)',
      format: 'int',
      default: 100,
      env: 'KITS_REQUEST_PAGE_SIZE'
    },
    dalServiceAccountEmail: {
      doc: 'Email identifying the DAL service account.',
      format: String,
      default: null,
      env: 'KITS_DAL_SERVICE_ACCOUNT_EMAIL'
    }
  },
  hitachi: {
    disableAuth: {
      doc: 'Disable Hitachi API authentication (for environments using fcp-upstream-mock)',
      format: Boolean,
      default: false,
      env: 'HITACHI_DISABLE_AUTH'
    },
    baseUrl: {
      doc: 'Hitachi base API URL',
      format: String,
      default: null,
      env: 'HITACHI_BASE_URL'
    },
    timeoutMs: {
      doc: 'Hitachi timeout in milliseconds',
      format: 'int',
      default: 29_000,
      env: 'HITACHI_TIMEOUT_MS'
    },
    entra: {
      tenantId: {
        doc: 'Entra tenant ID for Hitachi API authentication',
        format: String,
        default: null,
        nullable: process.env.HITACHI_DISABLE_AUTH === 'true',
        env: 'HITACHI_ENTRA_TENANT_ID'
      },
      clientId: {
        doc: 'Entra client ID for Hitachi API authentication',
        format: String,
        default: null,
        nullable: process.env.HITACHI_DISABLE_AUTH === 'true',
        env: 'HITACHI_ENTRA_CLIENT_ID'
      },
      clientSecret: {
        doc: 'Entra client secret for Hitachi API authentication',
        format: String,
        default: null,
        sensitive: true,
        nullable: process.env.HITACHI_DISABLE_AUTH === 'true',
        env: 'HITACHI_ENTRA_CLIENT_SECRET'
      }
    }
  },
  featureFlags: {
    emailDuplicateCheckEnabled: {
      doc:
        'Whether customer updates that change the email address first check the new address is ' +
        'not already in use by another customer (rejecting with EMAIL_ALREADY_REGISTERED if so).',
      format: Boolean,
      default: false,
      env: 'FF_CUSTOMER_EMAIL_DUPLICATE_CHECK_ENABLED'
    }
  },
  health: {
    deep: {
      enabled: {
        doc: 'Whether GET /health?deep=true runs the deep health check probes',
        format: Boolean,
        default: false,
        env: 'HEALTH_DEEP_ENABLED'
      },
      probes: {
        doc:
          'JSON array of the probes the deep health check runs. Each entry is either a built-in ' +
          `probe name (${BUILT_IN_PROBE_NAMES.join(', ')}) or a declarative probe: ` +
          '{ name, gateway: internal|external|hitachi, method: GET|POST|PUT|PATCH, path, body?, ' +
          'acceptStatuses: [...], expectBodyContains? }. Paths are relative to the gateway URL.',
        format: 'healthProbes',
        default: [...BUILT_IN_PROBE_NAMES],
        env: 'HEALTH_DEEP_PROBES'
      },
      minIntervalSeconds: {
        doc:
          'Minimum seconds between deep health check runs on each instance. Requests in between ' +
          'are given the last result',
        format: 'nat',
        default: 300,
        env: 'HEALTH_DEEP_MIN_INTERVAL_SECONDS'
      },
      probeTimeoutMs: {
        doc: 'Timeout for each deep health check probe in milliseconds',
        format: 'nat',
        default: 10_000,
        env: 'HEALTH_DEEP_PROBE_TIMEOUT_MS'
      }
    }
  },
  audit: {
    sns: {
      topicArn: {
        doc:
          'SNS topic ARN to publish FCP audit events to. If unset, no audit events are ' +
          'published (and nothing is logged in their place, since an audit event can contain PII).',
        format: String,
        default: null,
        nullable: true,
        env: 'AUDIT_SNS_TOPIC_ARN'
      }
    }
  },
  mongo: {
    mongoUrl: {
      doc: 'URL for mongodb',
      format: String,
      default: 'mongodb://localhost:27017',
      env: 'MONGO_URI'
    },
    databaseName: {
      doc: 'Database name for mongodb',
      format: String,
      default: 'fcp-dal-api',
      env: 'MONGO_DATABASE'
    },
    cacheTtlSeconds: {
      customers: {
        doc: 'TTL in seconds for cached CRN -> personId documents in the customers collection',
        format: 'nat',
        default: 86400, // 24 hours
        env: 'MONGO_CUSTOMER_CACHE_TTL_SECONDS'
      },
      businesses: {
        doc: 'TTL in seconds for cached SBI -> orgId and SBI -> frn documents in the businesses collection',
        format: 'nat',
        default: 86400, // 24 hours
        env: 'MONGO_BUSINESS_CACHE_TTL_SECONDS'
      }
    },
    mongoOptions: {
      retryWrites: {
        doc: 'Enable mongo write retries',
        format: Boolean,
        default: true,
        env: 'MONGO_RETRY_WRITES'
      },
      readPreference: {
        doc: 'The read preference for the mongodb connection',
        format: ['primary', 'primaryPreferred', 'secondary', 'secondaryPreferred', 'nearest'],
        default: 'primary',
        env: 'MONGO_READ_PREFERENCE'
      },
      timeoutMS: {
        doc: 'Mongo operation timeout in milliseconds',
        format: 'int',
        default: 3000,
        env: 'MONGO_TIMEOUT_MS'
      }
    }
  }
})

config.validate({ allowed: 'strict' })

export const dummyCrnToSbiMappingEnvironments = ['dev', 'test']

// The dummy CRN to SBI mapping lets an unverified Defra ID token access real businesses, so it must
// never be configured outside dev/test (an unset ENVIRONMENT means local runs and unit tests)
if (
  config.get('defraId.dummyCrnToSbiMapping') &&
  config.get('cdp.env') &&
  !dummyCrnToSbiMappingEnvironments.includes(config.get('cdp.env'))
) {
  throw new Error(
    `DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING must not be set in the ${config.get('cdp.env')} environment`
  )
}

export const dummyCrnToSbiMapping = parseDummyCrnToSbiMapping(
  config.get('defraId.dummyCrnToSbiMapping')
)

// Add authorised entities where configuration exists.
export const authorisedEntities = Object.values(config.get('auth.entities')).reduce(
  (entities, entity) => {
    const { authName, serviceName, entityId, adGroupId, servicePrincipalId } = entity
    if (!entityId) {
      return entities
    }
    if (Object.hasOwn(entities, entityId)) {
      throw new Error(`Duplicate authorised entity ID configured for ${authName}`)
    }

    const authType = entityId === adGroupId ? 'group' : 'application'
    if (authType === 'application' && !config.get('auth.disabled') && !servicePrincipalId) {
      throw new Error(`${authName}_SERVICE_PRINCIPAL_ID must be configured`)
    }

    entities[entityId] = {
      entityId,
      authName,
      serviceName,
      authType,
      servicePrincipalId: authType === 'application' ? servicePrincipalId : null
    }

    return entities
  },
  {}
)

export const decodeBase64Config = (value) => Buffer.from(value, 'base64').toString('utf-8').trim()

if (!config.get('kits.disableMTLS')) {
  config.internalMTLS = {
    cert: decodeBase64Config(config.get('kits.internal.connectionCert')),
    key: decodeBase64Config(config.get('kits.internal.connectionKey'))
  }
  config.externalMTLS = {
    cert: decodeBase64Config(config.get('kits.external.connectionCert')),
    key: decodeBase64Config(config.get('kits.external.connectionKey'))
  }

  if (config.get('kits.caCert')) {
    const caCert = decodeBase64Config(config.get('kits.caCert'))
    config.internalMTLS.ca = caCert
    config.externalMTLS.ca = caCert
  }
}
