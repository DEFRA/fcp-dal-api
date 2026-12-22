import { describe, expect, test } from 'vitest'
import { compareSchemaSnapshots } from '../../../scripts/schema-changes.js'

const consumerNames = ['ADMIN', 'CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR']
const schema = 'type Query { item: Item } type Item { name: String }'
const unrestricted = { consumers: ['ALL_CONSUMERS'], userType: [] }
const singleFrontDoor = { consumers: ['SINGLE_FRONT_DOOR'], userType: [] }

const snapshot = (schema, auth = {}) => ({ schema, consumerNames, auth })

describe('compareSchemaSnapshots', () => {
  test('reports no changes for identical snapshots', async () => {
    const base = snapshot(schema, { 'Query.item': unrestricted, 'Item.name': null })

    expect(await compareSchemaSnapshots(base, base)).toEqual([])
  })

  describe('structural changes', () => {
    test.each([
      [
        'field removal',
        'type Query { x: String y: String }',
        'type Query { y: String }',
        'BREAKING',
        'Query.x'
      ],
      [
        'field addition',
        'type Query { x: String }',
        'type Query { x: String y: String }',
        'SAFE',
        'Query.y'
      ],
      [
        'field type change',
        'type Query { x: String }',
        'type Query { x: Int }',
        'BREAKING',
        'Query.x'
      ],
      [
        'nullable return type',
        'type Query { x: String! }',
        'type Query { x: String }',
        'BREAKING',
        'Query.x'
      ],
      [
        'required argument addition',
        'type Query { x: String }',
        'type Query { x(a: Int!): String }',
        'BREAKING',
        'Query.x.a'
      ],
      [
        'required input field addition',
        'input I { x: String } type Query { x(i: I): String }',
        'input I { x: String y: Int! } type Query { x(i: I): String }',
        'BREAKING',
        'I.y'
      ],
      [
        'enum value addition',
        'enum E { A } type Query { x: E }',
        'enum E { A B } type Query { x: E }',
        'DANGEROUS',
        'E.B'
      ],
      [
        'enum value removal',
        'enum E { A B } type Query { x: E }',
        'enum E { A } type Query { x: E }',
        'BREAKING',
        'E.B'
      ],
      [
        'union member addition',
        'type A { x: String } type B { x: String } union U = A type Query { x: U }',
        'type A { x: String } type B { x: String } union U = A | B type Query { x: U }',
        'DANGEROUS',
        'U'
      ],
      [
        'union member removal',
        'type A { x: String } type B { x: String } union U = A | B type Query { x: U }',
        'type A { x: String } type B { x: String } union U = A type Query { x: U }',
        'BREAKING',
        'U'
      ],
      [
        'interface implementation removal',
        'interface I { id: ID } type A implements I { id: ID } type Query { x: A i: I }',
        'interface I { id: ID } type A { id: ID } type Query { x: A i: I }',
        'BREAKING',
        'A'
      ],
      [
        'default value change',
        'type Query { x(a: Int = 1): String }',
        'type Query { x(a: Int = 2): String }',
        'DANGEROUS',
        'Query.x.a'
      ],
      [
        'non-null argument default removal',
        'type Query { x(a: Int! = 1): String }',
        'type Query { x(a: Int!): String }',
        'BREAKING',
        'Query.x.a'
      ],
      [
        'non-null input field default removal',
        'input I { x: Int! = 1 } type Query { x(i: I): String }',
        'input I { x: Int! } type Query { x(i: I): String }',
        'BREAKING',
        'I.x'
      ],
      [
        'nullable argument default removal',
        'type Query { x(a: Int = 1): String }',
        'type Query { x(a: Int): String }',
        'DANGEROUS',
        'Query.x.a'
      ]
    ])('classifies %s', async (_name, previous, current, severity, path) => {
      const changes = await compareSchemaSnapshots(snapshot(previous), snapshot(current))

      expect(changes).toEqual([
        expect.objectContaining({
          severity,
          path,
          description: expect.any(String),
          impact: expect.any(String)
        })
      ])
    })

    test('does not duplicate structural removal as an authorisation change', async () => {
      const base = snapshot('type Query { x: String y: String }', {
        'Query.x': unrestricted,
        'Query.y': unrestricted
      })
      const current = snapshot('type Query { y: String }', { 'Query.y': unrestricted })

      expect(await compareSchemaSnapshots(base, current)).toEqual([
        expect.objectContaining({ severity: 'BREAKING', path: 'Query.x' })
      ])
    })
  })

  describe('authorisation changes', () => {
    test.each([
      [
        'consumer restriction',
        'Query.item',
        unrestricted,
        singleFrontDoor,
        'BREAKING',
        'Field-level access removed: CONSOLIDATED_VIEW'
      ],
      [
        'consumer expansion',
        'Query.item',
        singleFrontDoor,
        unrestricted,
        'SAFE',
        'Field-level access added: CONSOLIDATED_VIEW'
      ],
      [
        'root directive removal',
        'Query.item',
        unrestricted,
        null,
        'BREAKING',
        'Field-level access removed: ADMIN'
      ],
      [
        'root directive addition',
        'Query.item',
        null,
        singleFrontDoor,
        'SAFE',
        'Field-level access added: ADMIN'
      ],
      [
        'nested directive removal',
        'Item.name',
        singleFrontDoor,
        null,
        'SAFE',
        'Field-level access added: CONSOLIDATED_VIEW'
      ],
      [
        'nested directive addition',
        'Item.name',
        null,
        singleFrontDoor,
        'BREAKING',
        'Field-level access removed: CONSOLIDATED_VIEW'
      ],
      [
        'user type restriction',
        'Query.item',
        unrestricted,
        { consumers: ['ALL_CONSUMERS'], userType: ['INTERNAL'] },
        'BREAKING',
        'ADMIN (EXTERNAL)'
      ],
      [
        'user type expansion',
        'Query.item',
        { consumers: ['ALL_CONSUMERS'], userType: ['INTERNAL'] },
        unrestricted,
        'SAFE',
        'ADMIN (NO_END_USER)'
      ],
      [
        'equivalent wildcard consumers',
        'Query.item',
        { consumers: ['CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR'], userType: [] },
        unrestricted,
        'SAFE',
        'No change in field-level access'
      ],
      [
        'equivalent unrestricted user types',
        'Query.item',
        { consumers: ['ALL_CONSUMERS'], userType: ['ALL'] },
        unrestricted,
        'SAFE',
        'No change in field-level access'
      ]
    ])('classifies %s', async (_name, path, previous, current, severity, impact) => {
      const changes = await compareSchemaSnapshots(
        snapshot(schema, { [path]: previous }),
        snapshot(schema, { [path]: current })
      )

      expect(changes).toEqual([
        expect.objectContaining({
          severity,
          path,
          description: expect.stringContaining('@auth'),
          impact: expect.stringContaining(impact)
        })
      ])
    })

    test('does not report loss of access for ADMIN when consumers are restricted', async () => {
      const [change] = await compareSchemaSnapshots(
        snapshot(schema, { 'Query.item': unrestricted }),
        snapshot(schema, { 'Query.item': singleFrontDoor })
      )

      expect(change.impact).not.toContain('ADMIN')
      expect(change.impact).not.toContain('SINGLE_FRONT_DOOR')
      expect(change.impact).toContain('CONSOLIDATED_VIEW')
    })

    test('distinguishes explicit user types from unrestricted access', async () => {
      const [change] = await compareSchemaSnapshots(
        snapshot(schema, { 'Query.item': unrestricted }),
        snapshot(schema, {
          'Query.item': { consumers: ['ALL_CONSUMERS'], userType: ['INTERNAL', 'EXTERNAL'] }
        })
      )

      expect(change.severity).toBe('BREAKING')
      expect(change.impact).toContain('ADMIN (NO_END_USER)')
      expect(change.impact).not.toContain('ADMIN (INTERNAL)')
      expect(change.impact).not.toContain('ADMIN (EXTERNAL)')
    })

    test('ignores allow-list ordering', async () => {
      const base = snapshot(schema, {
        'Query.item': {
          consumers: ['CONSOLIDATED_VIEW', 'SINGLE_FRONT_DOOR'],
          userType: ['INTERNAL', 'EXTERNAL']
        }
      })
      const current = snapshot(schema, {
        'Query.item': {
          consumers: ['SINGLE_FRONT_DOOR', 'CONSOLIDATED_VIEW'],
          userType: ['EXTERNAL', 'INTERNAL']
        }
      })

      expect(await compareSchemaSnapshots(base, current)).toEqual([])
    })
  })
})
