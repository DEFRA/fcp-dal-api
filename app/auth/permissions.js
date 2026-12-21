/**
 * The `@auth` access rules as plain predicates, shared by the `@auth` directive (which enforces
 * them at execution, app/auth/authenticate.js) and the playground's schema filter (which hides
 * fields they would deny, app/graphql/directives/authVisibilityFilter.js), so the two can't drift.
 */

/**
 * The `DalConsumer` that makes a field available to any authorised DAL consumer.
 */
export const ALL_CONSUMERS = 'ALL_CONSUMERS'

/**
 * The authorised entity that is permitted every consumer-restricted field.
 */
export const ADMIN = 'ADMIN'

/**
 * Whether an authorised entity satisfies an `@auth(consumers: [...])` allow-list: `ADMIN` always
 * does, any authorised entity satisfies `ALL_CONSUMERS`, and an unauthorised caller (no
 * `authName`) never does.
 *
 * @param {string|undefined} authName the authorisation name from `getAuthorisedEntity`
 * @param {string[]} allowedConsumers the `consumers` of the `@auth` directive
 * @returns {boolean}
 */
export function isConsumerPermitted(authName, allowedConsumers) {
  if (!authName) {
    return false
  }
  return (
    authName === ADMIN ||
    allowedConsumers.includes(ALL_CONSUMERS) ||
    allowedConsumers.includes(authName)
  )
}

/**
 * Whether an end-user type satisfies an `@auth(userType: [...])` allow-list. A field with no
 * `userType` restriction, or one including `ALL`, is permitted to every caller; otherwise the
 * caller must be an end user of a listed type. ADMIN does not bypass this - the restriction is on
 * the type of end user, not the calling system.
 *
 * @param {'INTERNAL'|'EXTERNAL'|undefined} userType the end user's type, if there is one
 * @param {string[]|undefined} allowedUserTypes the `userType` of the `@auth` directive
 * @returns {boolean}
 */
export function isUserTypePermitted(userType, allowedUserTypes) {
  if (!allowedUserTypes?.length || allowedUserTypes.includes('ALL')) {
    return true
  }
  return Boolean(userType) && allowedUserTypes.includes(userType)
}

/**
 * Whether a service account may use a field: service accounts are read-only, so mutations are
 * denied to them unless the calling system is `ADMIN`. This is on top of the consumer and user
 * type rules; a service account has no end-user type, so it never satisfies a restricted
 * `userType`.
 *
 * @param {string|undefined} authName the authorisation name from `getAuthorisedEntity`
 * @param {boolean} isMutationField whether the field is on the schema's mutation type
 * @returns {boolean}
 */
export function isServiceAccountPermitted(authName, isMutationField) {
  return authName === ADMIN || !isMutationField
}

/**
 * The names of the schema's root types (Query, Mutation and Subscription, where defined). Root
 * fields without `@auth` are denied to every caller.
 *
 * @param {import('graphql').GraphQLSchema} schema
 * @returns {Set<string>}
 */
export function getRootTypeNames(schema) {
  return new Set(
    [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
      .filter(Boolean)
      .map(({ name }) => name)
  )
}
