import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'
import { getNamedType, GraphQLUnionType, isObjectType, isUnionType } from 'graphql'
import {
  ALL_CONSUMERS,
  getRootTypeNames,
  isConsumerPermitted,
  isServiceAccountPermitted,
  isUserTypePermitted
} from '../../auth/permissions.js'

/**
 * The caller type for a service account, given in place of an end-user type (`INTERNAL` or
 * `EXTERNAL`). It is not a `UserAccessType`, so no `@auth(userType: [...])` can list it.
 */
export const SERVICE_ACCOUNT = 'SERVICE_ACCOUNT'

/**
 * Whether a field's `@auth` would let the previewed caller use it, by the same rules as the
 * `@auth` directive, with two differences for the playground:
 * - with no recognised consumer (`authName` undefined), fields open to `ALL_CONSUMERS` are shown,
 *   so Sandbox still loads and shows what any authorised consumer can use
 * - with no caller type given, `userType` restrictions are ignored, so the schema shows what every
 *   kind of end user can use
 */
function isFieldPermitted (authDirective, authName, callerType, isMutationField) {
  const consumerPermitted = authName
    ? isConsumerPermitted(authName, authDirective.consumers)
    : authDirective.consumers.includes(ALL_CONSUMERS)
  const userTypePermitted = !callerType || isUserTypePermitted(callerType, authDirective.userType)
  const serviceAccountPermitted =
    callerType !== SERVICE_ACCOUNT || isServiceAccountPermitted(authName, isMutationField)
  return consumerPermitted && userTypePermitted && serviceAccountPermitted
}

const fieldKey = (typeName, fieldName) => `${typeName}.${fieldName}`

/**
 * The fields hidden by their own `@auth` (or, on a root type, by having no `@auth`), as
 * `Type.field` keys.
 */
function findDeniedFields (schema, objectTypes, authName, callerType) {
  const mutationTypeName = schema.getMutationType()?.name
  const rootTypeNames = getRootTypeNames(schema)

  const isDenied = (type, field) => {
    const authDirective = getDirective(schema, field, 'auth')?.[0]
    return authDirective
      ? !isFieldPermitted(authDirective, authName, callerType, type.name === mutationTypeName)
      : rootTypeNames.has(type.name)
  }

  return new Set(
    objectTypes.flatMap((type) =>
      Object.values(type.getFields())
        .filter((field) => isDenied(type, field))
        .map((field) => fieldKey(type.name, field.name))
    )
  )
}

/**
 * A field is visible if it isn't denied and the type it returns still has something visible.
 */
const isFieldVisible = (typeName, field, deniedFields, emptiedTypes) =>
  !deniedFields.has(fieldKey(typeName, field.name)) &&
  !emptiedTypes.has(getNamedType(field.type).name)

/**
 * The names of the object and union types with nothing visible. Emptying one type can empty
 * another that refers to it, so this repeats until no more types empty out.
 */
function findEmptiedTypes (types, deniedFields) {
  const emptiedTypes = new Set()

  const hasNothingVisible = (type) =>
    isUnionType(type)
      ? type.getTypes().every((member) => emptiedTypes.has(member.name))
      : !Object.values(type.getFields()).some((field) =>
          isFieldVisible(type.name, field, deniedFields, emptiedTypes)
        )

  let newlyEmptied
  do {
    newlyEmptied = types.filter((type) => !emptiedTypes.has(type.name) && hasNothingVisible(type))
    newlyEmptied.forEach((type) => emptiedTypes.add(type.name))
  } while (newlyEmptied.length > 0)

  return emptiedTypes
}

/**
 * Removes fields from the schema that the given authorised entity (`authName`, e.g.
 * `SINGLE_FRONT_DOOR`) and, if given, caller type (`INTERNAL`, `EXTERNAL` or `SERVICE_ACCOUNT`)
 * can't use per `@auth(consumers: [...], userType: [...])`, for use in a playground-only schema
 * variant (the real `@auth` resolver wrapping from authDirectiveTransformer still enforces access
 * at execution time regardless).
 *
 * Uses the `@auth` rules from app/auth/permissions.js (see isFieldPermitted for the playground's
 * differences): root fields without `@auth` are denied to every caller so are hidden, and other
 * fields without `@auth` are protected by their parents so stay visible.
 *
 * A type left with no visible fields can't be used, so it is removed, along with every field that
 * returns it (and its membership of any union). That can leave a parent type with no visible
 * fields in turn, so removal cascades up to the root. A Mutation or Subscription type with no
 * visible fields is removed; Query is required, so an empty Query is an error.
 */
export function restrictSchemaVisibility (schema, authName, callerType) {
  const types = Object.values(schema.getTypeMap()).filter(({ name }) => !name.startsWith('__'))
  const objectTypes = types.filter(isObjectType)
  const unionTypes = types.filter(isUnionType)

  const deniedFields = findDeniedFields(schema, objectTypes, authName, callerType)
  const emptiedTypes = findEmptiedTypes([...objectTypes, ...unionTypes], deniedFields)

  if (emptiedTypes.has(schema.getQueryType()?.name)) {
    throw new Error(
      `No Query fields are visible to consumer ${authName} with caller type ${callerType ?? 'any'}`
    )
  }

  const removeIfEmptied = (type) => (emptiedTypes.has(type.name) ? null : type)

  return mapSchema(schema, {
    [MapperKind.OBJECT_TYPE]: removeIfEmptied,
    [MapperKind.MUTATION]: removeIfEmptied,
    [MapperKind.SUBSCRIPTION]: removeIfEmptied,
    [MapperKind.UNION_TYPE] (type) {
      if (emptiedTypes.has(type.name)) {
        return null
      }
      const config = type.toConfig()
      return new GraphQLUnionType({
        ...config,
        types: config.types.filter((member) => !emptiedTypes.has(member.name))
      })
    },
    [MapperKind.OBJECT_FIELD] (fieldConfig, fieldName, typeName) {
      const field = schema.getType(typeName).getFields()[fieldName]
      return isFieldVisible(typeName, field, deniedFields, emptiedTypes) ? fieldConfig : null
    }
  })
}
