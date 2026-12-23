import { parse } from 'graphql'
import { describe, expect, test } from 'vitest'
import { fragmentsByName, rootFieldNodes } from '../../../app/graphql/operation-fields.js'

const rootFieldNames = (source) => {
  const document = parse(source)
  const [operation] = document.definitions.filter((d) => d.kind === 'OperationDefinition')
  return rootFieldNodes(operation.selectionSet, fragmentsByName(document)).map(
    (field) => field.name.value
  )
}

describe('operation-fields', () => {
  describe('fragmentsByName', () => {
    test('indexes the named fragments in the document', () => {
      const document = parse(`
        query { ...A }
        fragment A on Query { business(sbi: "823456789") { sbi } }
        fragment B on Query { __typename }
      `)

      const fragments = fragmentsByName(document)

      expect(Object.keys(fragments)).toEqual(['A', 'B'])
      expect(fragments.A.kind).toBe('FragmentDefinition')
    })

    test('returns an empty object when there are no fragments', () => {
      expect(fragmentsByName(parse('{ __typename }'))).toEqual({})
    })
  })

  describe('rootFieldNodes', () => {
    test('returns the root fields, but not the fields nested within them', () => {
      expect(
        rootFieldNames('{ business(sbi: "823456789") { sbi info { name } } __typename }')
      ).toEqual(['business', '__typename'])
    })

    test('returns the field name rather than the alias', () => {
      expect(
        rootFieldNames('{ a: business(sbi: "823456789") { sbi } b: __schema { types { name } } }')
      ).toEqual(['business', '__schema'])
    })

    test('follows inline fragments', () => {
      expect(
        rootFieldNames('{ ... { business(sbi: "823456789") { sbi } } __type(name: "X") { name } }')
      ).toEqual(['business', '__type'])
    })

    test('follows fragment spreads, including nested ones', () => {
      expect(
        rootFieldNames(`
          query { ...A }
          fragment A on Query { __schema { queryType { name } } ...B }
          fragment B on Query { ... { customer(crn: "9234567890") { crn } } }
        `)
      ).toEqual(['__schema', 'customer'])
    })

    test('follows a fragment once, however often it is spread', () => {
      expect(
        rootFieldNames(`
          query { ...A ... { ...A } ...B }
          fragment A on Query { __typename }
          fragment B on Query { ...A business(sbi: "823456789") { sbi } }
        `)
      ).toEqual(['__typename', 'business'])
    })

    test('does not repeat work when nested fragments each spread the next one twice', () => {
      // Without visiting each fragment once, this would take 2^levels steps and never finish
      const levels = 100
      const fragments = Array.from(
        { length: levels },
        (_, i) => `fragment F${i} on Query { ...F${i + 1} ...F${i + 1} }`
      )

      expect(
        rootFieldNames(`
          query { ...F0 }
          ${fragments.join('\n')}
          fragment F${levels} on Query { __typename }
        `)
      ).toEqual(['__typename'])
    })

    test('copes with fragments that form a cycle', () => {
      expect(
        rootFieldNames(`
          query { ...A }
          fragment A on Query { __typename ...B }
          fragment B on Query { __schema { queryType { name } } ...A }
        `)
      ).toEqual(['__typename', '__schema'])
    })

    test('includes fields with @skip or @include, as they could run', () => {
      expect(
        rootFieldNames('{ __typename business(sbi: "823456789") @skip(if: true) { sbi } }')
      ).toEqual(['__typename', 'business'])
    })
  })
})
