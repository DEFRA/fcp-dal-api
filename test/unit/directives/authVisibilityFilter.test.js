import { buildSchema, isObjectType, isUnionType } from 'graphql'
import { describe, expect, test } from 'vitest'
import { restrictSchemaVisibility } from '../../../app/graphql/directives/authVisibilityFilter.js'

const directives = `#graphql
  directive @auth(consumers: [String!]!, userType: [String!]) on FIELD_DEFINITION
`

const fieldNames = (schema, typeName) => {
  const type = schema.getType(typeName)
  return type ? Object.keys(type.getFields()) : undefined
}

describe('restrictSchemaVisibility', () => {
  const schema = buildSchema(`${directives}
    type Query {
      business: Business @auth(consumers: ["SFD", "CV"])
      search: String @auth(consumers: ["SFD"], userType: ["INTERNAL"])
      everyone: String @auth(consumers: ["ALL_CONSUMERS"])
      unguarded: String
    }

    type Mutation {
      update: String @auth(consumers: ["SFD"], userType: ["INTERNAL"])
    }

    type Business {
      sbi: ID
      payments: Payments @auth(consumers: ["CV"])
    }

    type Payments {
      total: Int @auth(consumers: ["CV"])
      breakdown: Breakdown
    }

    type Breakdown {
      secret: String @auth(consumers: ["CV"])
    }
  `)

  test('hides fields the consumer is not allowed and unguarded root fields', () => {
    const filtered = restrictSchemaVisibility(schema, 'SFD')

    expect(fieldNames(filtered, 'Query')).toEqual(['business', 'search', 'everyone'])
    expect(fieldNames(filtered, 'Business')).toEqual(['sbi'])
  })

  test('shows every guarded field to ADMIN', () => {
    const filtered = restrictSchemaVisibility(schema, 'ADMIN')

    expect(fieldNames(filtered, 'Query')).toEqual(['business', 'search', 'everyone'])
    expect(fieldNames(filtered, 'Payments')).toEqual(['total', 'breakdown'])
  })

  test('hides fields the user type is not allowed, for ADMIN too', () => {
    for (const authName of ['SFD', 'ADMIN']) {
      const filtered = restrictSchemaVisibility(schema, authName, 'EXTERNAL')

      expect(fieldNames(filtered, 'Query')).not.toContain('search')
    }
  })

  test('ignores userType restrictions when no user type is given', () => {
    const filtered = restrictSchemaVisibility(schema, 'SFD')

    expect(fieldNames(filtered, 'Query')).toContain('search')
    expect(fieldNames(filtered, 'Mutation')).toEqual(['update'])
  })

  describe('for a service account', () => {
    const withOpenMutation = buildSchema(`${directives}
      type Query {
        business: String @auth(consumers: ["SFD"])
        search: String @auth(consumers: ["SFD"], userType: ["INTERNAL"])
        anyUser: String @auth(consumers: ["SFD"], userType: ["ALL"])
      }

      type Mutation {
        update: String @auth(consumers: ["SFD"])
        updateInternal: String @auth(consumers: ["SFD"], userType: ["INTERNAL"])
      }
    `)

    test('hides mutations and fields restricted to a user type', () => {
      const filtered = restrictSchemaVisibility(withOpenMutation, 'SFD', 'SERVICE_ACCOUNT')

      expect(fieldNames(filtered, 'Query')).toEqual(['business', 'anyUser'])
      expect(filtered.getMutationType()).toBeUndefined()
    })

    test('shows ADMIN mutations, but not those restricted to a user type', () => {
      const filtered = restrictSchemaVisibility(withOpenMutation, 'ADMIN', 'SERVICE_ACCOUNT')

      expect(fieldNames(filtered, 'Query')).toEqual(['business', 'anyUser'])
      expect(fieldNames(filtered, 'Mutation')).toEqual(['update'])
    })
  })

  test('removes a Mutation type with no visible fields', () => {
    const filtered = restrictSchemaVisibility(schema, 'SFD', 'EXTERNAL')

    expect(filtered.getMutationType()).toBeUndefined()
  })

  test('removes a type left with no visible fields, and the fields returning it', () => {
    const cascading = buildSchema(`${directives}
      type Query {
        business: Business @auth(consumers: ["SFD", "CV"])
      }

      type Business {
        sbi: ID
        payments: Payments
      }

      type Payments {
        total: Int @auth(consumers: ["CV"])
        breakdown: Breakdown
      }

      type Breakdown {
        secret: String @auth(consumers: ["CV"])
      }
    `)

    const filtered = restrictSchemaVisibility(cascading, 'SFD')

    // Breakdown empties, so Payments.breakdown goes, so Payments empties, so Business.payments goes
    expect(filtered.getType('Breakdown')).toBeUndefined()
    expect(filtered.getType('Payments')).toBeUndefined()
    expect(fieldNames(filtered, 'Business')).toEqual(['sbi'])

    expect(fieldNames(restrictSchemaVisibility(cascading, 'CV'), 'Payments')).toEqual([
      'total',
      'breakdown'
    ])
  })

  test('cascades up to the root, removing a root field whose type empties', () => {
    const cascading = buildSchema(`${directives}
      type Query {
        business: Business @auth(consumers: ["SFD", "CV"])
        everyone: String @auth(consumers: ["ALL_CONSUMERS"])
      }

      type Business {
        payments: Payments
      }

      type Payments {
        total: Int @auth(consumers: ["CV"])
      }
    `)

    const filtered = restrictSchemaVisibility(cascading, 'SFD')

    expect(fieldNames(filtered, 'Query')).toEqual(['everyone'])
    expect(filtered.getType('Business')).toBeUndefined()
  })

  test('removes emptied union members, and a union with no members left', () => {
    const unions = buildSchema(`${directives}
      type Query {
        partly: Partly @auth(consumers: ["SFD"])
        wholly: Wholly @auth(consumers: ["SFD"])
        everyone: String @auth(consumers: ["ALL_CONSUMERS"])
      }

      union Partly = Open | Closed
      union Wholly = Closed

      type Open {
        id: ID
      }

      type Closed {
        id: ID @auth(consumers: ["CV"])
      }
    `)

    const filtered = restrictSchemaVisibility(unions, 'SFD')

    const partly = filtered.getType('Partly')
    expect(isUnionType(partly)).toBe(true)
    expect(partly.getTypes().map(({ name }) => name)).toEqual(['Open'])
    expect(filtered.getType('Closed')).toBeUndefined()
    expect(filtered.getType('Wholly')).toBeUndefined()
    expect(fieldNames(filtered, 'Query')).toEqual(['partly', 'everyone'])
  })

  test('throws if no Query fields are visible', () => {
    const noneVisible = buildSchema(`${directives}
      type Query {
        business: String @auth(consumers: ["CV"])
      }
    `)

    expect(() => restrictSchemaVisibility(noneVisible, 'SFD', 'INTERNAL')).toThrow(
      'No Query fields are visible to consumer SFD with caller type INTERNAL'
    )
  })

  test('never leaves an object type with no fields', () => {
    const filtered = restrictSchemaVisibility(schema, 'SFD', 'EXTERNAL')

    for (const type of Object.values(filtered.getTypeMap())) {
      if (isObjectType(type) && !type.name.startsWith('__')) {
        expect(Object.keys(type.getFields()).length, type.name).toBeGreaterThan(0)
      }
    }
  })
})
