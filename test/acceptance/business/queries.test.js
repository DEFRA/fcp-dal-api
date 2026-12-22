import { gql, GraphQLClient } from 'graphql-request'
import jwt from 'jsonwebtoken'
import { describe, expect, test } from 'vitest'
import {
  booleanMatcher,
  isoDateMatcher,
  nonEmptyArrayOfMatcher,
  numberMatcher,
  numericStringMatcher,
  stringMatcher
} from '../matchers.js'
const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'

// `agreements` is one of the Business fields that, for an externally authenticated request, is
// resolved via the DAL's own service account rather than the caller's Defra ID token (see
// useServiceAccountForExternal in app/graphql/resolvers/business/common.js). That routing must
// never let a request with an invalid Defra ID token slip through on the service account's
// credentials - the token is verified once, eagerly, during context build
// (app/auth/defra-id.js), before any data source - including the service-account one - is ever
// constructed.
const businessAgreementsQuery = gql`
  query Business($sbi: ID!) {
    business(sbi: $sbi) {
      sbi
      agreements {
        contractId
        name
        status
      }
    }
  }
`

describe('Business Queries - DAL service account routing', () => {
  const client = new GraphQLClient(targetURL)

  test('resolves a service-account-routed field for a valid authenticated external request', async () => {
    const tokenValue = jwt.sign(
      { contactId: '9111111100', relationships: ['111111111:811111111'] }, // sfd-id-check: allow
      'test-secret'
    )

    const response = await client.request(
      businessAgreementsQuery,
      { sbi: '811111111' },
      { 'x-forwarded-authorization': tokenValue }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.business.sbi).toBe('811111111')
    expect(response.business.agreements.length).toBeGreaterThan(0)
  })

  test('rejects the whole request when the Defra ID token is invalid, rather than falling through to the DAL service account', async () => {
    await expect(
      client.request(
        businessAgreementsQuery,
        { sbi: '811111111' },
        { 'x-forwarded-authorization': 'not-a-jwt' }
      )
    ).rejects.toMatchObject({
      response: {
        status: 401,
        errors: [
          expect.objectContaining({
            extensions: expect.objectContaining({ code: 'UNAUTHORIZED' })
          })
        ]
      }
    })
  })
})

const headers = { email: 'some-email' }

describe('Business Queries - permittedFunctions', () => {
  const client = new GraphQLClient(targetURL)
  const permittedFunctionsQuery = gql`
    query BusinessPermittedFunctions($sbi: ID!, $functions: [String!]!) {
      business(sbi: $sbi) {
        permittedFunctions(functions: $functions) {
          name
          permitted
        }
      }
    }
  `

  test('returns whether the external user is permitted each requested function for the business', async () => {
    const tokenValue = jwt.sign(
      { contactId: '9111111100', relationships: ['111111111:811111111'] }, // sfd-id-check: allow
      'test-secret'
    )

    const response = await client.request(
      permittedFunctionsQuery,
      {
        sbi: '811111111',
        functions: ['viewLand', 'amendBankAccountDetails', 'closeBusiness', 'someBrandNewFunction']
      },
      { 'x-forwarded-authorization': tokenValue }
    )

    expect(response.business.permittedFunctions).toEqual([
      { name: 'viewLand', permitted: false },
      { name: 'amendBankAccountDetails', permitted: false },
      { name: 'closeBusiness', permitted: true },
      // unrecognised function names are echoed back as not permitted
      { name: 'someBrandNewFunction', permitted: false }
    ])
  })
})

describe('Business Queries - payments', () => {
  const client = new GraphQLClient(targetURL)
  const paymentsQuery = gql`
    query BusinessPayments($sbi: ID!, $userIP: String!, $fromDate: Date, $toDate: Date) {
      business(sbi: $sbi) {
        payments(userIP: $userIP, fromDate: $fromDate, toDate: $toDate) {
          onHold
          payments {
            reference
            date
            amount
            currency
            lineItems {
              agreementNumber
              claimReferenceNumber
              scheme
              marketingYear
              description
              amount
            }
          }
        }
      }
    }
  `

  const paymentShape = {
    reference: expect.stringMatching(/^PY\d+$/),
    date: isoDateMatcher,
    amount: numberMatcher,
    currency: stringMatcher,
    // the mock generates 1-5 line items for every payment
    lineItems: nonEmptyArrayOfMatcher({
      agreementNumber: stringMatcher,
      claimReferenceNumber: numericStringMatcher,
      scheme: stringMatcher,
      marketingYear: stringMatcher,
      description: stringMatcher,
      amount: numberMatcher
    })
  }

  test('returns the payments made to the business', async () => {
    const response = await client.request(
      paymentsQuery,
      { sbi: '811111111', userIP: '127.0.0.1' },
      headers
    )

    const { onHold, payments } = response.business.payments
    expect(onHold).toEqual(booleanMatcher)
    expect(payments).toEqual(nonEmptyArrayOfMatcher(paymentShape))
  })

  test('returns only the payments within the fromDate and toDate range', async () => {
    const response = await client.request(
      paymentsQuery,
      { sbi: '811111111', userIP: '127.0.0.1', fromDate: '2020-03-01', toDate: '2020-06-30' },
      headers
    )

    const { onHold, payments } = response.business.payments
    expect(onHold).toEqual(booleanMatcher)
    expect(payments).toEqual(nonEmptyArrayOfMatcher(paymentShape))
    for (const payment of payments) {
      expect(payment.date >= '2020-03-01' && payment.date <= '2020-06-30').toBe(true)
    }
  })

  test('rejects an invalid date filter', async () => {
    await expect(
      client.request(
        paymentsQuery,
        { sbi: '811111111', userIP: '127.0.0.1', fromDate: 'not-a-date' },
        headers
      )
    ).rejects.toMatchObject({
      response: {
        errors: [
          expect.objectContaining({
            message:
              'Invalid date format: "not-a-date" is not a valid date. Date should be supplied in ISO 8601 format, e.g. 2020-01-01',
            extensions: expect.objectContaining({ code: 'BAD REQUEST' })
          })
        ]
      }
    })
  })

  test('returns no payments when the business has none', async () => {
    // org 100000000 (SBI 800000000) has no payments in the mock // sfd-id-check: allow
    const response = await client.request(
      paymentsQuery,
      { sbi: '800000000', userIP: '127.0.0.1' },
      headers
    )

    expect(response.business.payments).toEqual({ onHold: false, payments: [] })
  })
})
