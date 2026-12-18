import { transformPageInfo } from '../../../transformers/common.js'
import {
  transformCustomerDuplicateInputToPersonDuplicateRequest,
  transformPersonDuplicateToCustomerDuplicate,
  transformPersonSearchResult
} from '../../../transformers/rural-payments/customer.js'
import { retrievePersonIdByCRN } from './common.js'

export const Query = {
  async customer (__, { crn }, { dataSources, auditTrail }, info) {
    auditTrail?.recordAccount(info, 'crn', crn)
    const personId = await retrievePersonIdByCRN(crn, dataSources)
    auditTrail?.recordAccount(info, 'personId', personId)
    return { crn, personId }
  },

  async customerSearch (
    __,
    { searchString, searchType, pagination },
    { dataSources, auditTrail },
    info
  ) {
    if (searchType === 'CRN') {
      auditTrail?.recordAccount(info, 'crn', searchString)
    }
    auditTrail?.recordEntity(info, {
      entity: 'person',
      action: 'search',
      ...(searchType === 'CRN' ? { entityid: searchString } : {})
    })
    const { data, page } = await dataSources.ruralPaymentsCustomer.personSearch(
      searchType,
      searchString,
      pagination
    )

    return {
      results: data.map(transformPersonSearchResult),
      pageInfo: transformPageInfo(page)
    }
  },

  async isCustomerEmailRegistered (__, { email }, { dataSources, auditTrail }, info) {
    auditTrail?.recordEntity(info, {
      entity: 'person',
      action: 'search',
      entityid: email
    })
    const { emailDuplicated } = await dataSources.ruralPaymentsCustomer.validateEmail(email)
    return emailDuplicated
  },

  async customerDuplicate (__, { input }, { dataSources, auditTrail }, info) {
    let duplicate = null
    try {
      const personId = input.crn ? await retrievePersonIdByCRN(input.crn, dataSources) : null
      duplicate = await dataSources.ruralPaymentsCustomer.checkPersonDuplicates(
        transformCustomerDuplicateInputToPersonDuplicateRequest(input, personId)
      )
    } finally {
      const duplicateCrn = duplicate?.customerReferenceNumber
      auditTrail?.recordEntity(info, {
        entity: 'person',
        action: 'read-duplicate',
        ...(duplicateCrn ? { entityid: duplicateCrn } : {})
      })
      if (duplicateCrn) {
        auditTrail?.recordAccount(info, 'crn', duplicateCrn)
      }
    }
    return duplicate ? transformPersonDuplicateToCustomerDuplicate(duplicate) : null
  }
}
