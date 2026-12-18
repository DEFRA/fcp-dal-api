import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'
import { getNamedType, GraphQLUnionType, isObjectType, isUnionType } from 'graphql'

const allConsumers = 'ALL_CONSUMERS'

function isVisibleToConsumer(consumers, authName) {
  return consumers.includes(allConsumers) || consumers.includes(authName)
}

/**
 * Mirrors checkUserAccess: a field with no `userType` restriction, or one including `ALL`, is
 * visible to every user type. With no user type given, `userType` restrictions are ignored.
 */
function isVisibleToUserType(allowedUserTypes, userType) {
  return (
    !userType ||
    !allowedUserTypes?.length ||
    allowedUserTypes.includes('ALL') ||
    allowedUserTypes.includes(userType)
  )
}

/**
 * Removes fields from the schema that the given authorised entity (`authName`, e.g.
 * `SINGLE_FRONT_DOOR`) isn't allowed to see per `@auth(consumers: [...])`, for use in a
 * playground-only schema variant (the real `@auth` resolver wrapping from authDirectiveTransformer
 * still enforces access at execution time regardless).
 *
 * Mirrors authDirectiveTransformer: root fields without `@auth` are denied to every caller so are
 * hidden, other fields without `@auth` are protected by their parents so stay visible, and ADMIN
 * sees everything else. `userType` restrictions depend on the end user, not the consumer, so are
 * only applied when a `userType` (`INTERNAL` or `EXTERNAL`) is given - unlike the consumer check,
 * ADMIN does not bypass them (as in checkUserAccess).
 *
 * A type left with no visible fields can't be used, so it is removed, along with every field that
 * returns it (and its membership of any union). That can leave a parent type with no visible
 * fields in turn, so removal cascades up to the root. A Mutation or Subscription type with no
 * visible fields is removed; Query is required, so an empty Query is an error.
 */
export function restrictSchemaVisibility(schema, authName, userType) {
  const queryTypeName = schema.getQueryType()?.name
  const rootTypeNames = new Set(
    [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
      .filter(Boolean)
      .map(({ name }) => name)
  )

  const objectTypes = Object.values(schema.getTypeMap()).filter(
    (type) => isObjectType(type) && !type.name.startsWith('__')
  )
  const unionTypes = Object.values(schema.getTypeMap()).filter(isUnionType)

  // Fields hidden by their own @auth (or, on a root type, by having no @auth)
  const deniedFields = new Set()
  for (const type of objectTypes) {
    for (const [fieldName, field] of Object.entries(type.getFields())) {
      const authDirective = getDirective(schema, field, 'auth')?.[0]
      const denied = authDirective
        ? (authName !== 'ADMIN' && !isVisibleToConsumer(authDirective.consumers, authName)) ||
          !isVisibleToUserType(authDirective.userType, userType)
        : rootTypeNames.has(type.name)
      if (denied) deniedFields.add(`${type.name}.${fieldName}`)
    }
  }

  // Types with nothing visible, found by repeating until no more types empty out
  const emptiedTypes = new Set()
  const isFieldVisible = (type, fieldName, field) =>
    !deniedFields.has(`${type.name}.${fieldName}`) &&
    !emptiedTypes.has(getNamedType(field.type).name)

  let changed = true
  while (changed) {
    changed = false
    for (const type of objectTypes) {
      if (emptiedTypes.has(type.name)) continue
      const hasVisibleField = Object.entries(type.getFields()).some(([fieldName, field]) =>
        isFieldVisible(type, fieldName, field)
      )
      if (!hasVisibleField) {
        emptiedTypes.add(type.name)
        changed = true
      }
    }
    for (const type of unionTypes) {
      if (emptiedTypes.has(type.name)) continue
      if (type.getTypes().every((member) => emptiedTypes.has(member.name))) {
        emptiedTypes.add(type.name)
        changed = true
      }
    }
  }

  if (emptiedTypes.has(queryTypeName)) {
    throw new Error(
      `No Query fields are visible to consumer ${authName} with user type ${userType ?? 'any'}`
    )
  }

  const hiddenFields = new Set()
  for (const type of objectTypes) {
    for (const [fieldName, field] of Object.entries(type.getFields())) {
      if (!isFieldVisible(type, fieldName, field)) hiddenFields.add(`${type.name}.${fieldName}`)
    }
  }

  const removeIfEmptied = (type) => (emptiedTypes.has(type.name) ? null : type)

  return mapSchema(schema, {
    [MapperKind.OBJECT_TYPE]: removeIfEmptied,
    [MapperKind.MUTATION]: removeIfEmptied,
    [MapperKind.SUBSCRIPTION]: removeIfEmptied,
    [MapperKind.UNION_TYPE](type) {
      if (emptiedTypes.has(type.name)) return null
      const config = type.toConfig()
      return new GraphQLUnionType({
        ...config,
        types: config.types.filter((member) => !emptiedTypes.has(member.name))
      })
    },
    [MapperKind.OBJECT_FIELD](fieldConfig, fieldName, typeName) {
      return hiddenFields.has(`${typeName}.${fieldName}`) ? null : fieldConfig
    }
  })
}
