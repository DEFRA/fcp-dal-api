import nock from 'nock'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'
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

  afterEach(() => {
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

      const result = await makeTestQuery(businessSearchQuery, undefined, true, {
        searchType,
        searchString
      })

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
  })
})
