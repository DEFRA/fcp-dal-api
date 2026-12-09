import nock from 'nock'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi
} from 'vitest'
import { CRN_MISMATCH_MESSAGE } from '../../app/auth/defra-id.js'
import { config } from '../../app/config.js'
import { db } from '../../app/mongo.js'
import { mockPersonSearch, signDefraIdToken } from './helpers.js'
import { makeTestQuery } from './makeTestQuery.js'

const customerCrn = '9234567890'
const otherCustomerCrn = '9111111111'

describe('Query.customer', () => {
  let configMockPath

  beforeAll(() => {
    nock.disableNetConnect()
  })

  afterAll(() => {
    nock.cleanAll()
    nock.enableNetConnect()
  })

  beforeEach(() => {
    configMockPath = {
      'auth.disabled': true
    }
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    nock.cleanAll()
  })

  const query = `#graphql
    query CustomerTest {
      customer(crn: "${customerCrn}") {
        crn
        personId
        authenticationQuestions {
          memorableDate
          memorableEvent
          memorableLocation
          updatedAt
          isFound
        }
        businesses {
          organisationId
          sbi
          name
          role
        }
        business(sbi: "823456789") {
          organisationId
          sbi
          name
          role
          messages {
            id
            subject
            date
            body
            read
            deleted
          }
          permissionGroups {
            id
            level
            functions
          }
        }
      }
    }
  `

  test('authenticated internal', async () => {
    const v1 = nock(config.get('kits.internal.gatewayUrl'))
    mockPersonSearch(v1)

    v1.get('/person/personId/summary').reply(200, {
      _data: {
        id: 'personId'
      }
    })

    v1.get(`/external-auth/security-answers/${customerCrn}`).reply(200, {
      memorableDate: 'memorableDate',
      memorableEvent: 'memorableEvent',
      memorableLocation: 'memorableLocation',
      lastUpdatedOn: 'lastUpdatedOn'
    })

    v1.get('/organisation/person/personId/summary?search=&page-size=100').reply(200, {
      _data: [
        {
          id: 'organisationId',
          name: 'name',
          sbi: '823456789'
        }
      ]
    })

    v1.get('/authorisation/organisation/organisationId').reply(200, {
      _data: [
        {
          id: 'personId',
          firstName: 'firstName',
          lastName: 'lastName',
          role: 'role',
          customerReference: customerCrn,
          privileges: []
        }
      ]
    })

    v1.get('/notifications?personId=personId&organisationId=organisationId&page=1').reply(200, {
      notifications: [
        {
          id: 'id',
          createdAt: 1735732800000,
          title: 'title',
          body: 'body'
        }
      ],
      resultCount: 1,
      readCount: 1,
      unreadCount: 2
    })

    v1.get('/notifications?personId=personId&organisationId=organisationId&page=2').reply(200, {
      notifications: [],
      resultCount: 1,
      readCount: 1,
      unreadCount: 2
    })

    const result = await makeTestQuery(query)

    expect(result).toEqual({
      data: {
        customer: {
          crn: customerCrn,
          personId: 'personId',
          authenticationQuestions: {
            memorableDate: 'memorableDate',
            memorableEvent: 'memorableEvent',
            memorableLocation: 'memorableLocation',
            updatedAt: 'lastUpdatedOn',
            isFound: true
          },
          businesses: [
            { organisationId: 'organisationId', sbi: '823456789', name: 'name', role: 'role' }
          ],
          business: {
            organisationId: 'organisationId',
            sbi: '823456789',
            name: 'name',
            role: 'role',
            messages: [
              {
                id: 'id',
                subject: 'title',
                date: '2025-01-01T12:00:00.000Z',
                body: 'body',
                read: false,
                deleted: false
              }
            ],
            permissionGroups: [
              { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS', functions: [] },
              { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS', functions: [] },
              { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS', functions: [] },
              { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS', functions: [] },
              { id: 'ENTITLEMENTS', level: 'NO_ACCESS', functions: [] },
              {
                id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS',
                level: 'NO_ACCESS',
                functions: []
              },
              { id: 'LAND_DETAILS', level: 'NO_ACCESS', functions: [] }
            ]
          }
        }
      }
    })
  })

  test('authenticated external', async () => {
    const v1 = nock(config.get('kits.external.gatewayUrl'))

    v1.get(`/person/${config.get('kits.external.personIdOverride')}/summary`).reply(200, {
      _data: {
        id: 'personId'
      }
    })

    v1.get(`/external-auth/security-answers/${customerCrn}`).reply(200, {
      memorableDate: 'memorableDate',
      memorableEvent: 'memorableEvent',
      memorableLocation: 'memorableLocation',
      lastUpdatedOn: 'lastUpdatedOn'
    })

    v1.get('/organisation/person/personId/summary?search=&page-size=100').reply(200, {
      _data: [
        {
          id: 'organisationId',
          name: 'name',
          sbi: '823456789'
        }
      ]
    })

    v1.get('/authorisation/organisation/organisationId').reply(200, {
      _data: [
        {
          id: 'personId',
          firstName: 'firstName',
          lastName: 'lastName',
          role: 'role',
          customerReference: customerCrn,
          privileges: []
        }
      ]
    })

    v1.get('/notifications?personId=personId&organisationId=organisationId&page=1').reply(200, {
      notifications: [
        {
          id: 'id',
          createdAt: 1735732800000,
          title: 'title',
          body: 'body'
        }
      ],
      resultCount: 1,
      readCount: 1,
      unreadCount: 2
    })

    v1.get('/notifications?personId=personId&organisationId=organisationId&page=2').reply(200, {
      notifications: [],
      resultCount: 1,
      readCount: 1,
      unreadCount: 2
    })

    const result = await makeTestQuery(query, {
      'x-forwarded-authorization': signDefraIdToken({ contactId: customerCrn })
    })

    expect(result).toEqual({
      data: {
        customer: {
          crn: customerCrn,
          personId: 'personId',
          authenticationQuestions: {
            memorableDate: 'memorableDate',
            memorableEvent: 'memorableEvent',
            memorableLocation: 'memorableLocation',
            updatedAt: 'lastUpdatedOn',
            isFound: true
          },
          businesses: [
            { organisationId: 'organisationId', sbi: '823456789', name: 'name', role: 'role' }
          ],
          business: {
            organisationId: 'organisationId',
            sbi: '823456789',
            name: 'name',
            role: 'role',
            messages: [
              {
                id: 'id',
                subject: 'title',
                date: '2025-01-01T12:00:00.000Z',
                body: 'body',
                read: false,
                deleted: false
              }
            ],
            permissionGroups: [
              { id: 'BASIC_PAYMENT_SCHEME', level: 'NO_ACCESS', functions: [] },
              { id: 'BUSINESS_DETAILS', level: 'NO_ACCESS', functions: [] },
              { id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS', level: 'NO_ACCESS', functions: [] },
              { id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS', level: 'NO_ACCESS', functions: [] },
              { id: 'ENTITLEMENTS', level: 'NO_ACCESS', functions: [] },
              {
                id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS',
                level: 'NO_ACCESS',
                functions: []
              },
              { id: 'LAND_DETAILS', level: 'NO_ACCESS', functions: [] }
            ]
          }
        }
      }
    })
  })

  test("refuses an external user another customer's CRN even when its personId is cached", async () => {
    // arrange: a cache hit never reaches the data source, so only the check before the cache read
    // can refuse it. Network access is disabled and nothing is nocked, so a call to KITS would fail
    // The test DB is shared per worker, so an earlier test may already have cached this CRN
    const customers = db.collection('customers')
    await customers.replaceOne(
      { _id: customerCrn },
      { personId: 'cachedPersonId' },
      { upsert: true }
    )
    onTestFinished(() => customers.deleteOne({ _id: customerCrn }))

    // act
    const result = await makeTestQuery(
      `#graphql
        query Customer {
          customer(crn: "${customerCrn}") {
            crn
            personId
          }
        }
      `,
      { 'x-forwarded-authorization': signDefraIdToken({ contactId: otherCustomerCrn }) }
    )

    // assert
    expect(result.data.customer).toBeNull()
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({
      message: CRN_MISMATCH_MESSAGE,
      extensions: { code: 'FORBIDDEN', http: { status: 403 } }
    })
  })

  test('unauthenticated', async () => {
    configMockPath['auth.disabled'] = false
    const result = await makeTestQuery(
      `#graphql
        query Customer {
          customer(crn: "${customerCrn}") {
            crn
          }
        }
      `,
      null,
      false
    )

    expect(result.data.customer).toBeNull()
    expect(result.errors).toHaveLength(1)
    expect(result.errors[0]).toMatchObject({
      message: 'Authorization failed, requester is not able to access this part of the schema',
      extensions: { code: 'UNAUTHORIZED', http: { status: 401 } }
    })
  })
})
