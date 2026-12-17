import { getDirective, MapperKind, mapSchema } from '@graphql-tools/utils'
import { isObjectType } from 'graphql'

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
 * If every Mutation/Subscription field would be hidden, that root type is removed. Any other type
 * is never left with zero fields, since GraphQL requires object types to define at least one - if
 * every field on it would be hidden, the last one is kept visible instead.
 */
export function restrictSchemaVisibility(schema, authName, userType) {
  const rootTypeNames = new Set(
    [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
      .filter(Boolean)
      .map(({ name }) => name)
  )

  // Mutation/Subscription are optional, so are dropped entirely rather than left with a field the
  // consumer can't call; Query (required) and other types fall back to keeping one field visible
  const removableRootTypeNames = new Set(
    [schema.getMutationType(), schema.getSubscriptionType()].filter(Boolean).map(({ name }) => name)
  )

  const fieldsToHide = new Set()
  const typesToRemove = new Set()
  for (const type of Object.values(schema.getTypeMap())) {
    if (!isObjectType(type) || type.name.startsWith('__')) continue

    const fields = type.getFields()
    const fieldNames = Object.keys(fields)
    const hiddenFieldNames = fieldNames.filter((fieldName) => {
      const authDirective = getDirective(schema, fields[fieldName], 'auth')?.[0]
      if (!authDirective) {
        return rootTypeNames.has(type.name)
      }
      const consumerHidden =
        authName !== 'ADMIN' && !isVisibleToConsumer(authDirective.consumers, authName)
      return consumerHidden || !isVisibleToUserType(authDirective.userType, userType)
    })

    const allHidden = hiddenFieldNames.length === fieldNames.length
    if (allHidden && removableRootTypeNames.has(type.name)) {
      typesToRemove.add(type.name)
      continue
    }

    const keepLastFieldVisible = allHidden
    const toHide = keepLastFieldVisible ? hiddenFieldNames.slice(0, -1) : hiddenFieldNames

    toHide.forEach((fieldName) => fieldsToHide.add(`${type.name}.${fieldName}`))
  }

  return mapSchema(schema, {
    [MapperKind.MUTATION](type) {
      return typesToRemove.has(type.name) ? null : type
    },
    [MapperKind.SUBSCRIPTION](type) {
      return typesToRemove.has(type.name) ? null : type
    },
    [MapperKind.OBJECT_FIELD](fieldConfig, fieldName, typeName) {
      return fieldsToHide.has(`${typeName}.${fieldName}`) ? null : fieldConfig
    }
  })
}
