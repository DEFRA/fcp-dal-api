import { gql, GraphQLClient } from 'graphql-request'
import { describe, expect, test } from 'vitest'
import {
  addressMatcher,
  arrayOfMatcher,
  booleanMatcher,
  isoDateTimeMatcher,
  nullOrMatcher,
  numericStringMatcher,
  statusMatcher,
  stringMatcher
} from '../matchers.js'
const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'

const businessSearchQuery = gql`
  query BusinessSearch(
    $searchString: String!
    $searchType: BusinessSearchFieldType!
    $pagination: Pagination
  ) {
    businessSearch(searchString: $searchString, searchType: $searchType, pagination: $pagination) {
      results {
        organisationId
        sbi
        name
        additionalSbis
        isFinancialToBusinessAddress
        isCorrespondenceAsBusinessAddress
        landConfirmed
        lastUpdated
        status {
          locked
          confirmed
          deactivated
        }
        address {
          pafOrganisationName
          line1
          line2
          line3
          line4
          line5
          buildingNumberRange
          buildingName
          flatName
          street
          city
          county
          postalCode
          country
          uprn
          dependentLocality
          doubleDependentLocality
          typeId
        }
        correspondenceAddress {
          line1
          postalCode
        }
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

const customerSearchQuery = gql`
  query CustomerSearch(
    $searchString: String!
    $searchType: CustomerSearchFieldType!
    $pagination: Pagination
  ) {
    customerSearch(searchString: $searchString, searchType: $searchType, pagination: $pagination) {
      results {
        personId
        crn
        fullName
        personalIdentifiers
        nationalInsuranceNumber
        email
        status {
          locked
          confirmed
          deactivated
        }
        address {
          pafOrganisationName
          line1
          line2
          line3
          line4
          line5
          buildingNumberRange
          buildingName
          flatName
          street
          city
          county
          postalCode
          country
          uprn
          dependentLocality
          doubleDependentLocality
          typeId
        }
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

describe('Business Search Queries', () => {
  test('should return a business when searching by SBI - internal', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      businessSearchQuery,
      { searchString: '811111111', searchType: 'SBI' },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.businessSearch).toEqual({
      results: [
        {
          organisationId: '111111111', // sfd-id-check: allow
          sbi: '811111111',
          // faker-generated in the mock, so only the shape is checked
          name: stringMatcher,
          additionalSbis: expect.any(Array),
          isFinancialToBusinessAddress: booleanMatcher,
          isCorrespondenceAsBusinessAddress: booleanMatcher,
          landConfirmed: booleanMatcher,
          lastUpdated: isoDateTimeMatcher,
          status: statusMatcher,
          address: addressMatcher,
          correspondenceAddress: nullOrMatcher({
            line1: nullOrMatcher(String),
            postalCode: nullOrMatcher(String)
          })
        }
      ],
      pageInfo: {
        number: 0,
        size: 1,
        totalPages: 1,
        totalElements: 1
      }
    })
  })

  test('should return no results for an unknown SBI', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      businessSearchQuery,
      { searchString: '899999999', searchType: 'SBI' },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.businessSearch.results).toEqual([])
    expect(response.businessSearch.pageInfo.totalElements).toEqual(0)
  })

  test.each([
    ['VENDOR_NUMBER', '123456'],
    ['TRADER_NUMBER', '654321']
  ])(
    'should return businesses when searching by %s - internal',
    async (searchType, searchString) => {
      const client = new GraphQLClient(targetURL)
      const response = await client.request(
        businessSearchQuery,
        { searchString, searchType },
        { email: 'some-email' }
      )

      expect(response).not.toHaveProperty('errors')
      expect(response.businessSearch.results).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            organisationId: '9100000',
            sbi: '810000000'
          }),
          expect.objectContaining({
            organisationId: '9200000',
            sbi: '820000000'
          })
        ])
      )
      expect(response.businessSearch.pageInfo.totalElements).toBeGreaterThanOrEqual(2)
    }
  )

  test.each([
    ['VENDOR_NUMBER', '123456999999'],
    ['TRADER_NUMBER', '654321999999']
  ])('should return no results for an unknown %s', async (searchType, searchString) => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      businessSearchQuery,
      { searchString, searchType },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.businessSearch.results).toEqual([])
    expect(response.businessSearch.pageInfo.totalElements).toEqual(0)
  })

  test.each([
    ['VENDOR_NUMBER', '12345'],
    ['TRADER_NUMBER', '65432']
  ])('should reject a %s shorter than 6 characters', async (searchType, searchString) => {
    const client = new GraphQLClient(targetURL)

    await expect(
      client.request(businessSearchQuery, { searchString, searchType }, { email: 'some-email' })
    ).rejects.toThrow('Bad Request')
  })
})

describe('Customer Search Queries', () => {
  test('should return a customer when searching by CRN - internal', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      customerSearchQuery,
      { searchString: '9111111100', searchType: 'CRN' },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.customerSearch).toEqual({
      results: [
        {
          personId: '11111111',
          crn: '9111111100',
          // faker-generated in the mock, so only the shape is checked
          fullName: stringMatcher,
          personalIdentifiers: arrayOfMatcher(numericStringMatcher),
          nationalInsuranceNumber: nullOrMatcher(String),
          email: nullOrMatcher(String),
          status: statusMatcher,
          address: addressMatcher
        }
      ],
      pageInfo: {
        number: 0,
        size: 100,
        totalPages: 1,
        totalElements: 1
      }
    })
  })

  test('should return no results for an unknown CRN', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      customerSearchQuery,
      { searchString: '9999999990', searchType: 'CRN' },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.customerSearch.results).toEqual([])
    expect(response.customerSearch.pageInfo.totalElements).toEqual(0)
  })
})
