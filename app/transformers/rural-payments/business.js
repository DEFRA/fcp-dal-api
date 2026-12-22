import { formatDateAsUtcDateTime, validateUpstreamTimestampToISO } from '../../utils/date.js'
import { transformMapping } from '../../utils/mapping.js'
import { convertSquareMetersToHectares } from '../../utils/numbers.js'
import {
  booleanise,
  dalAddressToKitsAddress,
  kitsAddressToDalAddress,
  transformDateTimeToISO,
  transformEntityStatus
} from '../common.js'

const transformUkBusinessAccount = (variant) => ({
  account: {
    accountType: 'UK_BUSINESS',
    name: variant.accountHolderName,
    number: variant.accountNumber,
    bank: {
      name: variant.bankName,
      sortCode: variant.sortCode
    }
  },
  country: { currency: variant.currency }
})

const transformUkPersonalAccount = (variant) => ({
  account: {
    accountType: 'UK_PERSONAL',
    name: `${variant.forename} ${variant.surname}`,
    number: variant.accountNumber,
    bank: {
      name: variant.bankName,
      sortCode: variant.sortCode
    }
  },
  country: { currency: variant.currency }
})

const transformUkBusinessBuildingSocietyAccount = (variant) => ({
  account: {
    ...transformUkBusinessAccount(variant).account,
    buildingSocietyRollNumber: variant.rollNumber
  },
  country: { currency: variant.currency }
})

const transformUkPersonalBuildingSocietyAccount = (variant) => ({
  account: {
    ...transformUkPersonalAccount(variant).account,
    buildingSocietyRollNumber: variant.rollNumber
  },
  country: { currency: variant.currency }
})

const transformEuBusinessAccount = (variant) => ({
  account: {
    accountType: 'EU',
    name: variant.accountHolderName,
    number: variant.accountNumber,
    iban: variant.iban,
    bank: {
      name: variant.bankName,
      sortCode: variant.sortCode,
      swiftCode: variant.swiftCode
    }
  },
  country: { code: variant.countryCode, currency: variant.currency }
})

const transformEuPersonalAccount = (variant) => ({
  account: {
    accountType: 'EU',
    name: `${variant.forename} ${variant.surname}`,
    number: variant.accountNumber,
    iban: variant.iban,
    bank: {
      name: variant.bankName,
      sortCode: variant.sortCode,
      swiftCode: variant.swiftCode
    }
  },
  country: { code: variant.countryCode, currency: variant.currency }
})

export const transformOrganisationCustomers = (data, sbi) => {
  return data.map((customer) => transformOrganisationCustomer(customer, sbi))
}

export const transformOrganisationCustomer = (
  { id, firstName, lastName, customerReference, role, privileges },
  sbi
) => ({
  personId: id,
  firstName,
  lastName,
  crn: customerReference,
  role,
  privileges,
  sbi
})

export function transformBusinessCustomerPrivilegesToPermissionGroups (
  privileges,
  permissionGroups
) {
  const customerPermissionGroups = []

  for (const permissionGroup of permissionGroups) {
    for (const permission of permissionGroup.permissions) {
      if (permission.privilegeNames.some((privilegeName) => privileges.includes(privilegeName))) {
        customerPermissionGroups.push({
          id: permissionGroup.id,
          level: permission.level,
          functions: permission.functions
        })
      }
    }
  }

  return customerPermissionGroups
}

export function transformPermissionGroupsToBusinessCustomerPrivileges (
  permissions,
  permissionGroups
) {
  return permissions.flatMap(({ id, level }) => {
    const permissionGroup = permissionGroups.find((group) => group.id === id)
    const permission = permissionGroup?.permissions.find((perm) => perm.level === level)
    // Privilege names ending in ' - SA' are Rural Payments service-account variants and
    // are not sent when writing authorisations.
    return (permission?.privilegeNames ?? []).filter(
      (privilegeName) => !privilegeName.endsWith(' - SA')
    )
  })
}

export const transformOrganisationToBusiness = (data) => ({
  info: {
    name: data?.name,
    reference: data?.businessReference,
    frn: data?.businessReference,
    vat: data?.taxRegistrationNumber,
    traderNumber: data?.traderNumber,
    vendorNumber: data?.vendorNumber,
    address: kitsAddressToDalAddress(data?.address),
    correspondenceAddress:
      (data?.correspondenceAddress && kitsAddressToDalAddress(data.correspondenceAddress)) || null,
    phone: {
      mobile: data?.mobile,
      landline: data?.landline,
      fax: data?.fax
    },
    correspondencePhone: {
      mobile: data?.correspondenceMobile,
      landline: data?.correspondenceLandline,
      fax: data?.correspondenceFax
    },
    email: {
      address: data?.email,
      validated: data?.emailValidated
    },
    correspondenceEmail: {
      address: data?.correspondenceEmail,
      validated: booleanise(data?.correspondenceEmailValidated)
    },
    legalStatus: {
      code: data?.legalStatus?.id,
      type: data?.legalStatus?.type
    },
    type: {
      code: data?.businessType?.id,
      type: data?.businessType?.type
    },
    registrationNumbers: {
      companiesHouse: data?.companiesHouseRegistrationNumber,
      charityCommission: data?.charityCommissionRegistrationNumber
    },
    additionalSbis: data?.additionalSbiIds || [],
    isAccountablePeopleDeclarationCompleted: booleanise(
      data?.isAccountablePeopleDeclarationCompleted
    ),
    dateStartedFarming: data?.dateStartedFarming ? new Date(data.dateStartedFarming) : null,
    lastUpdated: data?.lastUpdatedOn ? new Date(data.lastUpdatedOn) : null,
    landConfirmed: booleanise(data?.landConfirmed),
    isFinancialToBusinessAddress: booleanise(data?.isFinancialToBusinessAddr),
    isCorrespondenceAsBusinessAddress: booleanise(data?.isCorrespondenceAsBusinessAddr),
    hasLandInNorthernIreland: booleanise(data?.hasLandInNorthernIreland),
    hasLandInScotland: booleanise(data?.hasLandInScotland),
    hasLandInWales: booleanise(data?.hasLandInWales),
    hasAdditionalBusinessActivities: booleanise(data?.hasAdditionalBusinessActivities),
    additionalBusinessActivities:
      data?.additionalBusinessActivities?.map(({ id, type }) => ({ code: id, type })) || [],
    status: transformEntityStatus(data)
  },
  organisationId: data?.id?.toString(),
  sbi: data?.sbi?.toString()
})

export const transformOrganisationSearchResult = (data) => ({
  organisationId: data?.id?.toString(),
  sbi: data?.sbi?.toString(),
  name: data?.name,
  additionalSbis: data?.additionalSbiIds || [],
  address: (data?.address && kitsAddressToDalAddress(data.address)) || null,
  correspondenceAddress:
    (data?.correspondenceAddress && kitsAddressToDalAddress(data.correspondenceAddress)) || null,
  isFinancialToBusinessAddress: booleanise(data?.isFinancialToBusinessAddr),
  isCorrespondenceAsBusinessAddress: booleanise(data?.isCorrespondenceAsBusinessAddr),
  landConfirmed: booleanise(data?.landConfirmed),
  lastUpdated: data?.lastUpdatedOn ? new Date(data.lastUpdatedOn) : null,
  status: transformEntityStatus(data)
})

const orgDetailsUpdateMapping = {
  name: (data) => data.name,
  address: ({ address }) =>
    address ? dalAddressToKitsAddress(address?.withUprn || address.withoutUprn) : undefined,
  correspondenceAddress: ({ correspondenceAddress }) =>
    correspondenceAddress
      ? dalAddressToKitsAddress(
        correspondenceAddress?.withUprn || correspondenceAddress.withoutUprn
      )
      : undefined,
  isCorrespondenceAsBusinessAddr: (data) => data.isCorrespondenceAsBusinessAddress,
  email: (data) => data.email?.address,
  landline: (data) => data.phone?.landline,
  mobile: (data) => data.phone?.mobile,
  correspondenceEmail: (data) => data.correspondenceEmail?.address,
  correspondenceLandline: (data) => data.correspondencePhone?.landline,
  correspondenceMobile: (data) => data.correspondencePhone?.mobile,
  taxRegistrationNumber: (data) => data.vat
}

export const transformBusinessDetailsToOrgDetailsUpdate = (data) => {
  return transformMapping(orgDetailsUpdateMapping, data)
}

const orgAdditionalDetailsMapping = {
  companiesHouseRegistrationNumber: (data) =>
    data.registrationNumbers ? data.registrationNumbers.companiesHouse : undefined,
  charityCommissionRegistrationNumber: (data) =>
    data.registrationNumbers ? data.registrationNumbers?.charityCommission : undefined,
  businessType: (data) =>
    data.typeCode
      ? {
          id: data.typeCode
        }
      : undefined,
  dateStartedFarming: (data) =>
    data.dateStartedFarming ? new Date(data.dateStartedFarming).toISOString() : undefined,
  legalStatus: (data) =>
    data.legalStatusCode
      ? {
          id: data.legalStatusCode
        }
      : undefined
}

export const transformBusinessDetailsToOrgAdditionalDetailsUpdate = (data) => {
  return transformMapping(orgAdditionalDetailsMapping, data)
}

const fullOrgDetailsMapping = {
  ...orgDetailsUpdateMapping,
  ...orgAdditionalDetailsMapping,
  landConfirmed: (data) => data?.landConfirmed,
  traderNumber: (data) => data?.traderNumber,
  vendorNumber: (data) => data?.vendorNumber
}

export const transformBusinessDetailsToOrgDetailsCreate = (data) => {
  return transformMapping(fullOrgDetailsMapping, data)
}

export function transformCountyParishHoldings (data) {
  if (!Array.isArray(data)) {
    return null
  }

  return data
    .toSorted((a, b) => {
      const [aCounty, aParish, aHolding] = a.cph_number.split('/').map(Number)
      const [bCounty, bParish, bHolding] = b.cph_number.split('/').map(Number)

      return (
        aCounty - bCounty ||
        aParish - bParish ||
        aHolding - bHolding ||
        new Date(b.start_date) - new Date(a.start_date)
      )
    })
    .map(({
      cph_number: cphNumber,
      end_date: endDate,
      parish,
      species,
      start_date: startDate,
      x,
      y,
      address
    }) => ({
      address,
      cphNumber,
      endDate: endDate?.split('T')[0] || null,
      parish,
      species,
      startDate: startDate?.split('T')[0] || null,
      xCoordinate: x,
      yCoordinate: y
    }))
}

export function transformAgreements (agreements) {
  return agreements.map(transformAgreement)
}

function transformAgreement (agreement) {
  return {
    contractId: agreement.contract_id,
    name: agreement.agreement_name,
    status: agreement.status,
    contractType: agreement.contract_type,
    schemeYear: agreement.scheme_year,
    startDate: validateUpstreamTimestampToISO(agreement.start_date),
    endDate: validateUpstreamTimestampToISO(agreement.end_date),
    paymentSchedules: agreement.payment_schedules.map(transformPaymentSchedule)
  }
}

function transformPaymentSchedule (paymentSchedule) {
  return {
    optionCode: paymentSchedule.option_code,
    optionDescription: paymentSchedule.option_description,
    commitmentGroupStartDate: validateUpstreamTimestampToISO(
      paymentSchedule.commitment_group_start_date
    ),
    commitmentGroupEndDate: validateUpstreamTimestampToISO(
      paymentSchedule.commitment_group_end_date
    ),
    year: paymentSchedule.year,
    sheetName: paymentSchedule.sheet_name,
    parcelName: paymentSchedule.parcel_name,
    actionArea: convertSquareMetersToHectares(paymentSchedule.action_area),
    actionMTL: paymentSchedule.action_mtl,
    actionUnits: paymentSchedule.action_units,
    parcelTotalArea: convertSquareMetersToHectares(paymentSchedule.parcel_total_area),
    startDate: validateUpstreamTimestampToISO(paymentSchedule.payment_schedule_start_date),
    endDate: validateUpstreamTimestampToISO(paymentSchedule.payment_schedule_end_date)
  }
}

export const transformApplications = (applications) => applications.map(transformApplication)

const transformApplication = (application) => ({
  sbi: application.sbi,
  id: application.application_id,
  subjectId: application.subject_id,
  year: application.year,
  name: application.application_name,
  moduleCode: application.module_code,
  scheme: application.scheme,
  statusCodeP: application.status_code_p,
  statusCodeS: application.status_code_s,
  status: application.status,
  submissionDate: transformDateTimeToISO(application.submission_date),
  portalStatusP: application.portal_status_p,
  portalStatusS: application.portal_status_s,
  portalStatus: application.portal_status,
  active: /^yes$/i.test(application.fg_active),
  transitionId: application.transition_id,
  transitionName: application.transition_name,
  agreementReferences: application.agreement_ref?.split(/, ?/) || [],
  transitionHistory: (application.application_history || []).map(transformTransitions)
})
const transformTransitions = ({
  transition_id: transitionId,
  transition_name: transitionName,
  dt_transition: transitionDate,
  check_status: checkStatus
}) => ({
  id: transitionId,
  name: transitionName,
  timestamp: transformDateTimeToISO(transitionDate),
  checkStatus
})

const bankAccountTransformers = {
  ukBusiness: transformUkBusinessAccount,
  ukPersonal: transformUkPersonalAccount,
  ukBusinessBuildingSociety: transformUkBusinessBuildingSocietyAccount,
  ukPersonalBuildingSociety: transformUkPersonalBuildingSocietyAccount,
  euBusiness: transformEuBusinessAccount,
  euPersonal: transformEuPersonalAccount
}

export function transformBankChangeInputToSubmission (
  input,
  { organisationId, personId, frn },
  now = new Date()
) {
  const { sbi, crn, account } = input

  // `account` is a @oneOf input: exactly one entry is present.
  const [variantKey, variant] = Object.entries(account)[0]
  const transformVariant = bankAccountTransformers[variantKey]

  if (!transformVariant) {
    throw new Error(`Unknown bank account variant: ${variantKey}`)
  }

  return {
    organisationId,
    personId,
    sbi: `${sbi}`,
    frn: `${frn}`,
    crn: `${crn}`,
    submissionDateTime: formatDateAsUtcDateTime(now),
    ...transformVariant(variant)
  }
}
