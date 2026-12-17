import { transformPageInfo } from '../../../transformers/common.js'
import { transformOrganisationSearchResult } from '../../../transformers/rural-payments/business.js'

export const Query = {
  async business (__, { sbi }, { services, auditTrail }, info) {
    auditTrail?.recordAccount(info, 'sbi', sbi)
    const organisationId = await services.business.retrieveOrgIdBySbi(sbi)

    auditTrail?.recordAccount(info, 'organisationId', organisationId)

    return {
      sbi,
      organisationId,
      land: { sbi },
      payments: { sbi }
    }
  },

  async businessSearch (
    __,
    { searchString, searchType, pagination },
    { dataSources, auditTrail },
    info
  ) {
    if (searchType === 'SBI') {
      auditTrail?.recordAccount(info, 'sbi', searchString)
    }
    auditTrail?.recordEntity(info, {
      entity: 'business',
      action: 'search',
      ...(searchType === 'SBI' ? { entityid: searchString } : {})
    })

    const { data, page } = await dataSources.ruralPaymentsBusiness.organisationSearch(
      searchType,
      searchString,
      pagination
    )

    return {
      results: data.map(transformOrganisationSearchResult),
      pageInfo: transformPageInfo(page)
    }
  }
}
