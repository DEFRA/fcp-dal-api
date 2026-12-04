import nock from 'nock'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { mockDefraIdJwks, signDefraIdToken } from './helpers.js'
import { config } from '../../app/config.js'
import { makeTestQuery } from './makeTestQuery.js'

describe('Search queries', () => {
  const businessSearchQuery = `#graphql
    query BusinessSearch($searchType: BusinessSearchFieldType!, $searchString: String!) {
      businessSearch(searchType: $searchType, searchString: $searchString) {
        results {
          organisationId
          sbi
          name
        }
        pageInfo {
          number
          size
          totalPages
          totalElements
        }
      }
    }
  `

  const customerSearchQuery = `#graphql
    query CustomerSearch($searchType: CustomerSearchFieldType!, $searchString: String!) {
      customerSearch(searchType: $searchType, searchString: $searchString) {
        results {
          personId
        }
      }
    }
  `

  beforeAll(() => {
    nock.disableNetConnect()
  })

  afterAll(() => {
    nock.enableNetConnect()
  })

  beforeEach(() => {
    const originalConfig = { ...config }

    vi.spyOn(config, 'get').mockImplementation((path) =>
      path === 'auth.disabled' ? false : originalConfig.get(path)
    )
  })

  afterEach(() => {
    vi.restoreAllMocks()
    nock.cleanAll()
  })

  describe('businessSearch', () => {
    test.each([
      ['VENDOR_NUMBER', 'VN1234'],
      ['TRADER_NUMBER', 'TR1234']
    ])('returns businesses when searching by %s', async (searchType, searchString) => {
      const page = {
        number: 1,
        size: 100,
        totalPages: 1,
        totalElements: 1
      }

      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/organisation/search', {
          searchFieldType: searchType,
          primarySearchPhrase: searchString,
          offset: 0,
          limit: 100
        })
        .reply(200, {
          _data: [
            {
              id: 123,
              sbi: 823456789,
              name: 'Test Farm'
            }
          ],
          _page: page
        })

      const result = await makeTestQuery(
        businessSearchQuery,
        { email: 'test@defra.gov.uk' },
        false,
        { searchType, searchString },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      expect(result.errors).toBeUndefined()
      expect(result.data.businessSearch).toEqual({
        results: [
          {
            organisationId: '123',
            sbi: '823456789',
            name: 'Test Farm'
          }
        ],
        pageInfo: page
      })
      expect(kits.isDone()).toBe(true)
    })
  })

  describe('customerSearch', () => {
    test.each(['VENDOR_NUMBER', 'TRADER_NUMBER'])('rejects searches by %s', async (searchType) => {
      const kits = nock(config.get('kits.internal.gatewayUrl')).post('/person/search').reply(200, {
        _data: [],
        _page: {}
      })

      const result = await makeTestQuery(customerSearchQuery, undefined, true, {
        searchType,
        searchString: '123456'
      })

      expect(result.data).toBeUndefined()
      expect(result.errors).toHaveLength(1)
      expect(result.errors[0].message).toContain(
        `Value "${searchType}" does not exist in "CustomerSearchFieldType" enum`
      )
      expect(kits.isDone()).toBe(false)
    })

    test('allows internal users to search for customers', async () => {
      const kits = nock(config.get('kits.internal.gatewayUrl'))
        .post('/person/search', {
          searchFieldType: 'CUSTOMER_REFERENCE',
          primarySearchPhrase: '9234567890',
          offset: 0,
          limit: 100
        })
        .reply(200, {
          _data: [],
          _page: {
            number: 1,
            size: 100,
            totalPages: 0,
            totalElements: 0
          }
        })

      const result = await makeTestQuery(
        customerSearchQuery,
        { email: 'test@defra.gov.uk' },
        false,
        {
          searchType: 'CRN',
          searchString: '9234567890'
        },
        [config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')]
      )

      expect(result.errors).toBeUndefined()
      expect(result.data.customerSearch.results).toEqual([])
      expect(kits.isDone()).toBe(true)
    })
  })

  describe.each([
    ['businessSearch', businessSearchQuery, 'SBI', '823456789'],
    ['customerSearch', customerSearchQuery, 'CRN', '9234567890']
  ])('%s authorisation', (field, query, searchType, searchString) => {
    test.each(['external user', 'service account', 'no end-user context'])(
      'rejects a request with %s',
      async (userType) => {
        let headers = {}

        if (userType === 'external user') {
          mockDefraIdJwks()

          headers = {
            'x-forwarded-authorization': signDefraIdToken({
              contactId: '9234567890'
            })
          }
        } else if (userType === 'service account') {
          headers = {
            'service-account': 'robot-account.test@defra.gov.uk'
          }
        }

        const result = await makeTestQuery(query, headers, false, { searchType, searchString }, [
          config.get('auth.entities.SINGLE_FRONT_DOOR.entityId')
        ])

        expect(result.data[field]).toBeNull()
        expect(result.errors).toHaveLength(1)
        expect(result.errors[0]).toMatchObject({
          message: 'Authorization failed, this field is not available to this user type',
          extensions: {
            code: 'UNAUTHORIZED',
            http: { status: 401 }
          }
        })
      }
    )
  })
})
