import { gql, GraphQLClient } from 'graphql-request'
import jwt from 'jsonwebtoken'
import { describe, expect, test } from 'vitest'
import {
  addressMatcher,
  arrayOfMatcher,
  booleanMatcher,
  customerRoleMatcher,
  isoDateMatcher,
  isoDateTimeMatcher,
  nonEmptyArrayOfMatcher,
  nullOrMatcher,
  numericStringMatcher,
  statusMatcher,
  stringMatcher
} from '../matchers.js'
const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'

const customerQuery = gql`
  query Customer($crn: ID!, $sbi: ID!) {
    customer(crn: $crn) {
      personId
      crn
      info {
        name {
          title
          otherTitle
          first
          middle
          last
        }
        dateOfBirth
        phone {
          mobile
          landline
        }
        email {
          address
          validated
        }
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
        doNotContact
        personalIdentifiers
      }
      businesses {
        name
        organisationId
        sbi
        role
      }
      business(sbi: $sbi) {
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
      authenticationQuestions {
        memorableDate
        memorableEvent
        memorableLocation
        updatedAt
        isFound
      }
    }
  }
`

const customer = {
  personId: '11111111',
  crn: '9111111100',
  // the values below come from the mock's faker-generated fixtures, so only their shape is checked
  info: {
    name: {
      title: nullOrMatcher(String),
      otherTitle: nullOrMatcher(String),
      first: stringMatcher,
      middle: nullOrMatcher(String),
      last: stringMatcher
    },
    dateOfBirth: isoDateMatcher,
    phone: {
      mobile: nullOrMatcher(String),
      landline: nullOrMatcher(String)
    },
    email: {
      address: stringMatcher,
      validated: booleanMatcher
    },
    status: statusMatcher,
    address: addressMatcher,
    doNotContact: booleanMatcher,
    personalIdentifiers: arrayOfMatcher(numericStringMatcher)
  },
  businesses: [
    {
      name: stringMatcher,
      organisationId: '111111111', // sfd-id-check: allow
      sbi: '811111111',
      role: customerRoleMatcher
    }
  ],
  business: {
    organisationId: '111111111', // sfd-id-check: allow
    sbi: '811111111',
    name: stringMatcher,
    role: customerRoleMatcher,
    permissionGroups: [
      {
        id: 'BASIC_PAYMENT_SCHEME',
        level: 'SUBMIT',
        functions: [
          'View business summary',
          'View claims',
          'View land, features and covers',
          'Create and edit a claim',
          'Amend a previously submitted claim',
          'Amend land, features and covers',
          'Submit a claim',
          'Withdraw a claim',
          'Receive warnings and notifications'
        ]
      },
      {
        id: 'BUSINESS_DETAILS',
        level: 'FULL_PERMISSION',
        functions: [
          'View business details',
          'View people associated with the business',
          'Amend business and correspondence contact details',
          'Amend controlled information, such as business name',
          'Confirm business details',
          'Amend bank account details',
          'Make young/new farmer declaration',
          'Add someone to the business',
          'Give permissions on business'
        ]
      },
      {
        id: 'COUNTRYSIDE_STEWARDSHIP_AGREEMENTS',
        level: 'SUBMIT',
        functions: [
          'View CS Agreements',
          'View Land, Features and Cover',
          'View CS Agreement amendments',
          'View CS agreement Transfers',
          'View CS Claims',
          'Amend land, Features and Covers',
          'Create and edit a CS claim',
          'Amend a previously submitted claim',
          'Create and edit a CS agreement Amendment',
          'Revise a previously submitted agreement amendment',
          'Create and Edit a CS agreement transfer',
          'Revise a previously submitted agreement transfer',
          'Submit Acceptance of CS Agreement offer',
          'Submit rejection of CS agreement offer',
          'Submit (and resubmit) a CS claim',
          'Withdraw a CS claim',
          'Submit (and resubmit) a CS agreement amendment',
          'Withdraw a CS agreement amendment',
          'Submit (and resubmit) a CS agreement transfer',
          'Withdraw a CS agreement transfer',
          'Receive warnings and notifications'
        ]
      },
      {
        id: 'COUNTRYSIDE_STEWARDSHIP_APPLICATIONS',
        level: 'SUBMIT',
        functions: [
          'View CS Scheme eligibility',
          'View Applications',
          'View land, features and covers',
          'View CS agreement offer',
          'View draft CS Agreements',
          'Create and edit a CS application',
          'Amend a previously submitted CS application',
          'Amend Land, Features and Covers',
          'Submit CS Application',
          'Withdraw CS application',
          'Receive warnings and notifications'
        ]
      },
      {
        id: 'ENTITLEMENTS',
        level: 'AMEND',
        functions: ['View entitlements', 'Transfer entitlements', 'Apply for new entitlements']
      },
      {
        id: 'ENVIRONMENTAL_LAND_MANAGEMENT_APPLICATIONS',
        level: 'SUBMIT',
        functions: [
          'View Environmental Land Management scheme eligibility',
          'View Environmental Land Management applications',
          'View land, features and covers',
          'View Environmental Land Management agreement offer',
          'View Environmental Land Management agreements',
          'Create and edit a Environmental Land Management application',
          'Amend (but not resubmit) a previously submitted Environmental Land Management application',
          'Amend land, features and covers',
          'Submit Environmental Land Management application',
          'Withdraw Environmental Land Management application',
          'Submit acceptance of Environmental Land Management agreement offer',
          'Submit rejection of Environmental Land Management agreement offer',
          'Receive all application correspondence including all warnings and notifications'
        ]
      },
      {
        id: 'LAND_DETAILS',
        level: 'AMEND',
        functions: [
          'View land, features and covers',
          'Amend land, features and covers',
          'Transfer land'
        ]
      }
    ]
  },
  authenticationQuestions: {
    // faker-generated in the mock, all null for some customers
    memorableDate: nullOrMatcher(String),
    memorableEvent: nullOrMatcher(String),
    memorableLocation: nullOrMatcher(String),
    updatedAt: nullOrMatcher(String),
    isFound: true
  }
}
const message = {
  id: numericStringMatcher,
  subject: stringMatcher,
  date: isoDateTimeMatcher,
  body: stringMatcher,
  read: booleanMatcher,
  deleted: booleanMatcher
}

describe('Customer Queries', () => {
  test('should support full customer schema - internal', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      customerQuery,
      {
        sbi: '811111111',
        crn: '9111111100'
      },
      { email: 'some-email' }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.customer).toEqual({
      ...customer,
      business: { ...customer.business, messages: arrayOfMatcher(message) }
    })
  })

  test('should support full customer schema - external', async () => {
    const tokenValue = jwt.sign(
      {
        contactId: '9111111100',
        relationships: ['111111111:811111111'] // sfd-id-check: allow
      },
      'test-secret'
    )
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      customerQuery,
      {
        sbi: '811111111',
        crn: '9111111100'
      },
      { 'x-forwarded-authorization': tokenValue }
    )

    expect(response).not.toHaveProperty('errors')
    expect(response.customer).toEqual({
      ...customer,
      business: { ...customer.business, messages: arrayOfMatcher(message) }
    })
  })

  test('should only return business messages on or after fromDate', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(
      gql`
        query CustomerBusinessMessages($crn: ID!, $sbi: ID!, $fromDate: Date) {
          customer(crn: $crn) {
            business(sbi: $sbi) {
              messages(fromDate: $fromDate) {
                id
                date
              }
            }
          }
        }
      `,
      { crn: '9111111100', sbi: '811111111', fromDate: '2024-01-01' },
      { email: 'some-email' }
    )

    const { messages } = response.customer.business
    expect(messages).toEqual(
      nonEmptyArrayOfMatcher({ id: numericStringMatcher, date: isoDateTimeMatcher })
    )
    for (const message of messages) {
      expect(message.date >= '2024-01-01').toBe(true)
    }
  })
})
