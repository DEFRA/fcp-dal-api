import { validateAuditEvent } from '@defra/fcp-audit-publisher'
import { parse } from 'graphql'
import { describe, expect, test, vi } from 'vitest'
import { endUserAuthContext } from '../../../../app/auth/end-user-auth-context.js'
import { Forbidden } from '../../../../app/errors/graphql.js'

const configGetMock = vi.fn()
const loggerMock = { error: vi.fn(), debug: vi.fn(), warn: vi.fn() }
const snsPublishMock = vi.fn()

vi.doMock('../../../../app/config.js', () => ({
  config: { get: configGetMock }
}))
vi.doMock('../../../../app/logger/logger.js', () => ({
  logger: loggerMock
}))
vi.doMock('../../../../app/audit/sns-publisher.js', () => ({
  snsPublish: snsPublishMock
}))

// ENVIRONMENT_NAME is computed once, at module load time, from config.get('cdp.env') - fixed to
// 'dev' for every test in this file by default. The one test that cares about the 'local'
// fallback branch resets the module registry and re-imports fresh after changing this mock.
const configMockPath = { 'cdp.env': 'dev' }
configGetMock.mockImplementation((path) => configMockPath[path])

const { auditPlugin, publishContextFailureAudit } =
  await import('../../../../app/graphql/plugins/audit.js')

const fakeAuditTrail = (byRoot = {}) => ({
  rootKeys: vi.fn(() => Object.keys(byRoot)),
  getForRoot: vi.fn((rootKey) => byRoot[rootKey] ?? {}),
  serviceAccount: vi.fn(() => undefined)
})

const requestPayload = {
  query: 'query GetBusiness { business { id } }',
  variables: { sbi: '823456789' },
  operationName: 'GetBusiness'
}

// mirrors what apollo puts on the request context once the query has parsed and validated
const parsedRequest = (query) => {
  const document = parse(query)
  const operation = document.definitions.find((d) => d.kind === 'OperationDefinition')
  return { document, operation }
}

const INTROSPECTION_ENTITY = { entity: 'graphql-introspection', action: 'read', entityid: '' }

const REQUEST_RECEIVED_MS = Date.parse('2026-01-01T00:00:00.000Z')

const baseRequest = {
  headers: { 'x-forwarded-for': '203.0.113.5', email: 'internal@example.com' },
  info: { remoteAddress: '0.0.0.0', received: REQUEST_RECEIVED_MS },
  traceId: 'trace-1',
  payload: requestPayload
}

const baseContextValue = {
  requestLogger: { error: vi.fn() },
  request: baseRequest,
  authContext: endUserAuthContext(baseRequest),
  auth: { entityId: 'test-appid', serviceName: 'some-service' },
  auditTrail: fakeAuditTrail(),
  defraIdContext: { crn: vi.fn() }
}

describe('auditPlugin', () => {
  describe('publish', () => {
    test('publishes exactly one event for a root selection with a recorded entity, shaped as an AuditEventPayload', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          correlationid: 'trace-1',
          environment: 'cdp-dev',
          version: '1.0.0',
          application: 'Data Access Layer',
          component: 'fcp-dal-api',
          ip: '203.0.113.5',
          user: 'internal@example.com',
          audit: expect.objectContaining({
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }],
            status: 'success',
            details: expect.objectContaining({
              requestBody: JSON.stringify(requestPayload),
              rootField: 'business',
              sourceSystem: 'some-service',
              sourceSystemEntityId: 'test-appid',
              errorDetails: []
            })
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('publishes a synthetic audit event when no explicit entities have been tracked for a root selection', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { accounts: { sbi: '823456789' } }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            entities: [{ entity: 'audit', action: 'created', entityid: 'trace-1' }],
            accounts: { sbi: '823456789' }
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('publishes one event per root selection when the query aliases the same root field twice', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business1: {
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }],
            accounts: { sbi: '111' }
          },
          business2: {
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-2' }],
            accounts: { sbi: '222' }
          }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        operationName: 'YoureHavingALaughAtMyExpense',
        contextValue,
        errors: undefined
      }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledTimes(2)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }],
            accounts: { sbi: '111' },
            details: expect.objectContaining({ rootField: 'business1' })
          })
        }),
        baseContextValue.requestLogger
      )
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-2' }],
            accounts: { sbi: '222' },
            details: expect.objectContaining({ rootField: 'business2' })
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('publishes a single fallback event for the request when the audit trail has no root selections (e.g. a parse/validation error)', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        contextValue,
        errors: [
          { message: 'Syntax Error', path: undefined, extensions: { code: 'GRAPHQL_PARSE_FAILED' } }
        ]
      }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            status: 'failure',
            entities: [{ entity: 'audit', action: 'created', entityid: 'trace-1' }],
            details: expect.objectContaining({
              rootField: undefined,
              errorDetails: [
                { message: 'Syntax Error', path: undefined, code: 'GRAPHQL_PARSE_FAILED' }
              ]
            })
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('publishes nothing when contextValue has no auditTrail at all', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const listener = await plugin.requestDidStart()
      const requestContext = {
        contextValue: { requestLogger: baseContextValue.requestLogger },
        errors: undefined
      }
      await listener.willSendResponse(requestContext)

      expect(publish).not.toHaveBeenCalled()
    })
  })

  describe('introspection', () => {
    test('publishes a single introspection event for a pure introspection query', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('query IntrospectionQuery { __schema { queryType { name } } }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            status: 'success',
            entities: [INTROSPECTION_ENTITY],
            accounts: undefined,
            details: expect.objectContaining({
              rootField: 'Introspection metadata',
              errorDetails: []
            })
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('treats __type as introspection', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('{ __type(name: "Business") { name } }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].audit.entities).toEqual([INTROSPECTION_ENTITY])
    })

    test('finds introspection selected through fragments at the root', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest(
          'query { ...Root } fragment Root on Query { ... on Query { s: __schema { types { name } } } }'
        ),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].audit.entities).toEqual([INTROSPECTION_ENTITY])
    })

    test('publishes one introspection event when the same fragment is spread twice', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest(
          'query { ...Root ...Root } fragment Root on Query { __schema { types { name } } }'
        ),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].audit.entities).toEqual([INTROSPECTION_ENTITY])
    })

    test('publishes both the recorded root event and an introspection event when a query mixes the two', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'business', action: 'read', entityid: '823456789' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('{ __schema { queryType { name } } business(sbi: "823456789") { sbi } }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(2)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            entities: [{ entity: 'business', action: 'read', entityid: '823456789' }],
            details: expect.objectContaining({ rootField: 'business' })
          })
        }),
        baseContextValue.requestLogger
      )
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            entities: [INTROSPECTION_ENTITY],
            details: expect.objectContaining({ rootField: 'Introspection metadata' })
          })
        }),
        baseContextValue.requestLogger
      )
    })

    test('still publishes the fallback event when introspection sits beside a root that recorded nothing', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('{ __schema { queryType { name } } countries { code } }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      const entities = publish.mock.calls.map(([event]) => event.audit.entities)
      expect(entities).toHaveLength(2)
      expect(entities).toContainEqual([INTROSPECTION_ENTITY])
      expect(entities).toContainEqual([{ entity: 'audit', action: 'created', entityid: 'trace-1' }])
    })

    test('does not treat a root __typename as introspection', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('{ __typename }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].audit.entities).toEqual([
        { entity: 'audit', action: 'created', entityid: 'trace-1' }
      ])
    })

    test('attributes errors under an introspection field to the introspection event', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'business', action: 'read', entityid: '823456789' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const error = { message: 'boom', path: ['__schema', 'types'], extensions: { code: 'X' } }
      const requestContext = {
        ...parsedRequest('{ __schema { types { name } } business(sbi: "823456789") { sbi } }'),
        contextValue,
        errors: [error]
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      const byRoot = Object.fromEntries(
        publish.mock.calls.map(([event]) => [event.audit.details.rootField, event.audit])
      )
      expect(byRoot['Introspection metadata']).toMatchObject({
        status: 'failure',
        details: { errorDetails: [{ message: 'boom', path: ['__schema', 'types'], code: 'X' }] }
      })
      expect(byRoot.business).toMatchObject({ status: 'success', details: { errorDetails: [] } })
    })

    test('reports a request-level error on the introspection event when it is the only event', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const error = {
        message: 'Variable "$n" of required type "String!" was not provided.',
        extensions: { code: 'BAD_USER_INPUT' }
      }
      const requestContext = {
        ...parsedRequest('query Q($n: String!) { __type(name: $n) { name } }'),
        contextValue,
        errors: [error]
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      expect(publish).toHaveBeenCalledTimes(1)
      expect(publish.mock.calls[0][0].audit).toMatchObject({
        status: 'failure',
        entities: [INTROSPECTION_ENTITY],
        details: {
          errorDetails: [{ message: error.message, path: undefined, code: 'BAD_USER_INPUT' }]
        }
      })
    })

    test('reports an introspection error only once when the fallback event is also published', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const error = { message: 'boom', path: ['__schema', 'types'], extensions: { code: 'X' } }
      const requestContext = {
        ...parsedRequest('{ __schema { types { name } } countries { code } }'),
        contextValue,
        errors: [error]
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      const byEntity = Object.fromEntries(
        publish.mock.calls.map(([event]) => [event.audit.entities[0].entity, event.audit])
      )
      expect(byEntity['graphql-introspection']).toMatchObject({
        status: 'failure',
        details: { errorDetails: [{ message: 'boom', path: ['__schema', 'types'], code: 'X' }] }
      })
      expect(byEntity.audit).toMatchObject({ status: 'success', details: { errorDetails: [] } })
    })
  })

  describe('user', () => {
    test('uses the internal auth header when present', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const request = {
        ...baseContextValue.request,
        headers: {
          email: 'internal@example.com',
          'x-forwarded-authorization': 'the-defra-id-token'
        }
      }
      const contextValue = {
        ...baseContextValue,
        request,
        // Built directly: endUserAuthContext rejects this header combination, but the plugin's
        // precedence over the Defra ID token is still worth pinning down.
        authContext: {
          internalAuthHeader: 'internal@example.com',
          externalAuthHeader: 'the-defra-id-token'
        },
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ user: 'internal@example.com' }),
        baseContextValue.requestLogger
      )
      expect(contextValue.defraIdContext.crn).not.toHaveBeenCalled()
    })

    test('uses the service account when there is no internal auth header', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const request = {
        ...baseContextValue.request,
        headers: {
          'service-account': 'service-account@example.com',
          'x-forwarded-authorization': 'the-defra-id-token'
        }
      }
      const contextValue = {
        ...baseContextValue,
        request,
        // Built directly: endUserAuthContext rejects this header combination, but the plugin's
        // precedence over the Defra ID token is still worth pinning down.
        authContext: {
          serviceAccount: 'service-account@example.com',
          externalAuthHeader: 'the-defra-id-token'
        },
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ user: 'service-account@example.com' }),
        baseContextValue.requestLogger
      )
      expect(contextValue.defraIdContext.crn).not.toHaveBeenCalled()
    })

    test('falls back to the DefraID CRN, prefixed IDM/, when there is neither an internal auth header nor a service account', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const request = {
        ...baseContextValue.request,
        headers: { 'x-forwarded-authorization': 'the-defra-id-token' }
      }
      const contextValue = {
        ...baseContextValue,
        request,
        authContext: endUserAuthContext(request),
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        }),
        defraIdContext: { crn: vi.fn().mockReturnValue('crn-123') }
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(contextValue.defraIdContext.crn).toHaveBeenCalledTimes(1)
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ user: 'IDM/crn-123' }),
        baseContextValue.requestLogger
      )
    })

    test('falls back to "unknown" (and still publishes) when the Defra ID token cannot be verified', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const request = {
        ...baseContextValue.request,
        headers: { 'x-forwarded-authorization': 'the-defra-id-token' }
      }
      const contextValue = {
        ...baseContextValue,
        request,
        authContext: endUserAuthContext(request),
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        }),
        defraIdContext: {
          crn: vi.fn(() => {
            throw new Error('Defra ID token failed verification')
          })
        }
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ user: 'unknown' }),
        baseContextValue.requestLogger
      )
      expect(baseContextValue.requestLogger.error).not.toHaveBeenCalled()
    })
  })

  describe('environment', () => {
    test('falls back to a local environment when no CDP environment is configured', async () => {
      // ENVIRONMENT_NAME is fixed at module-load time, so the only way to observe the 'local'
      // fallback branch is to reset the module registry and re-import with the mock changed first.
      configGetMock.mockReturnValue(null)
      vi.resetModules()
      const { auditPlugin: freshAuditPlugin } =
        await import('../../../../app/graphql/plugins/audit.js')

      const publish = vi.fn()
      const plugin = freshAuditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ environment: 'local' }),
        baseContextValue.requestLogger
      )
    })
  })

  describe('correlationId', () => {
    test('is sourced from request.traceId', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        request: { ...baseContextValue.request, traceId: 'trace-xyz' },
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ correlationid: 'trace-xyz' }),
        baseContextValue.requestLogger
      )
    })
  })

  describe('datetime', () => {
    test('is sourced from request.info.received, not from when the event is built', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        request: {
          ...baseContextValue.request,
          info: {
            ...baseContextValue.request.info,
            received: Date.parse('2020-06-15T09:30:00.000Z')
          }
        },
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({ datetime: '2020-06-15T09:30:00.000Z' }),
        baseContextValue.requestLogger
      )
    })
  })

  describe('accounts', () => {
    test('includes accounts recorded for the root selection', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: {
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }],
            accounts: { sbi: '823456789', frn: '6561479446' } // sfd-id-check: allow
          }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({ accounts: { sbi: '823456789', frn: '6561479446' } }) // sfd-id-check: allow
        }),
        baseContextValue.requestLogger
      )
    })
    test('omits accounts entirely when nothing was recorded for the root selection', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      const [event] = publish.mock.calls[0]
      expect(event.audit.accounts).toBeUndefined()
      expect(JSON.parse(JSON.stringify(event)).audit).not.toHaveProperty('accounts')
    })
  })

  describe('requestBody', () => {
    test('is the JSON-stringified GraphQL request payload, not the raw request object', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      const [event] = publish.mock.calls[0]
      expect(event.audit.details.requestBody).toBe(JSON.stringify(requestPayload))
      // Guards against regressing to logging the raw request (headers/auth tokens, non-serialisable
      // Hapi internals) - see the requestBody field itself.
      expect(event.audit.details).not.toHaveProperty('headers')
      expect(() => JSON.stringify(event)).not.toThrow()
    })

    test('is undefined-stringified when the request has no payload', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        request: { ...baseContextValue.request, payload: undefined },
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            details: expect.objectContaining({ requestBody: undefined })
          })
        }),
        baseContextValue.requestLogger
      )
    })
  })

  test('audit record contains dummy entity values when auth fails', async () => {
    const publish = vi.fn()
    const plugin = auditPlugin({ publish })

    const contextValue = {
      ...baseContextValue,
      auth: {
        entityId: 'no-entityId--no-approved-app-or-groups',
        serviceName: 'unknown-unauthorised-service'
      },
      auditTrail: fakeAuditTrail({
        business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
      })
    }
    const listener = await plugin.requestDidStart()
    const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
    await listener.willSendResponse(requestContext)

    expect(publish).toHaveBeenCalledWith(
      expect.objectContaining({
        audit: expect.objectContaining({
          details: expect.objectContaining({
            sourceSystem: 'unknown-unauthorised-service',
            sourceSystemEntityId: 'no-entityId--no-approved-app-or-groups'
          })
        })
      }),
      baseContextValue.requestLogger
    )
  })

  describe('serviceAccount', () => {
    test('includes the recorded service account in details when present', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const auditTrail = fakeAuditTrail({
        business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
      })
      auditTrail.serviceAccount = vi.fn(() => 'service-account@example.com')
      const contextValue = { ...baseContextValue, auditTrail }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            details: expect.objectContaining({ serviceAccount: 'service-account@example.com' })
          })
        }),
        baseContextValue.requestLogger
      )
    })
  })

  describe('errors', () => {
    test('reports audit status as failure when the root selection has errors', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        operationName: 'GetBusiness',
        contextValue,
        errors: [
          {
            message: 'Not found',
            path: ['business', 'payments'],
            extensions: { code: 'NOT_FOUND' }
          }
        ]
      }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({ status: 'failure' })
        }),
        baseContextValue.requestLogger
      )
    })
    test('attributes execution errors to the root selection they occurred under', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business1: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] },
          business2: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-2' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        operationName: 'GetBoth',
        contextValue,
        errors: [
          {
            message: 'Not found',
            path: ['business2', 'payments'],
            extensions: { code: 'NOT_FOUND' }
          }
        ]
      }
      await listener.willSendResponse(requestContext)

      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            status: 'success',
            details: expect.objectContaining({ errorDetails: [] })
          })
        }),
        baseContextValue.requestLogger
      )
      expect(publish).toHaveBeenCalledWith(
        expect.objectContaining({
          audit: expect.objectContaining({
            status: 'failure',
            details: expect.objectContaining({
              errorDetails: [
                { message: 'Not found', path: ['business2', 'payments'], code: 'NOT_FOUND' }
              ]
            })
          })
        }),
        baseContextValue.requestLogger
      )
    })
    test('logs and swallows an error thrown by publish for one root selection, still publishing the others', async () => {
      const publish = vi
        .fn()
        .mockRejectedValueOnce(new Error('publish failed'))
        .mockResolvedValueOnce()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business1: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] },
          business2: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-2' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBoth', contextValue, errors: undefined }

      await expect(listener.willSendResponse(requestContext)).resolves.toBeUndefined()

      expect(publish).toHaveBeenCalledTimes(2)
      expect(baseContextValue.requestLogger.error).toHaveBeenCalledWith(
        '#DAL - audit event publish failed',
        expect.objectContaining({ error: expect.any(Error) })
      )
    })
    test('logs and swallows an error thrown while building/publishing events, without throwing', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const auditTrail = {
        rootKeys: vi.fn(() => {
          throw new Error('boom')
        })
      }
      const contextValue = { ...baseContextValue, auditTrail }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }

      await expect(listener.willSendResponse(requestContext)).resolves.toBeUndefined()
      expect(baseContextValue.requestLogger.error).toHaveBeenCalledWith(
        '#DAL - audit event build failed',
        expect.objectContaining({ error: expect.any(Error) })
      )
      expect(publish).not.toHaveBeenCalled()
    })
  })

  describe('default publish', () => {
    // Whether there's actually anywhere to publish to (SNS topic configured or not) is
    // sns-publisher.js's own decision (see test/unit/audit/sns-publisher.test.js) - this just
    // confirms auditPlugin() wires snsPublish in as the default when no publish override is given.
    test('uses snsPublish as the default publish implementation', async () => {
      const plugin = auditPlugin()

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: { entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }] }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      expect(snsPublishMock).toHaveBeenCalledTimes(1)
      const [event, requestLogger] = snsPublishMock.mock.calls[0]
      expect(event.audit.entities).toEqual([
        { entity: 'payment-list', action: 'read', entityid: 'frn-1' }
      ])
      expect(requestLogger).toBe(baseContextValue.requestLogger)
    })
  })

  describe('schema conformance', () => {
    test('a built event with a recorded entity passes real @defra/fcp-audit-publisher schema validation', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = {
        ...baseContextValue,
        auditTrail: fakeAuditTrail({
          business: {
            entities: [{ entity: 'payment-list', action: 'read', entityid: 'frn-1' }],
            accounts: { sbi: '823456789' }
          }
        })
      }
      const listener = await plugin.requestDidStart()
      const requestContext = { operationName: 'GetBusiness', contextValue, errors: undefined }
      await listener.willSendResponse(requestContext)

      const [event] = publish.mock.calls[0]
      expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    })

    test('the synthetic audit/created fallback event also passes real schema validation', async () => {
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })

      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        contextValue,
        errors: [
          { message: 'Syntax Error', path: undefined, extensions: { code: 'GRAPHQL_PARSE_FAILED' } }
        ]
      }
      await listener.willSendResponse(requestContext)

      const [event] = publish.mock.calls[0]
      expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    })

    test('the introspection event also passes real schema validation', async () => {
      // arrange
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = { ...baseContextValue, auditTrail: fakeAuditTrail() }
      const listener = await plugin.requestDidStart()
      const requestContext = {
        ...parsedRequest('{ __schema { queryType { name } } }'),
        contextValue,
        errors: undefined
      }

      // act
      await listener.willSendResponse(requestContext)

      // assert
      const [event] = publish.mock.calls[0]
      expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    })

    test.each(['email', 'service-account'])(
      'shortens an over-long %s header to fit the schema, keeping the full value in details',
      async (header) => {
        // arrange
        const longUser = `${'a'.repeat(50)}@example.com`
        const publish = vi.fn()
        const plugin = auditPlugin({ publish })
        const contextValue = {
          ...baseContextValue,
          authContext: endUserAuthContext({ headers: { [header]: longUser } }),
          auditTrail: fakeAuditTrail()
        }
        const listener = await plugin.requestDidStart()

        // act
        await listener.willSendResponse({ contextValue, errors: undefined })

        // assert
        const [event] = publish.mock.calls[0]
        expect(event.user).toBe('a'.repeat(50))
        expect(event.audit.details.user).toBe(longUser)
        expect(validateAuditEvent(event)).toMatchObject({ valid: true })
      }
    )

    test('leaves a user of exactly the maximum length alone', async () => {
      // arrange
      const user = `${'a'.repeat(38)}@example.com`
      const publish = vi.fn()
      const plugin = auditPlugin({ publish })
      const contextValue = {
        ...baseContextValue,
        authContext: endUserAuthContext({ headers: { email: user } }),
        auditTrail: fakeAuditTrail()
      }
      const listener = await plugin.requestDidStart()

      // act
      await listener.willSendResponse({ contextValue, errors: undefined })

      // assert
      const [event] = publish.mock.calls[0]
      expect(event.user).toBe(user)
      expect(event.audit.details.user).toBeUndefined()
      expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    })
  })
})

describe('publishContextFailureAudit', () => {
  const contextError = new Forbidden(
    'Authorization failed, requester is not an authorised DAL consumer'
  )

  test('publishes one failure event for the request, shaped as an AuditEventPayload', async () => {
    const publish = vi.fn()
    const requestLogger = { error: vi.fn() }

    await publishContextFailureAudit({
      request: baseRequest,
      auth: { entityId: 'no-entityId--no-approved-app-or-groups', serviceName: 'unknown' },
      authContext: endUserAuthContext(baseRequest),
      error: contextError,
      requestLogger,
      publish
    })

    expect(publish).toHaveBeenCalledExactlyOnceWith(expect.any(Object), requestLogger)
    const [event] = publish.mock.calls[0]
    expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    expect(event).toMatchObject({
      user: 'internal@example.com',
      ip: '203.0.113.5',
      correlationid: 'trace-1',
      datetime: '2026-01-01T00:00:00.000Z',
      audit: {
        status: 'failure',
        entities: [{ entity: 'audit', action: 'created', entityid: 'Request rejected' }],
        details: {
          requestBody: JSON.stringify(requestPayload),
          rootField: 'Request rejected',
          sourceSystem: 'unknown',
          sourceSystemEntityId: 'no-entityId--no-approved-app-or-groups',
          errorDetails: [
            {
              message: 'Authorization failed, requester is not an authorised DAL consumer',
              path: undefined,
              code: 'FORBIDDEN'
            }
          ]
        }
      }
    })
    expect(requestLogger.error).not.toHaveBeenCalled()
  })

  test('records an unknown end user and source system when the context failed before they were known', async () => {
    const publish = vi.fn()

    await publishContextFailureAudit({
      request: baseRequest,
      error: contextError,
      requestLogger: { error: vi.fn() },
      publish
    })

    const [event] = publish.mock.calls[0]
    expect(validateAuditEvent(event)).toMatchObject({ valid: true })
    expect(event.user).toBe('unknown')
    expect(event.audit.details.sourceSystem).toBeUndefined()
    expect(event.audit.details.sourceSystemEntityId).toBeUndefined()
  })

  test('logs a publish failure instead of throwing', async () => {
    const publishError = new Error('sns down')
    const publish = vi.fn().mockRejectedValue(publishError)
    const requestLogger = { error: vi.fn() }

    await expect(
      publishContextFailureAudit({
        request: baseRequest,
        error: contextError,
        requestLogger,
        publish
      })
    ).resolves.toBeUndefined()

    expect(requestLogger.error).toHaveBeenCalledExactlyOnceWith(
      '#DAL - audit event publish failed',
      { error: publishError, code: 'DAL_AUDIT_EVENT_001' }
    )
  })

  test('logs a build failure instead of throwing, and publishes nothing', async () => {
    const publish = vi.fn()
    const requestLogger = { error: vi.fn() }

    await expect(
      publishContextFailureAudit({
        // no request.info, so the event's ip and datetime can't be built
        request: { headers: {}, traceId: 'trace-1' },
        error: contextError,
        requestLogger,
        publish
      })
    ).resolves.toBeUndefined()

    expect(publish).not.toHaveBeenCalled()
    expect(requestLogger.error).toHaveBeenCalledExactlyOnceWith('#DAL - audit event build failed', {
      error: expect.any(Error),
      code: 'DAL_AUDIT_EVENT_001'
    })
  })
})
