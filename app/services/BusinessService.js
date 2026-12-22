import { NotFound } from '../errors/graphql.js'

/**
 * Business lookups that combine the Defra ID token, the Mongo cache and Rural Payments. One
 * instance is built per request (see createServices), bound to that request's data sources and
 * Defra ID context.
 */
export class BusinessService {
  #dataSources
  #defraIdContext

  /**
   * @param {object} options
   * @param {object} options.dataSources the request's data sources (`mongoBusiness` and
   *  `ruralPaymentsBusiness` are used). Read on each call, not at construction
   * @param {{ orgId: (sbi: string) => string }} [options.defraIdContext] the Defra ID context,
   *  only present for externally authenticated requests
   */
  constructor ({ dataSources, defraIdContext }) {
    this.#dataSources = dataSources
    this.#defraIdContext = defraIdContext
  }

  async #upsertOrgIdBySbi (sbi) {
    const { mongoBusiness, ruralPaymentsBusiness } = this.#dataSources
    const orgId = (await ruralPaymentsBusiness.organisationSearchBySbi(sbi)).id
    await mongoBusiness.upsertMappingBySbi(sbi, { orgId })
    return orgId
  }

  /**
   * Resolves the Rural Payments organisation id for an SBI. External (Defra ID) requests read it
   * from the token, which also checks the SBI is the caller's. Otherwise it comes from the Mongo
   * cache, or from an upstream search whose result is written back to the cache.
   *
   * @param {string} sbi the business's SBI
   * @returns {Promise<string>} the organisation id
   * @throws {BadRequest} if the request is external and the SBI is not in the caller's token
   */
  async retrieveOrgIdBySbi (sbi) {
    if (this.#defraIdContext) {
      // A defraIdContext is only built for externally authenticated requests, in which case the org
      // id can be retrieved directly from the token
      return this.#defraIdContext.orgId(sbi)
    }

    return (await this.#dataSources.mongoBusiness.getOrgIdBySbi(sbi)) ?? this.#upsertOrgIdBySbi(sbi)
  }

  async #fetchAndCacheFrnBySbi (sbi) {
    // Reuses the orgId lookup (token, then Mongo cache, then upstream search), so only the
    // organisation fetch is guaranteed to hit Rural Payments
    const orgId = await this.retrieveOrgIdBySbi(sbi)
    const { mongoBusiness, ruralPaymentsBusiness } = this.#dataSources
    const { businessReference: frn } = await ruralPaymentsBusiness.getOrganisationById(orgId)

    if (!frn) {
      throw new NotFound('FRN not found for business')
    }

    await mongoBusiness.upsertMappingBySbi(sbi, { frn })
    return frn
  }

  /**
   * Resolves the FRN for an SBI: from the Mongo cache, otherwise from Rural Payments (organisation
   * fetch via the orgId), writing the result back to the cache.
   *
   * Access control: the cache is keyed by SBI alone and shared by every caller. External (Defra
   * ID) callers are checked against their token before the cache is read. Internal users and
   * service accounts are NOT checked here: on a cache hit, no Rural Payments call is made with the
   * caller's identity, so Rural Payments never gets to refuse access. Fields that use the FRN must
   * therefore either:
   * - make their own Rural Payments call with the caller's identity, so Rural Payments can refuse
   *   access (e.g. `bankAccounts`, the bank-details mutations), or
   * - only be open to callers who may see any business, as `payments` is (CONSOLIDATED_VIEW,
   *   INTERNAL only, and every CONSOLIDATED_VIEW user can access all businesses).
   * Check that a new FRN-based field falls into one of these before using this method.
   *
   * @param {string} sbi the business's SBI
   * @returns {Promise<string>} the FRN
   * @throws {BadRequest} if the request is external and the SBI is not in the caller's token
   * @throws {NotFound} if the organisation has no FRN in Rural Payments
   */
  async retrieveFrnBySbi (sbi) {
    if (this.#defraIdContext) {
      this.#defraIdContext.orgId(sbi) // throws unless the SBI is in the caller's token
    }

    return (
      (await this.#dataSources.mongoBusiness.getFrnBySbi(sbi)) ?? this.#fetchAndCacheFrnBySbi(sbi)
    )
  }
}
