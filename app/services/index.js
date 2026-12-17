import { BusinessService } from './BusinessService.js'
import { CustomerService } from './CustomerService.js'

/**
 * Builds the per-request services: lookups that combine several data sources (the Mongo cache,
 * Rural Payments and the Defra ID token), so resolvers can call them without passing their
 * dependencies around.
 *
 * @param {object} options
 * @param {object} options.dataSources the request's data sources
 * @param {object} [options.defraIdContext] the Defra ID context, only present for externally
 *  authenticated requests
 * @returns {{ customer: CustomerService, business: BusinessService }}
 */
export function createServices ({ dataSources, defraIdContext }) {
  return {
    customer: new CustomerService({ dataSources, defraIdContext }),
    business: new BusinessService({ dataSources, defraIdContext })
  }
}
