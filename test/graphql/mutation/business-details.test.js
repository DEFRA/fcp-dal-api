import { afterEach, beforeEach, describe, expect, test } from 'vitest'
import nock from 'nock'
import { config } from '../../../app/config.js'
import { mockOrganisationSearch, signDefraIdToken } from '../helpers.js'
import { makeTestQuery } from '../makeTestQuery.js'

const v1 = nock(config.get('kits.internal.gatewayUrl'))
const v1_external = nock(config.get('kits.external.gatewayUrl'))

const orgDetailsUpdatePayload = {
  id: 'organisationId',
  name: 'EXAMPLE FARMS LTD 2',
  address: {
    address1: 'line1',
    address2: 'line2',
    address3: 'line3',
    address4: 'line4',
    address5: 'line5',
    pafOrganisationName: 'pafOrganisationName',
    flatName: null,
    buildingNumberRange: 'buildingNumberRange',
    buildingName: 'EXAMPLE HALL',
    street: 'street',
    city: 'EXAMPLETOWN',
    county: null,
    postalCode: '12312312',
    country: 'United Kingdom',
    uprn: '123123123', // sfd-id-check: allow
    dependentLocality: 'EXAMPLE LOCALITY',
    doubleDependentLocality: null
  },
  correspondenceAddress: {
    pafOrganisationName: 'c pafOrganisationName',
    address1: 'c line1',
    address2: 'c line2',
    address3: 'c line3',
    address4: 'c line4',
    address5: 'c line5',
    buildingNumberRange: 'buildingNumberRange',
    buildingName: 'buildingName',
    flatName: 'flatName',
    street: 'street',
    city: 'city',
    county: 'county',
    postalCode: '1231231',
    country: 'USA',
    uprn: '12345678902',
    dependentLocality: 'EXAMPLE LOCALITY',
    doubleDependentLocality: 'doubleDependentLocality'
  },
  isCorrespondenceAsBusinessAddr: false,
  email: 'examplefarmsltd@example.com.test',
  landline: '01632960001',
  mobile: '07700900001',
  correspondenceEmail: 'examplefarmsltd@example.com.123',
  correspondenceLandline: '01225111222',
  correspondenceMobile: '07111222333',
  businessType: { id: 0 },
  taxRegistrationNumber: '123456789' // sfd-id-check: allow
}

const setupNock = () => {
  nock.disableNetConnect()

  mockOrganisationSearch(v1)

  v1.get('/organisation/organisationId').reply(200, {
    _data: orgDetailsUpdatePayload
  })
}

//  Nock is setup separately in each test to ensure the order and number of requests is as expected
describe('business', () => {
  afterEach(() => {
    nock.cleanAll()
    nock.enableNetConnect()
  })

  beforeEach(setupNock)

  test('update business name', async () => {
    const input = {
      sbi: '823456789',
      name: 'new name'
    }

    const putPayloadOverrides = {
      name: 'new name'
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    mockOrganisationSearch(v1)

    const query = `
      mutation Mutation($input: UpdateBusinessNameInput!) {
        updateBusinessName(input: $input) {
          success
            business {
            info {
              name
            }
          }
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessName: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })

  test('update business name - rejects name longer than 160 characters', async () => {
    const query = `
      mutation Mutation($input: UpdateBusinessNameInput!) {
        updateBusinessName(input: $input) {
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, {
      input: { sbi: '823456789', name: 'a'.repeat(161) }
    })

    expect(result.errors[0].message).toEqual("variable 'input.name' must match pattern ^.{0,160}$")
    expect(result.errors[0].extensions.code).toEqual('BAD_USER_INPUT')
    expect(result.data.updateBusinessName).toBeNull()
  })

  test('update business name - accepts name of exactly 160 characters', async () => {
    const name = 'a'.repeat(160)

    v1.put('/organisation/organisationId/business-details', {
      ...orgDetailsUpdatePayload,
      name
    }).reply(204)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', name }
    })

    mockOrganisationSearch(v1)

    const query = `
      mutation Mutation($input: UpdateBusinessNameInput!) {
        updateBusinessName(input: $input) {
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input: { sbi: '823456789', name } })

    expect(result.errors).toBeUndefined()
    expect(result.data.updateBusinessName.success).toBe(true)
  })

  test('update business email', async () => {
    const input = {
      sbi: '823456789',
      email: {
        address: 'newemail@test.com'
      }
    }
    const putPayloadOverrides = {
      email: 'newemail@test.com'
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessEmail($input: UpdateBusinessEmailInput!) {
        updateBusinessEmail(input: $input) {
          business {
            info {
              email {
                address
              }
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessEmail: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })

  test('update business address - withUprn', async () => {
    const input = {
      sbi: '823456789',
      address: {
        withUprn: {
          buildingName: 'new buildingName',
          buildingNumberRange: 'new buildingNumberRange',
          city: 'new city',
          country: 'new country',
          county: 'new county',
          dependentLocality: 'new dependentLocality',
          doubleDependentLocality: 'new doubleDependentLocality',
          flatName: 'new flatName',
          line1: 'new line1',
          line2: 'new line2',
          line3: 'new line3',
          line4: 'new line4',
          line5: 'new line5',
          pafOrganisationName: 'new pafOrganisationName',
          postalCode: 'NE1 2PC',
          street: 'new street',
          uprn: '123456789021'
        }
      },
      correspondenceAddress: {
        withUprn: {
          buildingName: 'new buildingName',
          buildingNumberRange: 'new buildingNumberRange',
          city: 'new city',
          country: 'new country',
          county: 'new county',
          dependentLocality: 'new dependentLocality',
          doubleDependentLocality: 'new doubleDependentLocality',
          flatName: 'new flatName',
          line1: 'new line1',
          line2: 'new line2',
          line3: 'new line3',
          line4: 'new line4',
          line5: 'new line5',
          pafOrganisationName: 'new pafOrganisationName',
          postalCode: 'NE1 2PC',
          street: 'new street',
          uprn: '123456789021'
        }
      },
      isCorrespondenceAsBusinessAddress: true
    }

    const putPayloadOverrides = {
      address: {
        address1: 'new line1',
        address2: 'new line2',
        address3: 'new line3',
        address4: 'new line4',
        address5: 'new line5',
        pafOrganisationName: 'new pafOrganisationName',
        buildingNumberRange: 'new buildingNumberRange',
        buildingName: 'new buildingName',
        flatName: 'new flatName',
        street: 'new street',
        city: 'new city',
        county: 'new county',
        postalCode: 'NE1 2PC',
        country: 'new country',
        uprn: '123456789021',
        dependentLocality: 'new dependentLocality',
        doubleDependentLocality: 'new doubleDependentLocality',
        addressTypeId: undefined
      },
      correspondenceAddress: {
        address1: 'new line1',
        address2: 'new line2',
        address3: 'new line3',
        address4: 'new line4',
        address5: 'new line5',
        pafOrganisationName: 'new pafOrganisationName',
        buildingNumberRange: 'new buildingNumberRange',
        buildingName: 'new buildingName',
        flatName: 'new flatName',
        street: 'new street',
        city: 'new city',
        county: 'new county',
        postalCode: 'NE1 2PC',
        country: 'new country',
        uprn: '123456789021',
        dependentLocality: 'new dependentLocality',
        doubleDependentLocality: 'new doubleDependentLocality',
        addressTypeId: undefined
      },
      isCorrespondenceAsBusinessAddr: true
    }
    const { sbi: _, ...queryReturn } = {
      ...input,
      address: input.address.withUprn,
      correspondenceAddress: input.correspondenceAddress.withUprn
    }

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessAddress($input: UpdateBusinessAddressInput!) {
        updateBusinessAddress(input: $input) {
          business {
            info {
              correspondenceAddress {
                buildingName
                buildingNumberRange
                city
                country
                county
                dependentLocality
                doubleDependentLocality
                flatName
                line1
                line2
                line3
                line4
                line5
                pafOrganisationName
                postalCode
                street
                uprn
              }
              address {
                buildingName
                buildingNumberRange
                city
                country
                county
                dependentLocality
                doubleDependentLocality
                flatName
                line1
                line2
                line3
                line4
                line5
                pafOrganisationName
                postalCode
                street
                uprn
              }
              isCorrespondenceAsBusinessAddress
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessAddress: {
          success: true,
          business: {
            info: {
              ...queryReturn
            }
          }
        }
      }
    })
  })

  test('update business address - withoutUprn', async () => {
    const input = {
      sbi: '823456789',
      address: {
        withoutUprn: {
          buildingName: 'new buildingName',
          buildingNumberRange: 'new buildingNumberRange',
          city: 'new city',
          country: 'new country',
          county: 'new county',
          dependentLocality: 'new dependentLocality',
          doubleDependentLocality: 'new doubleDependentLocality',
          flatName: 'new flatName',
          line1: 'new line1',
          line2: 'new line2',
          line3: 'new line3',
          line4: 'new line4',
          line5: 'new line5',
          pafOrganisationName: 'new pafOrganisationName',
          postalCode: 'NE1 2PC',
          street: 'new street'
        }
      },
      correspondenceAddress: {
        withoutUprn: {
          buildingName: 'new buildingName',
          buildingNumberRange: 'new buildingNumberRange',
          city: 'new city',
          country: 'new country',
          county: 'new county',
          dependentLocality: 'new dependentLocality',
          doubleDependentLocality: 'new doubleDependentLocality',
          flatName: 'new flatName',
          line1: 'new line1',
          line2: 'new line2',
          line3: 'new line3',
          line4: 'new line4',
          line5: 'new line5',
          pafOrganisationName: 'new pafOrganisationName',
          postalCode: 'NE1 2PC',
          street: 'new street'
        }
      },
      isCorrespondenceAsBusinessAddress: true
    }

    const putPayloadOverrides = {
      address: {
        address1: 'new line1',
        address2: 'new line2',
        address3: 'new line3',
        address4: 'new line4',
        address5: 'new line5',
        pafOrganisationName: 'new pafOrganisationName',
        buildingNumberRange: 'new buildingNumberRange',
        buildingName: 'new buildingName',
        flatName: 'new flatName',
        street: 'new street',
        city: 'new city',
        county: 'new county',
        postalCode: 'NE1 2PC',
        country: 'new country',
        dependentLocality: 'new dependentLocality',
        doubleDependentLocality: 'new doubleDependentLocality',
        addressTypeId: undefined
      },
      correspondenceAddress: {
        address1: 'new line1',
        address2: 'new line2',
        address3: 'new line3',
        address4: 'new line4',
        address5: 'new line5',
        pafOrganisationName: 'new pafOrganisationName',
        buildingNumberRange: 'new buildingNumberRange',
        buildingName: 'new buildingName',
        flatName: 'new flatName',
        street: 'new street',
        city: 'new city',
        county: 'new county',
        postalCode: 'NE1 2PC',
        country: 'new country',
        dependentLocality: 'new dependentLocality',
        doubleDependentLocality: 'new doubleDependentLocality',
        addressTypeId: undefined
      },
      isCorrespondenceAsBusinessAddr: true
    }
    const { sbi: _, ...queryReturn } = {
      ...input,
      address: input.address.withoutUprn,
      correspondenceAddress: input.correspondenceAddress.withoutUprn
    }

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessAddress($input: UpdateBusinessAddressInput!) {
        updateBusinessAddress(input: $input) {
          business {
            info {
              correspondenceAddress {
                buildingName
                buildingNumberRange
                city
                country
                county
                dependentLocality
                doubleDependentLocality
                flatName
                line1
                line2
                line3
                line4
                line5
                pafOrganisationName
                postalCode
                street
              }
              address {
                buildingName
                buildingNumberRange
                city
                country
                county
                dependentLocality
                doubleDependentLocality
                flatName
                line1
                line2
                line3
                line4
                line5
                pafOrganisationName
                postalCode
                street
              }
              isCorrespondenceAsBusinessAddress
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessAddress: {
          success: true,
          business: {
            info: {
              ...queryReturn
            }
          }
        }
      }
    })
  })

  test('update business phone', async () => {
    const input = {
      sbi: '823456789',
      phone: {
        landline: '01234 567890',
        mobile: '07123 456789'
      },
      correspondencePhone: {
        landline: '01234 567892',
        mobile: '07123 456781'
      }
    }
    const putPayloadOverrides = {
      landline: '01234 567890',
      mobile: '07123 456789',
      correspondenceLandline: '01234 567892',
      correspondenceMobile: '07123 456781'
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessPhone($input: UpdateBusinessPhoneInput!) {
        updateBusinessPhone(input: $input) {
          business {
            info {
              phone {
                landline
                mobile
              }
              correspondencePhone {
                landline
                mobile
              }
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessPhone: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })

  test('update business vat', async () => {
    const input = {
      sbi: '823456789',
      vat: '123456789' // sfd-id-check: allow
    }
    const putPayloadOverrides = {
      taxRegistrationNumber: '123456789' // sfd-id-check: allow
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessVAT($input: UpdateBusinessVATInput!) {
        updateBusinessVAT(input: $input) {
          business {
            info {
              vat
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessVAT: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })

  const invalidVats = ['GB123456789', '12345678', '1234567890', '12345678A'] // sfd-id-check: allow

  test.each(invalidVats)('update business vat - rejects invalid vat %s', async (vat) => {
    const query = `
        mutation UpdateBusinessVAT($input: UpdateBusinessVATInput!) {
          updateBusinessVAT(input: $input) {
            success
          }
        }
      `
    const result = await makeTestQuery(query, null, true, { input: { sbi: '823456789', vat } })

    expect(result.errors[0].message).toEqual(
      "variable 'input.vat' must match pattern ^(?:|[0-9]{9})$"
    )
    expect(result.errors[0].extensions.code).toEqual('BAD_USER_INPUT')
  })

  test('update business vat - allows empty string to clear vat', async () => {
    const input = {
      sbi: '823456789',
      vat: ''
    }
    const putPayloadOverrides = {
      taxRegistrationNumber: ''
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    mockOrganisationSearch(v1)

    v1.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation UpdateBusinessVAT($input: UpdateBusinessVATInput!) {
        updateBusinessVAT(input: $input) {
          business {
            info {
              vat
            }
          }
          success
        }
      }
    `
    const result = await makeTestQuery(query, null, true, { input })

    expect(result).toEqual({
      data: {
        updateBusinessVAT: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })
})

describe('business - external gateway', () => {
  const tokenValue = signDefraIdToken({
    relationships: ['organisationId:823456789'],
    contactId: '9234567890'
  })
  afterEach(() => {
    nock.cleanAll()
    nock.enableNetConnect()
  })

  beforeEach(() => {
    nock.disableNetConnect()

    v1_external.get('/organisation/organisationId').reply(200, {
      _data: orgDetailsUpdatePayload
    })
  })

  test('update business name', async () => {
    const input = {
      sbi: '823456789',
      name: 'new name'
    }

    const putPayloadOverrides = {
      name: 'new name'
    }
    const { sbi: _, ...queryReturn } = input

    const expectedPutPayload = {
      ...orgDetailsUpdatePayload,
      ...putPayloadOverrides
    }

    v1_external.put('/organisation/organisationId/business-details', expectedPutPayload).reply(204)

    v1_external.get('/organisation/organisationId').reply(200, {
      _data: { id: 'organisationId', ...putPayloadOverrides }
    })

    const query = `
      mutation Mutation($input: UpdateBusinessNameInput!) {
        updateBusinessName(input: $input) {
          success
            business {
            info {
              name
            }
          }
        }
      }
    `
    const result = await makeTestQuery(query, { 'x-forwarded-authorization': tokenValue }, true, {
      input
    })

    expect(result).toEqual({
      data: {
        updateBusinessName: {
          success: true,
          business: {
            info: queryReturn
          }
        }
      }
    })
  })
})
