import { filterSchema } from '@graphql-tools/utils'
import { buildSchema, printSchema } from 'graphql'
import { describe, expect, it } from 'vitest'
import { collectDirectives, MARKER, report } from '../../../scripts/schema-diff.js'

const directives = `#graphql
  directive @auth(consumers: [String!]!, userType: [String!]) on FIELD_DEFINITION
  directive @wip on FIELD_DEFINITION
  directive @pattern(regex: String!) on ENUM_VALUE
`

// What the script reads from a tree: the published schema (custom directives stripped, as
// createSchema does), and the directives from the raw one
const tree = (sdl) => {
  const schema = buildSchema(directives + sdl)
  const published = filterSchema({ schema, directiveFilter: () => false })
  return { published: printSchema(published), directives: collectDirectives(schema) }
}

const inlinePattern = `#graphql
  directive @validateVariable(pattern: String!) on ARGUMENT_DEFINITION | INPUT_FIELD_DEFINITION
`

const namedRules = `#graphql
  directive @validateVariable(rule: ValidationRule!) on ARGUMENT_DEFINITION | INPUT_FIELD_DEFINITION
  enum ValidationRule {
    SBI @pattern(regex: "^[1-9][0-9]{8}$")
    SBI_OR_TEN @pattern(regex: "^[1-9][0-9]{8,9}$")
  }
`

describe('schema-diff', () => {
  const base = tree(`${inlinePattern}
    input BusinessInput { sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$"), name: String }
    type Query {
      business(sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$")): String
        @auth(consumers: ["CONSOLIDATED_VIEW", "SINGLE_FRONT_DOOR"])
      draft(id: ID): String @wip @auth(consumers: ["CONSOLIDATED_VIEW"])
    }
    type Mutation { updateBusiness(input: BusinessInput): String @auth(consumers: ["CONSOLIDATED_VIEW"]) }
  `)

  it('reports no changes when an inline pattern moves to a named rule with the same regex', () => {
    const head = tree(`${namedRules}
      input BusinessInput { sbi: ID! @validateVariable(rule: SBI), name: String }
      type Query {
        business(sbi: ID! @validateVariable(rule: SBI)): String
          @auth(consumers: ["SINGLE_FRONT_DOOR", "CONSOLIDATED_VIEW"])
        draft(id: ID): String @wip @auth(consumers: ["CONSOLIDATED_VIEW"])
      }
      type Mutation { updateBusiness(input: BusinessInput): String @auth(consumers: ["CONSOLIDATED_VIEW"]) }
    `)

    const output = report('main', base, head)

    expect(output).toContain(MARKER)
    expect(output).toContain('### ✅ Schema changes against `main`')
    expect(output).toContain('No breaking, dangerous, access or validation changes found.')
  })

  it('reports breaking, access and validation changes', () => {
    const head = tree(`${namedRules}
      input BusinessInput { sbi: ID! @validateVariable(rule: SBI_OR_TEN), name: String! }
      type Query {
        business(sbi: ID!): String @auth(consumers: ["CONSOLIDATED_VIEW"])
        draft(id: ID): String @wip @auth(consumers: ["CONSOLIDATED_VIEW"])
      }
      type Mutation { updateBusiness(input: BusinessInput): String }
    `)

    const output = report('main', base, head)

    expect(output).toContain('### 💥 Schema changes against `main`')
    expect(output).toContain('**Breaking (1)**')
    expect(output).toContain('BusinessInput.name changed type from String to String!.')
    expect(output).toContain(
      '`Query.business`: consumers `CONSOLIDATED_VIEW, SINGLE_FRONT_DOOR` → consumers `CONSOLIDATED_VIEW`'
    )
    expect(output).toContain(
      '`Mutation.updateBusiness`: access rule removed, was consumers `CONSOLIDATED_VIEW`'
    )
    expect(output).toContain('`BusinessInput.sbi`: `^[1-9][0-9]{8}$` → `^[1-9][0-9]{8,9}$`')
    expect(output).toContain('`Query.business(sbi:)`: validation removed, was `^[1-9][0-9]{8}$`')
  })

  it('ignores changes to fields that are still behind @wip', () => {
    const head = tree(`${inlinePattern}
      input BusinessInput { sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$"), name: String }
      type Query {
        business(sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$")): String
          @auth(consumers: ["CONSOLIDATED_VIEW", "SINGLE_FRONT_DOOR"])
        draft(id: ID @validateVariable(pattern: "^[0-9]+$")): String @wip @auth(consumers: ["GRANTS_UI"])
      }
      type Mutation { updateBusiness(input: BusinessInput): String @auth(consumers: ["CONSOLIDATED_VIEW"]) }
    `)

    expect(report('main', base, head)).toContain(
      'No breaking, dangerous, access or validation changes found.'
    )
  })

  describe('new fields without acceptance tests', () => {
    const head = tree(`${inlinePattern}
      input BusinessInput { sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$"), name: String }
      type Query {
        business(sbi: ID! @validateVariable(pattern: "^[1-9][0-9]{8}$"), year: Int): String
          @auth(consumers: ["CONSOLIDATED_VIEW", "SINGLE_FRONT_DOOR"])
        draft(id: ID): String @wip @auth(consumers: ["CONSOLIDATED_VIEW"])
        customer(crn: ID): String @auth(consumers: ["CONSOLIDATED_VIEW"])
        tested: String @auth(consumers: ["CONSOLIDATED_VIEW"])
        wipNew: String @wip @auth(consumers: ["CONSOLIDATED_VIEW"])
      }
      type Mutation { updateBusiness(input: BusinessInput): String @auth(consumers: ["CONSOLIDATED_VIEW"]) }
    `)

    // The shape `graphql-inspector coverage` writes: hits per field, and per argument under it
    const coverage = {
      types: {
        Query: {
          children: {
            business: { hits: 3, children: { sbi: { hits: 3 }, year: { hits: 0 } } },
            customer: { hits: 0, children: { crn: { hits: 0 } } },
            tested: { hits: 1, children: {} },
            wipNew: { hits: 0, children: {} }
          }
        }
      }
    }

    it('lists new fields and arguments with no hits, under a ⚠️ heading', () => {
      const output = report('main', base, head, coverage)

      expect(output).toContain('### ⚠️ Schema changes against `main`')
      expect(output).toContain('**New fields without acceptance tests (2)**')
      expect(output).toContain('- `Query.customer`')
      expect(output).toContain('- `Query.business(year:)`')
    })

    it('leaves out tested fields, @wip fields, and arguments of a field already listed', () => {
      const output = report('main', base, head, coverage)

      expect(output).not.toContain('`Query.tested`')
      expect(output).not.toContain('`Query.wipNew`')
      expect(output).not.toContain('`Query.customer(crn:)`')
    })

    it('skips the check without a coverage report', () => {
      expect(report('main', base, head)).not.toContain('New fields without acceptance tests')
    })
  })
})
