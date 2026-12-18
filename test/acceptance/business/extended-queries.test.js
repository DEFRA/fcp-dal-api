import { gql, GraphQLClient } from 'graphql-request'
import jwt from 'jsonwebtoken'
import { describe, expect, test } from 'vitest'

const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'

describe('Business - extended queries', () => {
  const client = new GraphQLClient(targetURL)
  const bankAccountsQuery = gql`
    query Business($sbi: ID!) {
      business(sbi: $sbi) {
        bankAccounts {
          number
          currency
        }
      }
    }
  `

  test('resolves a business query with bank account details - internal', async () => {
    const response = await client.request(
      bankAccountsQuery,
      { sbi: '822222222' },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.business.bankAccounts.length).toBeGreaterThan(0)
    expect(response.business.bankAccounts[0]).toHaveProperty('number')
    expect(response.business.bankAccounts[0]).toHaveProperty('currency')
  })

  test('resolves a business query with bank account details - external', async () => {
    const tokenValue = jwt.sign(
      {
        contactId: '9111111100',
        relationships: ['222222222:822222222'] // sfd-id-check: allow
      },
      'test-secret'
    )
    const response = await client.request(
      bankAccountsQuery,
      { sbi: '822222222' },
      { 'x-forwarded-authorization': tokenValue }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.business.bankAccounts.length).toBeGreaterThan(0)
    expect(response.business.bankAccounts[0]).toHaveProperty('number')
    expect(response.business.bankAccounts[0]).toHaveProperty('currency')
  })

  test('returns an empty list when the business has no bank accounts', async () => {
    const response = await client.request(
      bankAccountsQuery,
      { sbi: '811111111' },
      { email: 'some-email' }
    )

    expect(response.business.bankAccounts).toEqual([])
  })
})
