import { Kind } from 'graphql'

// Helpers for inspecting a parsed GraphQL operation, e.g. from an Apollo plugin's
// `didResolveOperation` hook, or before validation.
//
// A parsed query is a tree (AST) of nodes. The curly-brace block under an operation is its
// "selection set", and each entry in it is a "selection" of one of three kinds:
// - FIELD, e.g. `business(sbi: "810000000") { ... }`
// - INLINE_FRAGMENT, e.g. `... { business(...) { ... } }`, a block of fields nested inline
// - FRAGMENT_SPREAD, e.g. `...MyFragment`, a reference to fields defined elsewhere in the document

/**
 * Indexes the document's named fragments (`fragment MyFragment on Query { ... }`) by name, so
 * `...MyFragment` spreads can be followed.
 */
export function fragmentsByName (document) {
  return Object.fromEntries(
    document.definitions
      .filter((definition) => definition.kind === Kind.FRAGMENT_DEFINITION)
      .map((definition) => [definition.name.value, definition])
  )
}

/**
 * The operation's root field nodes, following inline fragments and fragment spreads. Directives
 * such as @skip are ignored, so every field that could run is returned. Only the root level is
 * walked, not the fields' own selection sets.
 *
 * Each named fragment is followed once, however often it is spread. Otherwise, a small query whose
 * fragments each spread the next one twice would double the work at every level and block the event
 * loop. It also means that fragments forming a cycle, in a document not yet validated, are safe.
 *
 * Every spread fragment must exist in `fragments`; an unknown one throws.
 */
export function rootFieldNodes (selectionSet, fragments, visited = new Set()) {
  return selectionSet.selections.flatMap((selection) => {
    if (selection.kind === Kind.FIELD) {
      return [selection]
    }
    if (selection.kind === Kind.INLINE_FRAGMENT) {
      // The inline fragment's fields sit at the same (root) level, so collect them too
      return rootFieldNodes(selection.selectionSet, fragments, visited)
    }
    // FRAGMENT_SPREAD: look the named fragment up and collect its fields, unless already collected
    const name = selection.name.value
    if (visited.has(name)) {
      return []
    }
    visited.add(name)
    return rootFieldNodes(fragments[name].selectionSet, fragments, visited)
  })
}
