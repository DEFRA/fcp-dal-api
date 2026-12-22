import { getIntrospectionQuery, graphql, isObjectType } from 'graphql'
import { beforeEach, describe, expect, vi, test } from 'vitest'
import { cdpEnvironments, config } from '../../app/config.js'
import { wipEnabledEnvironments } from '../../app/graphql/directives/wipDirectiveTransformer.js'
import { createSchema } from '../../app/graphql/schema.js'

function isFieldProtected (field) {
  const astNode = field.astNode
  if (!astNode?.directives) return false

  return astNode.directives.some((d) => d.name.value === 'auth')
}

// Traverse top-level types
function getUnprotectedFields (schema) {
  const unprotected = []
  //  These are all the possible entrypoints for ApolloGQL
  const rootTypes = ['Query', 'Mutation', 'Subscription']

  for (const typeName of rootTypes) {
    const type = schema.getType(typeName)
    if (!type || !isObjectType(type)) continue

    const fields = type.getFields()

    for (const [fieldName, field] of Object.entries(fields)) {
      if (!isFieldProtected(field)) {
        unprotected.push(`${typeName}.${fieldName}`)
      }
    }
  }

  return unprotected
}

const mockEnv = vi.fn()

const originalConfig = { ...config }

describe('schema', () => {
  beforeEach(() => {
    mockEnv.mockReturnValue('dev')

    vi.spyOn(config, 'get').mockImplementation((path) => {
      if (path === 'cdp.env') {
        return mockEnv()
      }

      if (path === 'auth.disabled') {
        return false
      }

      return originalConfig.get(path)
    })
  })

  test.each(['dev', 'prod'])('should not include custom directives in %s', async (env) => {
    mockEnv.mockReturnValue(env)
    const schema = await createSchema()
    const result = await graphql({ schema, source: getIntrospectionQuery() })
    expect(result.data.__schema.directives).toEqual([
      expect.objectContaining({
        description:
          'Directs the executor to include this field or fragment only when the `if` argument is true.',
        name: 'include'
      }),
      expect.objectContaining({
        description:
          'Directs the executor to skip this field or fragment when the `if` argument is true.',
        name: 'skip'
      }),
      expect.objectContaining({
        description: 'Marks an element of a GraphQL schema as no longer supported.',
        name: 'deprecated'
      }),
      expect.objectContaining({
        description: 'Exposes a URL that specifies the behavior of this scalar.',
        name: 'specifiedBy'
      }),
      expect.objectContaining({
        description:
          'Indicates exactly one field must be supplied and this field must not be `null`.',
        name: 'oneOf'
      })
    ])
  })

  test('ensures all top-level fields have @auth directive', async () => {
    // a top-level field without @auth is not available to any caller, so this is a mistake
    const schema = await createSchema()
    const unprotectedFields = getUnprotectedFields(schema)
    expect(unprotectedFields).toEqual([])
  })

  test('applies @excludeFromList to list types in production', async () => {
    mockEnv.mockReturnValue('prod')

    const schema = await createSchema(`#graphql
    extend type Query {
      schemaTestItem: SchemaTestItem @auth(consumers: [ALL_CONSUMERS])
      schemaTestItems: [SchemaTestItem] @auth(consumers: [ALL_CONSUMERS])
    }

    type SchemaTestItem {
      included: String
      excluded: String @excludeFromList
    }
  `)
    const fields = schema.getQueryType().getFields()

    expect(fields.schemaTestItem.type.toString()).toBe('SchemaTestItem')
    expect(fields.schemaTestItems.type.toString()).toBe('[SchemaTestItemPartial]')
    expect(schema.getType('SchemaTestItem').getFields()).toHaveProperty('excluded')
    expect(schema.getType('SchemaTestItemPartial').getFields()).toHaveProperty('included')
    expect(schema.getType('SchemaTestItemPartial').getFields()).not.toHaveProperty('excluded')
  })

  test('prunes unused types from the production schema', async () => {
    mockEnv.mockReturnValue('prod')

    const schema = await createSchema(`#graphql
    type UnusedSchemaTestType {
      value: String
    }
  `)

    expect(schema.getType('UnusedSchemaTestType')).toBeUndefined()
  })

  describe('wip directive', () => {
    const testSchema = `#graphql
      extend type Query { wipTest: Boolean @wip, nested: Nested }
      type Nested { otherNestedField: Boolean, nestedWipTest: Boolean @wip }
    `

    test.each(
      cdpEnvironments.map((env) => [wipEnabledEnvironments.has(env) ? 'enabled' : 'disabled', env])
    )('wip fields are %s in %s', async (isWipEnabled, env) => {
      mockEnv.mockReturnValue(env)
      expect(config.get('cdp.env')).toBe(env)

      const schema = await createSchema(testSchema)
      const queryType = schema.getQueryType()
      const nestedType = schema.getType('Nested')

      if (isWipEnabled === 'enabled') {
        expect(queryType.getFields().wipTest).toBeDefined()
        expect(nestedType.getFields().nestedWipTest).toBeDefined()
      } else {
        expect(queryType.getFields().wipTest).toBeUndefined()
        expect(nestedType.getFields().nestedWipTest).toBeUndefined()
      }
    })

    test.each([...wipEnabledEnvironments])(
      'wip fields have a deprecation reason in %s',
      async (env) => {
        mockEnv.mockReturnValue(env)

        const schema = await createSchema(testSchema)

        const queryType = schema.getQueryType()
        const nestedType = schema.getType('Nested')

        expect(queryType.getFields().wipTest.deprecationReason).toBe(
          'Work in progress — may change or be removed'
        )
        expect(nestedType.getFields().nestedWipTest.deprecationReason).toBe(
          'Work in progress — may change or be removed'
        )
      }
    )
  })
})
