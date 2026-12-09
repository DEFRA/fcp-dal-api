import { GraphQLError } from 'graphql'
import { BadRequest, NotFound } from '../../../errors/graphql.js'
import {
  transformBusinessDetailsToOrgAdditionalDetailsUpdate,
  transformBusinessDetailsToOrgDetailsUpdate
} from '../../../transformers/rural-payments/business.js'

/**
 * GraphQL cannot express "at least one of" on an input type, so check that a phone has a number
 * @param {{ mobile?: string | null, landline?: string | null }} phone the phone from the input
 * @returns {void}
 * @throws {BadRequest} if neither a mobile nor a landline number is given
 */
export const validatePhoneHasNumber = (phone) => {
  if (!phone?.mobile?.trim() && !phone?.landline?.trim()) {
    throw new BadRequest('phone must include at least one of mobile or landline', {
      extensions: { code: 'BAD_USER_INPUT' }
    })
  }
}

export const businessDetailsUpdateResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  auditTrail?.recordAccount(info, 'sbi', input.sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'updated',
    entityid: input.sbi
  })
  const organisationId = await retrieveOrgIdBySbi(input.sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  const currentOrgDetails =
    await dataSources.ruralPaymentsBusiness.getOrganisationById(organisationId)
  const newOrgDetails = transformBusinessDetailsToOrgDetailsUpdate(input)
  const orgDetails = { ...currentOrgDetails, ...newOrgDetails }
  await dataSources.ruralPaymentsBusiness.updateOrganisationDetails(organisationId, orgDetails)

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}

export const businessAdditionalDetailsUpdateResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  auditTrail?.recordAccount(info, 'sbi', input.sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'updated',
    entityid: input.sbi
  })
  const organisationId = await retrieveOrgIdBySbi(input.sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  const currentOrgDetails =
    await dataSources.ruralPaymentsBusiness.getOrganisationById(organisationId)
  const newOrgAdditionalDetails = transformBusinessDetailsToOrgAdditionalDetailsUpdate(input)
  const orgAdditionalDetails = { ...currentOrgDetails, ...newOrgAdditionalDetails }
  await dataSources.ruralPaymentsBusiness.updateOrganisationAdditionalDetails(
    organisationId,
    orgAdditionalDetails
  )

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}

// Returns null when there is nothing to update, so consumers can distinguish "updated" from
// "not attempted". Upstream failures propagate as standard GraphQL errors.
const updateIfRequired = async (newDetails, update) => {
  if (!Object.keys(newDetails).length) {
    return null
  }
  await update()
  return true
}

// A failed update nulls the whole mutation payload, so the applied/not-applied state of each
// update travels on the error's extensions instead: true = applied, false = attempted and
// failed, null = not attempted.
const withUpdateStatuses = (error, statuses) => {
  if (error instanceof GraphQLError) {
    Object.assign(error.extensions, statuses)
    return error
  }
  return new GraphQLError(error.message, { originalError: error, extensions: statuses })
}

export const businessAllFieldsUpdateResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  auditTrail?.recordAccount(info, 'sbi', input.sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'updated',
    entityid: input.sbi
  })
  const organisationId = await retrieveOrgIdBySbi(input.sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  const currentOrgDetails =
    await dataSources.ruralPaymentsBusiness.getOrganisationById(organisationId)

  const newOrgDetails = transformBusinessDetailsToOrgDetailsUpdate(input)
  const newOrgAdditionalDetails = transformBusinessDetailsToOrgAdditionalDetailsUpdate(input)

  const updatedOrgDetails = {
    ...currentOrgDetails,
    ...newOrgDetails,
    ...newOrgAdditionalDetails
  }

  let businessDetailsUpdated = null
  try {
    businessDetailsUpdated = await updateIfRequired(newOrgDetails, () =>
      dataSources.ruralPaymentsBusiness.updateOrganisationDetails(organisationId, updatedOrgDetails)
    )
  } catch (error) {
    throw withUpdateStatuses(error, {
      businessDetailsUpdated: false,
      additionalBusinessDetailsUpdated: null
    })
  }

  let additionalBusinessDetailsUpdated = null
  try {
    additionalBusinessDetailsUpdated = await updateIfRequired(newOrgAdditionalDetails, () =>
      dataSources.ruralPaymentsBusiness.updateOrganisationAdditionalDetails(
        organisationId,
        updatedOrgDetails
      )
    )
  } catch (error) {
    throw withUpdateStatuses(error, {
      businessDetailsUpdated,
      additionalBusinessDetailsUpdated: false
    })
  }

  return {
    success: true,
    businessDetailsUpdated,
    additionalBusinessDetailsUpdated,
    business: {
      sbi: input.sbi
    }
  }
}

async function upsertOrgIdBySbi(sbi, { mongoBusiness, ruralPaymentsBusiness }) {
  const orgId = (await ruralPaymentsBusiness.organisationSearchBySbi(sbi)).id
  await mongoBusiness.upsertMappingBySbi(sbi, { orgId })
  return orgId
}

export async function retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext }) {
  if (defraIdContext) {
    // A defraIdContext is only built for externally authenticated requests, in which case the org
    // id can be retrieved directly from the token
    return defraIdContext.orgId(sbi)
  }

  const { mongoBusiness, ruralPaymentsBusiness } = dataSources
  return (
    (await mongoBusiness.getOrgIdBySbi(sbi)) ??
    upsertOrgIdBySbi(sbi, { mongoBusiness, ruralPaymentsBusiness })
  )
}

async function fetchAndCacheFrnBySbi(sbi, { dataSources, defraIdContext }) {
  // Reuses the orgId lookup (token, then Mongo cache, then upstream search), so only the
  // organisation fetch is guaranteed to hit Rural Payments
  const orgId = await retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext })
  const { businessReference: frn } =
    await dataSources.ruralPaymentsBusiness.getOrganisationById(orgId)

  if (!frn) {
    throw new NotFound('FRN not found for business')
  }

  await dataSources.mongoBusiness.upsertMappingBySbi(sbi, { frn })
  return frn
}

/**
 * Resolves the FRN for an SBI: from the Mongo cache, otherwise from Rural Payments (organisation
 * fetch via the orgId), writing the result back to the cache.
 *
 * Access control: the cache is keyed by SBI alone and shared by every caller. External (Defra ID)
 * callers are checked against their token before the cache is read. Internal users and service
 * accounts are NOT checked here: on a cache hit, no Rural Payments call is made with the caller's
 * identity, so Rural Payments never gets to refuse access. Fields that use the FRN must therefore
 * either:
 * - make their own Rural Payments call with the caller's identity, so Rural Payments can refuse
 *   access (e.g. `bankAccounts`, the bank-details mutations), or
 * - only be open to callers who may see any business, as `payments` is (CONSOLIDATED_VIEW,
 *   INTERNAL only, and every CONSOLIDATED_VIEW user can access all businesses).
 * Check that a new FRN-based field falls into one of these before using this function.
 *
 * @param {string} sbi the business's SBI
 * @param {object} context
 * @param {object} context.dataSources the request's data sources (`mongoBusiness` and
 *   `ruralPaymentsBusiness` are used)
 * @param {{ orgId: (sbi: string) => string } | undefined} context.defraIdContext the Defra ID
 *   context, only present for externally authenticated requests
 * @returns {Promise<string>} the FRN
 * @throws {BadRequest} if the request is external and the SBI is not in the caller's token
 * @throws {NotFound} if the organisation has no FRN in Rural Payments
 */
export async function retrieveFrnBySbi(sbi, { dataSources, defraIdContext }) {
  if (defraIdContext) {
    defraIdContext.orgId(sbi) // throws unless the SBI is in the caller's token
  }

  return (
    (await dataSources.mongoBusiness.getFrnBySbi(sbi)) ??
    fetchAndCacheFrnBySbi(sbi, { dataSources, defraIdContext })
  )
}

// Some fields must always be resolved against the internal gateway even when the request itself
// arrived with external authorisation. Resolvers for those fields should call this instead of using
// dataSources.ruralPaymentsBusiness directly.
export function getRuralPaymentsBusinessDataSource({
  dataSources,
  useServiceAccountForExternal = false
}) {
  if (dataSources.serviceAccount.ruralPaymentsBusiness && useServiceAccountForExternal) {
    // This is an externally routed request (service account datasource is only configured for
    // external routes) and the resolver has explicitly asked for the service account
    return dataSources.serviceAccount.ruralPaymentsBusiness
  }
  return dataSources.ruralPaymentsBusiness
}

const validateLockUnlockInput = (input) => {
  if (!input.reason && !input.note) {
    throw new BadRequest('Reason and/or note are required')
  }
}

export const businessLockResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  const { sbi, ...lockBodyAttributes } = input
  auditTrail?.recordAccount(info, 'sbi', sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'locked',
    entityid: sbi
  })

  const organisationId = await retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  validateLockUnlockInput(input)

  await dataSources.ruralPaymentsBusiness.lockOrganisation(organisationId, lockBodyAttributes)

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}

export const businessUnlockResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  const { sbi, ...unlockBodyAttributes } = input
  auditTrail?.recordAccount(info, 'sbi', sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'unlocked',
    entityid: sbi
  })

  const organisationId = await retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  validateLockUnlockInput(input)

  await dataSources.ruralPaymentsBusiness.unlockOrganisation(organisationId, unlockBodyAttributes)

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}

export const businessReactivateResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  const { sbi, ...reactivateBodyAttributes } = input
  auditTrail?.recordAccount(info, 'sbi', sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'reactivated',
    entityid: sbi
  })

  const organisationId = await retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  validateLockUnlockInput(input)

  await dataSources.ruralPaymentsBusiness.reactivateOrganisation(
    organisationId,
    reactivateBodyAttributes
  )

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}

export const businessDeactivateResolver = async (
  __,
  { input },
  { dataSources, auditTrail, defraIdContext },
  info
) => {
  const { sbi, ...reactivateBodyAttributes } = input
  auditTrail?.recordAccount(info, 'sbi', sbi)
  auditTrail?.recordEntity(info, {
    entity: 'business',
    action: 'deactivate',
    entityid: sbi
  })

  const organisationId = await retrieveOrgIdBySbi(sbi, { dataSources, defraIdContext })

  auditTrail?.recordAccount(info, 'organisationId', organisationId)

  validateLockUnlockInput(input)

  await dataSources.ruralPaymentsBusiness.deactivateOrganisation(
    organisationId,
    reactivateBodyAttributes
  )

  return {
    success: true,
    business: {
      sbi: input.sbi
    }
  }
}
