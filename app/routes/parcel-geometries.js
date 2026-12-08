import { Readable } from 'node:stream'
import { checkAuthEntity } from '../auth/authenticate.js'
import { config } from '../config.js'
import { BadRequest } from '../errors/graphql.js'
import { context as buildRequestContext } from '../graphql/context.js'
import { publishRouteAudit } from '../graphql/plugins/audit.js'
import { logGraphQLError } from '../graphql/plugins/error-logging.js'
import { retrieveOrgIdBySbi } from '../graphql/resolvers/business/common.js'
import { validateDateInput } from '../utils/date.js'

const PATH = '/business/{sbi}/land/parcel-geometries'
const AUDIT_ROOT = `GET ${PATH}`

// The same consumers that may call the `business` GraphQL query, which parcelGeometries sits under
const ALLOWED_SERVICES = [
  'CONSOLIDATED_VIEW',
  'SINGLE_FRONT_DOOR',
  'GRANTS_UI',
  'LAND_GRANTS_API',
  'LAND_APP_TECH_SPIKES'
]

const SBI_PATTERN = /^[1-9][0-9]{8}$/
const GROUP_PATTERN = /^[A-Z]{2}\d{0,4}$/

function validateInput({ sbi, group, date }) {
  if (!SBI_PATTERN.test(sbi)) {
    throw new BadRequest('sbi must be a 9-digit number')
  }
  if (group !== undefined && !GROUP_PATTERN.test(group)) {
    throw new BadRequest('group must be two letters followed by 0-4 digits, e.g. SS7607')
  }
  if (date !== undefined) {
    validateDateInput(date)
  }
}

// Converts the GraphQLError subclasses (app/errors/graphql.js) the context, auth checks and data
// sources throw into an HTTP response. Upstream (5xx) details aren't returned to the client.
function errorResponse(h, error) {
  const status = error.extensions?.http?.status ?? 500
  const response = h
    .response({
      statusCode: status,
      error: error.extensions?.code ?? 'INTERNAL_SERVER_ERROR',
      message: status < 500 ? error.message : 'Internal server error'
    })
    .code(status)
  for (const [name, value] of error.extensions?.http?.headers ?? []) {
    response.header(name, value)
  }
  return response
}

/**
 * Experimental (WIP). Parcel geometries for a business as a GeoJSON FeatureCollection, exactly as
 * upstream returns it, with coordinates in EPSG:27700. The same data as the
 * `business.land.parcelGeometries` GraphQL query, but the upstream response body is streamed
 * straight to the client rather than being parsed, cloned and re-serialised, which for the
 * largest businesses (~50MB) is too slow and uses too much memory for GraphQL.
 *
 * Query parameters (both optional): `group`, a sheetId prefix (see the GraphQL query's
 * description), and `date`, for historic geometries (ISO 8601, e.g. 2020-01-01).
 *
 * Takes the same authentication headers as /graphql.
 */
export const parcelGeometriesRoute = {
  method: 'GET',
  path: PATH,
  async handler(request, h) {
    const { sbi } = request.params
    const { group, date } = request.query

    let contextValue
    try {
      // Authenticates the caller and the end user, and audits a failure, as for /graphql
      contextValue = await buildRequestContext({ request })
    } catch (error) {
      return errorResponse(h, error)
    }

    const auditInfo = { path: { key: AUDIT_ROOT } }
    contextValue.auditTrail.recordAccount(auditInfo, 'sbi', sbi)
    contextValue.auditTrail.recordEntity(auditInfo, {
      entity: 'parcel-geometry-list',
      action: 'read',
      entityid: group ? `${sbi}-${group}` : sbi
    })

    try {
      if (contextValue.deferredAuthError) {
        // only deferred for the GraphQL dashboard's anonymous introspection
        throw contextValue.deferredAuthError
      }
      if (!config.get('auth.disabled')) {
        checkAuthEntity(contextValue.auth.authName, ALLOWED_SERVICES)
      }
      validateInput({ sbi, group, date })

      const organisationId = await retrieveOrgIdBySbi(sbi, contextValue)
      contextValue.auditTrail.recordAccount(auditInfo, 'organisationId', organisationId)

      const { ruralPaymentsLandGeometries } = contextValue.dataSources
      const { response } =
        await ruralPaymentsLandGeometries.getParcelGeometriesResponseByOrganisationId(
          organisationId,
          { group, date }
        )

      await publishRouteAudit({ contextValue, rootSelection: AUDIT_ROOT })

      return h
        .response(Readable.fromWeb(response.body))
        .type(response.headers.get('content-type') ?? 'application/json')
    } catch (error) {
      logGraphQLError(contextValue.requestLogger, error)
      await publishRouteAudit({ contextValue, rootSelection: AUDIT_ROOT, error })
      return errorResponse(h, error)
    }
  }
}
