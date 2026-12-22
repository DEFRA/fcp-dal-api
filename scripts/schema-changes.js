import { CriticalityLevel, diff } from '@graphql-inspector/core'
import { buildSchema, isObjectType, isRequiredArgument, isRequiredInputField } from 'graphql'

const allUserTypes = ['INTERNAL', 'EXTERNAL', 'NO_END_USER']
const defaultImpact = {
  BREAKING: 'Existing operations may fail.',
  DANGEROUS: 'Existing operations may behave differently.',
  SAFE: 'Existing operations remain valid.'
}

function isNowRequired (change, schema) {
  const { type, meta } = change

  if (type === 'FIELD_ARGUMENT_DEFAULT_CHANGED') {
    const field = schema.getType(meta.typeName).getFields()[meta.fieldName]
    return isRequiredArgument(field.args.find(({ name }) => name === meta.argumentName))
  }

  if (type === 'INPUT_FIELD_DEFAULT_VALUE_CHANGED') {
    const field = schema.getType(meta.inputName).getFields()[meta.inputFieldName]
    return isRequiredInputField(field)
  }

  return false
}

function structuralChange (change, schema) {
  const { criticality, message, path } = change
  const nowRequired = isNowRequired(change, schema)
  const severity = criticality.level === CriticalityLevel.NonBreaking ? 'SAFE' : criticality.level

  return {
    severity: nowRequired ? 'BREAKING' : severity,
    path: path ?? 'schema',
    description: message,
    impact: nowRequired
      ? 'Existing operations that omit this input will fail validation.'
      : (criticality.reason ?? defaultImpact[severity])
  }
}

function sameValues (previous, current) {
  return new Set(previous).symmetricDifference(new Set(current)).size === 0
}

function sameDirective (previous, current) {
  if (!previous || !current) {
    return previous === current
  }

  return (
    sameValues(previous.consumers, current.consumers) &&
    sameValues(previous.userType, current.userType)
  )
}

function describeDirective (directive) {
  if (!directive) {
    return 'no @auth'
  }

  return `@auth(consumers: [${directive.consumers.join(', ')}], userType: [${directive.userType.join(', ')}])`
}

function fieldAccess (snapshot, schema, path) {
  const typeName = path.split('.')[0]
  const rootTypes = [schema.getQueryType(), schema.getMutationType(), schema.getSubscriptionType()]
  const isRoot = rootTypes.some((type) => type?.name === typeName)

  // DAL applies @auth to object fields, not interface fields.
  const directive = isObjectType(schema.getType(typeName)) ? snapshot.auth[path] : null

  if (!directive && isRoot) {
    return new Set()
  }

  const consumers = snapshot.consumerNames.filter(
    (name) =>
      !directive ||
      name === 'ADMIN' ||
      directive.consumers.includes('ALL_CONSUMERS') ||
      directive.consumers.includes(name)
  )
  const userTypes =
    !directive?.userType.length || directive.userType.includes('ALL')
      ? allUserTypes
      : directive.userType

  return new Set(
    consumers.flatMap((consumer) => userTypes.map((userType) => `${consumer} (${userType})`))
  )
}

function authorisationChanges (base, current, baseSchema, currentSchema) {
  return Object.keys(base.auth).flatMap((path) => {
    // Added and removed fields are already covered by the structural comparison.
    if (!Object.hasOwn(current.auth, path) || sameDirective(base.auth[path], current.auth[path])) {
      return []
    }

    const previousAccess = fieldAccess(base, baseSchema, path)
    const currentAccess = fieldAccess(current, currentSchema, path)
    const removed = [...previousAccess.difference(currentAccess)]
    const added = [...currentAccess.difference(previousAccess)]

    const impact = [
      removed.length ? `Field-level access removed: ${removed.join(', ')}.` : '',
      added.length ? `Field-level access added: ${added.join(', ')}.` : ''
    ]
      .filter(Boolean)
      .join(' ')

    return [
      {
        severity: removed.length ? 'BREAKING' : 'SAFE',
        path,
        description: `Changed from ${describeDirective(base.auth[path])} to ${describeDirective(current.auth[path])}.`,
        impact: impact || 'No change in field-level access for declared consumers.'
      }
    ]
  })
}

export async function compareSchemaSnapshots (base, current) {
  const baseSchema = buildSchema(base.schema)
  const currentSchema = buildSchema(current.schema)
  const changes = await diff(baseSchema, currentSchema)

  return [
    ...changes.map((change) => structuralChange(change, currentSchema)),
    ...authorisationChanges(base, current, baseSchema, currentSchema)
  ]
}
