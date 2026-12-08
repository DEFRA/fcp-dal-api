import { StatusCodes } from 'http-status-codes'
import { NotFound } from '../../errors/graphql.js'
import { RURALPAYMENTS_API_NOT_FOUND_001 } from '../../logger/codes.js'
import { formatDateAsUtcDateTime } from '../../utils/date.js'
import { postPutHeaders } from '../../utils/headers.js'
import { getSearchOffsetAndLimit } from '../../utils/pagination.js'
import { RuralPayments, SELF_SERVICE_PORTAL_MODULE } from './RuralPayments.js'

export const formatDateDDMMMYY = (date) => {
  // Convert date to 'DD-MMM-YY, e.g. 19-Jul-20
  const day = date.toLocaleString('en-US', { day: '2-digit' }) // 01
  const month = date.toLocaleString('en-US', { month: 'short' }) // "Sep"
  const year = date.toLocaleString('en-US', { year: '2-digit' }) // "25"
  return `${day}-${month}-${year}`
}

export const formatDateDDMMYY = (date) => {
  // Convert date to 'DDMMYY', e.g. 190720
  const day = date.toLocaleString('en-US', { day: '2-digit' }) // "01"
  const month = date.toLocaleString('en-US', { month: '2-digit' }) // "09"
  const year = date.toLocaleString('en-US', { year: '2-digit' }) // "25"
  return `${day}${month}${year}`
}

// Upstream requires bbox; '0,0,0,0' disables the spatial filter so `group` does the narrowing
function parcelGeometriesParams({ group, date } = {}) {
  const params = { bbox: '0,0,0,0' }
  if (group) {
    params.group = group
  }
  if (date) {
    params.historicDate = formatDateDDMMYY(new Date(date))
  }
  return params
}

export class RuralPaymentsBusiness extends RuralPayments {
  async createOrganisationByPersonId(personId, orgDetails) {
    const response = await this.post(`organisation/create/${personId}`, {
      body: orgDetails,
      headers: postPutHeaders
    })
    return response._data
  }

  async getOrganisationById(organisationId) {
    const organisationResponse = await this.get(`organisation/${organisationId}`)

    if (!organisationResponse?._data?.id) {
      this.logger.warn(
        `#datasource - Rural payments - organisation not found for organisation ID: ${organisationId}`,
        { organisationId, code: RURALPAYMENTS_API_NOT_FOUND_001 }
      )
      throw new NotFound('Rural payments organisation not found')
    }

    return organisationResponse._data
  }

  /**
   * Finds the Rural Payments organisation for an SBI. A thin wrapper around organisationSearch
   * that asks for a single result and treats an empty result as not found.
   * @param {string} sbi the business's SBI
   * @returns {Promise<object>} the first matching organisation search result (includes its id)
   * @throws {NotFound} if no organisation matches the SBI
   */
  async organisationSearchBySbi(sbi) {
    const { data } = await this.organisationSearch('SBI', sbi, { perPage: 1 })

    if (!data.length) {
      this.logger.warn(
        '#datasource - Rural payments - organisation not found for organisation SBI',
        { sbi, code: RURALPAYMENTS_API_NOT_FOUND_001 }
      )
      throw new NotFound('Rural payments organisation not found')
    }

    return data[0]
  }

  async organisationSearch(searchFieldType, primarySearchPhrase, pagination) {
    const { offset, limit } = getSearchOffsetAndLimit(pagination)

    const body = JSON.stringify({
      searchFieldType,
      primarySearchPhrase,
      offset,
      limit
    })

    const response = await this.post('organisation/search', {
      body,
      headers: postPutHeaders
    })

    return {
      data: response?._data ?? [],
      page: response?._page
    }
  }

  async getOrganisationCustomersByOrganisationId(organisationId) {
    const response = await this.get(`authorisation/organisation/${organisationId}`)
    return response._data
  }

  getParcelsByOrganisationIdAndDate(organisationId, date) {
    const formattedDate = formatDateDDMMMYY(new Date(date))

    return this.get(`lms/organisation/${organisationId}/parcels/historic/${formattedDate}`)
  }

  getParcelEffectiveDatesByOrganisationIdAndDate(organisationId, date) {
    const formattedDate = formatDateDDMMMYY(new Date(date))

    return this.get(`lms/organisation/${organisationId}/parcel-details/historic/${formattedDate}`)
  }

  getCoversByOrgSheetParcelIdDate(organisationId, sheetId, parcelId, date) {
    const formattedDate = formatDateDDMMMYY(new Date(date))

    return this.get(
      `lms/organisation/${organisationId}/parcel/sheet-id/${sheetId}/parcel-id/${parcelId}/historic/${formattedDate}/land-covers`
    )
  }

  getCoversSummaryByOrganisationIdAndDate(organisationId, date) {
    const formattedDate = formatDateDDMMMYY(new Date(date))

    return this.get(`lms/organisation/${organisationId}/covers-summary/historic/${formattedDate}`)
  }

  /**
   * Parcel geometries for an organisation as a GeoJSON-style feature collection
   * (coordinates in EPSG:27700). Upstream requires bbox; '0,0,0,0' disables the
   * spatial filter so `group` (a National Grid reference) does the narrowing.
   * Upstream also caches by organisationId + group + historicDate in that case.
   * @param {string} organisationId
   * @param {{ group?: string, date?: Date|string }} filters
   */
  getParcelGeometriesByOrganisationId(organisationId, filters) {
    return this.get(`lms/organisation/${organisationId}/geometries`, {
      params: parcelGeometriesParams(filters)
    })
  }

  /**
   * As getParcelGeometriesByOrganisationId, but resolves to the upstream response with its body
   * unread (see BaseRESTDataSource.fetchUnparsed), so a large payload can be streamed to the
   * client without being parsed and re-serialised.
   * @param {string} organisationId
   * @param {{ group?: string, date?: Date|string }} filters
   * @returns {Promise<{ response: Response }>}
   */
  getParcelGeometriesResponseByOrganisationId(organisationId, filters) {
    return this.fetchUnparsed(`lms/organisation/${organisationId}/geometries`, {
      params: parcelGeometriesParams(filters)
    })
  }

  async getCountyParishHoldingsBySBI(sbi) {
    const response = await this.get(`SitiAgriApi/cv/cphByBusiness/sbi/${sbi}/list`, {
      params: {
        pointInTime: formatDateAsUtcDateTime(new Date())
      }
    })
    return response.data
  }

  async updateOrganisationDetails(organisationId, orgDetails) {
    const response = this.put(`organisation/${organisationId}/business-details`, {
      body: orgDetails,
      headers: postPutHeaders
    })

    return response
  }

  async getAgreementsBySBI(sbi) {
    const response = await this.get(`SitiAgriApi/cv/agreementsByBusiness/sbi/${sbi}/list`)
    return response.data
  }

  async getApplicationsBySBI(sbi) {
    const response = await this.get(`SitiAgriApi/cv/appByBusiness/sbi/${sbi}/list`)
    return response.data
  }

  async updateOrganisationAdditionalDetails(organisationId, orgAdditionalDetails) {
    const response = this.put(`organisation/${organisationId}/additional-business-details`, {
      body: orgAdditionalDetails,
      headers: postPutHeaders
    })

    return response
  }

  async lockOrganisation(organisationId, body) {
    try {
      const response = await this.post(`organisation/${organisationId}/lock`, {
        body: {
          partyNoteType: 'LockOrganisation',
          ...body
        },
        headers: postPutHeaders
      })

      return response
    } catch (error) {
      if (error?.extensions?.http?.status === StatusCodes.INTERNAL_SERVER_ERROR) {
        const organisation = await this.getOrganisationById(organisationId)
        if (organisation.locked) {
          throw new Error('Business is already locked')
        }
      }
      throw error
    }
  }

  async unlockOrganisation(organisationId, body) {
    try {
      const response = await this.post(`organisation/${organisationId}/unlock`, {
        body: {
          partyNoteType: 'UnlockOrganisation',
          ...body
        },
        headers: postPutHeaders
      })

      return response
    } catch (error) {
      if (error?.extensions?.http?.status === StatusCodes.INTERNAL_SERVER_ERROR) {
        const organisation = await this.getOrganisationById(organisationId)
        if (!organisation.locked) {
          throw new Error('Business is already unlocked')
        }
      }
      throw error
    }
  }

  async reactivateOrganisation(organisationId, body) {
    try {
      const response = await this.post(`organisation/${organisationId}/reactivate`, {
        body: {
          partyNoteType: 'ReactivateOrganisation',
          ...body
        },
        headers: postPutHeaders
      })

      return response
    } catch (error) {
      if (error?.extensions?.http?.status === StatusCodes.INTERNAL_SERVER_ERROR) {
        const organisation = await this.getOrganisationById(organisationId)
        if (!organisation.deactivated) {
          throw new Error('Business is not deactivated')
        }
      }
      throw error
    }
  }

  async deactivateOrganisation(organisationId, body) {
    try {
      const response = await this.post(`organisation/${organisationId}/deactivate`, {
        body: {
          partyNoteType: 'DeactivateOrganisation',
          ...body
        },
        headers: postPutHeaders
      })

      return response
    } catch (error) {
      if (error?.extensions?.http?.status === StatusCodes.INTERNAL_SERVER_ERROR) {
        const organisation = await this.getOrganisationById(organisationId)
        if (!organisation.locked) {
          throw new Error(
            'Business deactivation failed. Business status is not in lock state or business does not exist'
          )
        }
      }
      throw error
    }
  }

  async submitBankChange(submission) {
    return this.post('bank-change-service/v1/submit', {
      body: submission,
      headers: postPutHeaders
    })
  }

  async validateBankChange(submission) {
    return this.post('bank-change-service/v1/validate', {
      body: submission,
      headers: postPutHeaders
    })
  }

  async getBankChangeLockedStatus(organisationId, personId) {
    return this.get(`bank-change-service/v1/locked-status/${organisationId}/${personId}`)
  }

  async getBankChangeAccountStatus(organisationId) {
    return this.get(`bank-change-service/v1/account-status/${organisationId}`)
  }

  async getExistingBankAccounts(frn) {
    return this.get(`bank-change-service/v1/existing-accounts/${frn}`)
  }

  async getAuthorisedFunctionsByOrganisationId(organisationId, functions) {
    const query = new URLSearchParams({
      functions: functions.join('|'),
      module: SELF_SERVICE_PORTAL_MODULE,
      timestamp: Date.now()
    })
    const response = await this.get(
      `SitiAgriApi/authorisation/organisation/${organisationId}/byFunction?${query}`
    )
    return response.data
  }

  async getLandUseByBusinessParcel(sbi, sheetId, parcelId, date = new Date()) {
    const response = await this.get(
      `SitiAgriApi/cv/landUseByBusinessParcel/sheet/${sheetId}/parcel/${parcelId}/sbi/${sbi}/list`,
      {
        params: {
          // pointInTime: current date/time formatted as `YYYY-MM-DD hh:mm:ss`
          pointInTime: formatDateAsUtcDateTime(new Date(date))
        }
      }
    )
    return response.data
  }

  async createAuthorisationForOrganisation(organisationId, body) {
    return this.post(`SitiAgriApi/authorisation/organisation/${organisationId}/authorisation`, {
      body,
      headers: postPutHeaders
    })
  }

  async updateAuthorisationForPersonOnOrganisation(organisationId, personId, body) {
    return this.put(
      `SitiAgriApi/authorisation/organisation/${organisationId}/authorisation/person/${personId}`,
      {
        body,
        headers: postPutHeaders
      }
    )
  }
}
