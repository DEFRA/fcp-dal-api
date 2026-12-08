import { RuralPayments } from './RuralPayments.js'
import { formatDateDDMMYY } from './RuralPaymentsBusiness.js'

// Upstream requires bbox; '0,0,0,0' disables the spatial filter so `group` does the narrowing.
// Upstream also caches by organisationId + group + historicDate in that case.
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

/**
 * Parcel geometries, kept apart from RuralPaymentsBusiness because the responses can be very large
 * (~50MB for all of the largest businesses' parcels).
 *
 * Requests aren't deduplicated: RESTDataSource deep-clones (lodash cloneDeep) the parsed body of
 * every deduplicated response, even when nothing else shares it. For all geometries of a large
 * business that clone took two-thirds of the CPU (3.8s of 5.7s at 0.5 vCPU) and ~250MiB more memory
 * per request (see docs/geometries-load-test.md), and a GraphQL request rarely fetches the same
 * geometries twice.
 */
export class RuralPaymentsLandGeometries extends RuralPayments {
  requestDeduplicationPolicyFor() {
    return { policy: 'do-not-deduplicate' }
  }

  /**
   * Parcel geometries for an organisation as a GeoJSON-style feature collection (coordinates in
   * EPSG:27700).
   * @param {string} organisationId
   * @param {{ group?: string, date?: Date|string }} filters `group` is a sheetId prefix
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
}
