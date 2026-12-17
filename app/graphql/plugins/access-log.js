// The access log (app/server.js) is written after the response has gone, when the graphql request
// context is no longer to hand, so what it needs is left on the hapi request for it to pick up:
//  - graphqlOperation: the operation's type (query, mutation or subscription) and the operation
//    names of the root fields it calls (e.g. `'business', 'customer'` or `'updateBusinessName'`).
//    These are the schema's names, not the name the consumer gave their operation nor their
//    aliases. The operations are left out when it calls none, e.g. `{ __typename }`.
//    Not set when there is no operation, e.g. the query failed to parse or validate
//  - graphqlErrorCodes: the distinct error codes, when the response has errors.
//    Only the codes are kept, never the messages: a message can repeat a value the caller sent
//    (e.g. `Variable "$sbi" got invalid value "..."`), and sbi and crn must stay out of the logs.

import { Kind } from 'graphql'

export function accessLogPlugin () {
  return {
    async requestDidStart () {
      return {
        async willSendResponse ({ contextValue, response, operation, document }) {
          const request = contextValue?.request
          if (!request) {
            return
          }

          if (operation) {
            const operationNames = schemaOperationNames(operation, document)
            request.graphqlOperation = {
              type: operation.operation,
              ...(operationNames.length && { operations: operationNames.join(', ') })
            }
          }

          const errors = response?.body?.singleResult?.errors
          if (errors?.length) {
            request.graphqlErrorCodes = [
              ...new Set(errors.map((error) => error.extensions?.code ?? 'UNKNOWN'))
            ]
          }
        }
      }
    }
  }
}

/**
 * The operations of this API that a GraphQL request calls: the root fields of the schema it
 * selects, e.g. `['business', 'customer']` or `['updateBusinessName']`.
 *
 * - Uses each field's schema name, not the alias the consumer gave it (`farm: business` gives
 *   `business`).
 * - Follows inline fragments and fragment spreads at the root.
 * - Lists each operation once, in the order first written, and leaves out `__typename`.
 * - Never reads arguments, so no input value (e.g. sbi or crn) can reach the logs.
 *
 * Validation already rules out unknown fragments and fragment cycles, but this does not rely on
 * it: a missing or already visited fragment is skipped, so an unvalidated document can neither
 * throw nor recurse forever.
 *
 * @param {import('graphql').OperationDefinitionNode} operation - The operation being run.
 * @param {import('graphql').DocumentNode} [document] - The parsed request, used to look up
 *   fragment spreads. Without it, fields inside fragment spreads are not listed.
 * @returns {string[]} The schema operation names called by the request.
 */
function schemaOperationNames (operation, document) {
  const names = new Set()
  const visitedFragments = new Set()

  const collect = ({ selections }) => {
    for (const selection of selections) {
      if (selection.kind === Kind.FIELD) {
        names.add(selection.name.value)
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        collect(selection.selectionSet)
      } else {
        const name = selection.name.value
        if (visitedFragments.has(name)) {
          continue
        }
        visitedFragments.add(name)

        const fragment = document?.definitions.find(
          (definition) =>
            definition.kind === Kind.FRAGMENT_DEFINITION && definition.name.value === name
        )
        if (fragment) {
          collect(fragment.selectionSet)
        }
      }
    }
  }

  collect(operation.selectionSet)
  names.delete('__typename')
  return [...names]
}
