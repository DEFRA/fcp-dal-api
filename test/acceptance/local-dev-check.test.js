import { GraphQLClient, gql } from 'graphql-request'
import jwt from 'jsonwebtoken'

import { describe, expect, test } from 'vitest'
import {
  addressMatcher,
  arrayOfMatcher,
  booleanMatcher,
  customerRoleMatcher,
  isoDateMatcher,
  isoDateTimeMatcher,
  nullOrMatcher,
  numberMatcher,
  numericStringMatcher,
  statusMatcher,
  stringMatcher
} from './matchers.js'
const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'

// Most values below come from the upstream mock's faker-generated fixtures, so only their shape is
// checked; a mock release that regenerates them shouldn't break this test. The IDs used to look
// the records up (SBI, CRN, organisationId, personId, sheetId/parcelId) are kept exact, as are the
// permission group functions, which come from the DAL's own static data.
const sheetId = 'SS7607'
const parcelId = '9466'

const parcel = {
  id: numericStringMatcher,
  sheetId: stringMatcher,
  parcelId: stringMatcher,
  area: numberMatcher,
  pendingDigitisation: booleanMatcher
}
const paymentSchedule = {
  optionCode: stringMatcher,
  optionDescription: stringMatcher,
  commitmentGroupStartDate: isoDateTimeMatcher,
  commitmentGroupEndDate: isoDateTimeMatcher,
  year: numberMatcher,
  sheetName: stringMatcher,
  parcelName: stringMatcher,
  actionArea: numberMatcher,
  actionMTL: nullOrMatcher(Number),
  actionUnits: nullOrMatcher(Number),
  parcelTotalArea: numberMatcher,
  startDate: isoDateTimeMatcher,
  endDate: isoDateTimeMatcher
}
const agreement = {
  contractId: numericStringMatcher,
  name: stringMatcher,
  status: stringMatcher,
  contractType: stringMatcher,
  schemeYear: numberMatcher,
  startDate: isoDateTimeMatcher,
  endDate: isoDateTimeMatcher,
  paymentSchedules: arrayOfMatcher(paymentSchedule)
}
const business = {
  organisationId: '111111111', // sfd-id-check: allow
  sbi: '811111111',
  info: {
    name: stringMatcher,
    frn: numericStringMatcher,
    reference: numericStringMatcher,
    vat: nullOrMatcher(String),
    traderNumber: nullOrMatcher(numericStringMatcher),
    vendorNumber: nullOrMatcher(numericStringMatcher),
    address: addressMatcher,
    correspondenceAddress: nullOrMatcher(addressMatcher),
    isCorrespondenceAsBusinessAddress: booleanMatcher,
    email: { address: stringMatcher, validated: booleanMatcher },
    correspondenceEmail: { address: nullOrMatcher(String), validated: booleanMatcher },
    phone: { mobile: nullOrMatcher(String), landline: nullOrMatcher(String) },
    correspondencePhone: { mobile: nullOrMatcher(String), landline: nullOrMatcher(String) },
    legalStatus: { code: numberMatcher, type: stringMatcher },
    type: { code: numberMatcher, type: stringMatcher },
    registrationNumbers: {
      companiesHouse: nullOrMatcher(String),
      charityCommission: nullOrMatcher(String)
    },
    additionalSbis: expect.any(Array),
    lastUpdated: isoDateTimeMatcher,
    isFinancialToBusinessAddress: booleanMatcher,
    hasLandInNorthernIreland: booleanMatcher,
    hasLandInScotland: booleanMatcher,
    hasLandInWales: booleanMatcher,
    hasAdditionalBusinessActivities: booleanMatcher,
    additionalBusinessActivities: expect.any(Array),
    isAccountablePeopleDeclarationCompleted: booleanMatcher,
    dateStartedFarming: isoDateTimeMatcher,
    landConfirmed: booleanMatcher,
    status: statusMatcher
  },
  customers: [
    {
      personId: '11111111',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111100',
      role: customerRoleMatcher
    },
    {
      personId: '11111112',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111200',
      role: customerRoleMatcher
    },
    {
      personId: '11111113',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111300',
      role: customerRoleMatcher
    },
    {
      personId: '11111114',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111400',
      role: customerRoleMatcher
    },
    {
      personId: '11111115',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111500',
      role: customerRoleMatcher
    },
    {
      personId: '11111116',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111600',
      role: customerRoleMatcher
    },
    {
      personId: '11111117',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111700',
      role: customerRoleMatcher
    },
    {
      personId: '11111118',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111800',
      role: customerRoleMatcher
    },
    {
      personId: '11111119',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111111900',
      role: customerRoleMatcher
    },
    {
      personId: '11111122',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111112200',
      role: customerRoleMatcher
    },
    {
      personId: '11111222',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111122200',
      role: customerRoleMatcher
    },
    {
      personId: '11112222',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9111222200',
      role: customerRoleMatcher
    },
    {
      personId: '11122222',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9112222200',
      role: customerRoleMatcher
    },
    {
      personId: '11222222',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9122222200',
      role: customerRoleMatcher
    },
    {
      personId: '12222222',
      firstName: stringMatcher,
      lastName: stringMatcher,
      crn: '9222222200',
      role: customerRoleMatcher
    }
  ],
  customer: {
    personId: '11111111',
    firstName: stringMatcher,
    lastName: stringMatcher,
    crn: '9111111100',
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
  land: {
    summary: {
      arableLandArea: numberMatcher,
      permanentCropsArea: numberMatcher,
      permanentGrasslandArea: numberMatcher,
      totalArea: numberMatcher,
      totalParcels: numberMatcher
    },
    parcels: expect.arrayContaining([{ ...parcel, sheetId, parcelId }]),
    parcel: {
      ...parcel,
      sheetId,
      parcelId,
      effectiveToDate: isoDateTimeMatcher,
      effectiveFromDate: isoDateTimeMatcher
    },
    parcelCovers: arrayOfMatcher({
      id: numericStringMatcher,
      name: stringMatcher,
      area: numberMatcher,
      code: stringMatcher,
      isBpsEligible: booleanMatcher
    }),
    parcelLandUses: arrayOfMatcher({
      code: stringMatcher,
      type: stringMatcher,
      campaign: numberMatcher,
      startDate: isoDateTimeMatcher,
      endDate: isoDateTimeMatcher,
      insertDate: isoDateTimeMatcher,
      deleteDate: isoDateTimeMatcher,
      area: numberMatcher,
      length: numberMatcher
    })
  },
  agreements: arrayOfMatcher(agreement),
  applications: arrayOfMatcher({
    sbi: '811111111',
    id: numericStringMatcher,
    subjectId: numericStringMatcher,
    year: numberMatcher,
    name: stringMatcher,
    moduleCode: stringMatcher,
    scheme: stringMatcher,
    statusCodeP: stringMatcher,
    statusCodeS: stringMatcher,
    status: stringMatcher,
    submissionDate: nullOrMatcher(isoDateTimeMatcher),
    portalStatusP: nullOrMatcher(String),
    portalStatusS: nullOrMatcher(String),
    portalStatus: nullOrMatcher(String),
    active: booleanMatcher,
    transitionId: numericStringMatcher,
    transitionName: stringMatcher,
    agreementReferences: arrayOfMatcher(numericStringMatcher),
    transitionHistory: arrayOfMatcher({
      id: numericStringMatcher,
      name: stringMatcher,
      timestamp: isoDateTimeMatcher,
      checkStatus: stringMatcher
    })
  }),
  countyParishHoldings: arrayOfMatcher({
    cphNumber: expect.stringMatching(/^\d{2}\/\d{3}\/\d{4}$/),
    parish: stringMatcher,
    startDate: isoDateMatcher,
    endDate: isoDateMatcher,
    species: stringMatcher,
    xCoordinate: numberMatcher,
    yCoordinate: numberMatcher,
    address: stringMatcher
  })
}

const businessQuery = gql`
  query Business($sbi: ID!, $crn: ID!, $date: Date, $sheetId: ID!, $parcelId: ID!) {
    business(sbi: $sbi) {
      organisationId
      sbi
      info {
        name
        frn
        reference
        frn
        vat
        traderNumber
        vendorNumber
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
        isCorrespondenceAsBusinessAddress
        email {
          address
          validated
        }
        correspondenceEmail {
          address
          validated
        }
        phone {
          mobile
          landline
        }
        correspondencePhone {
          mobile
          landline
        }
        legalStatus {
          code
          type
        }
        type {
          code
          type
        }
        registrationNumbers {
          companiesHouse
          charityCommission
        }
        additionalSbis
        lastUpdated
        isFinancialToBusinessAddress
        hasLandInNorthernIreland
        hasLandInScotland
        hasLandInWales
        hasAdditionalBusinessActivities
        additionalBusinessActivities {
          code
          type
        }
        isAccountablePeopleDeclarationCompleted
        dateStartedFarming
        landConfirmed
        status {
          locked
          confirmed
          deactivated
        }
      }
      customers {
        personId
        firstName
        lastName
        crn
        role
      }
      customer(crn: $crn) {
        personId
        firstName
        lastName
        crn
        role
        permissionGroups {
          id
          level
          functions
        }
      }
      land {
        summary(date: $date) {
          arableLandArea
          permanentCropsArea
          permanentGrasslandArea
          totalArea
          totalParcels
        }
        parcels(date: $date) {
          id
          sheetId
          parcelId
          area
          pendingDigitisation
        }
        parcel(sheetId: $sheetId, parcelId: $parcelId, date: $date) {
          id
          sheetId
          parcelId
          area
          pendingDigitisation
          effectiveToDate
          effectiveFromDate
        }
        parcelCovers(sheetId: $sheetId, parcelId: $parcelId, date: $date) {
          id
          name
          area
          code
          isBpsEligible
        }
        parcelLandUses(sheetId: $sheetId, parcelId: $parcelId, date: $date) {
          code
          type
          campaign
          startDate
          endDate
          insertDate
          deleteDate
          area
          length
          type
          campaign
        }
      }
      countyParishHoldings {
        cphNumber
        parish
        startDate
        endDate
        species
        xCoordinate
        yCoordinate
        address
      }
      agreements {
        contractId
        name
        status
        contractType
        schemeYear
        startDate
        endDate
        paymentSchedules {
          optionCode
          optionDescription
          commitmentGroupStartDate
          commitmentGroupEndDate
          year
          sheetName
          parcelName
          actionArea
          actionMTL
          actionUnits
          parcelTotalArea
          startDate
          endDate
        }
      }
      applications {
        sbi
        id
        subjectId
        year
        name
        moduleCode
        scheme
        statusCodeP
        statusCodeS
        status
        submissionDate
        portalStatusP
        portalStatusS
        portalStatus
        active
        transitionId
        transitionName
        agreementReferences
        transitionHistory {
          id
          name
          timestamp
          checkStatus
        }
      }
    }
  }
`
const businessVariables = {
  sbi: '811111111',
  crn: '9111111100',
  date: '2025-05-04',
  sheetId,
  parcelId
}

describe('Local mocked dev check', () => {
  test('should support full business schema - internal', async () => {
    const client = new GraphQLClient(targetURL)
    const response = await client.request(businessQuery, businessVariables, {
      email: 'some-email'
    })

    expect(response).not.toHaveProperty('errors')
    expect(response.business).toMatchObject(business)
  })

  test('should support full business schema - external', async () => {
    const tokenValue = jwt.sign(
      {
        contactId: '9111111100',
        relationships: ['111111111:811111111'] // sfd-id-check: allow
      },
      'test-secret'
    )
    const client = new GraphQLClient(targetURL)
    const response = await client.request(businessQuery, businessVariables, {
      'x-forwarded-authorization': tokenValue
    })

    expect(response).not.toHaveProperty('errors')
    expect(response.business).toMatchObject(business)
  })

  test('should return the dal-service response header', async () => {
    const client = new GraphQLClient(targetURL)
    const { headers } = await client.rawRequest(businessQuery, businessVariables, {
      email: 'some-email'
    })

    // Injected from SERVICE_VERSION environment variable
    expect(headers.get('x-dal-service-version')).toBe('0.0.0')
  })
})
