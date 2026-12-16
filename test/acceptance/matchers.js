import { expect } from 'vitest'

// Shape matchers for acceptance tests. Use these for values that come from the upstream mock's
// faker-generated fixtures, so a mock release that regenerates them doesn't break the tests.
// Keep exact values for test identities (SBI, CRN, organisationId, personId), mutation inputs
// echoed back, and anything the DAL itself produces.

export const stringMatcher = expect.any(String)
export const numberMatcher = expect.any(Number)
export const booleanMatcher = expect.any(Boolean)

// the value, or null: e.g. nullOrMatcher(String), nullOrMatcher(isoDateMatcher)
export const nullOrMatcher = (matcher) =>
  expect.toBeOneOf([null, typeof matcher === 'function' ? expect.any(matcher) : matcher])

const itemMatches = (item, matcher) => {
  try {
    expect(item).toEqual(matcher)
    return true
  } catch {
    return false
  }
}

// an array, possibly EMPTY, whose every item matches: e.g. arrayOfMatcher(numericStringMatcher),
// arrayOfMatcher({ id: stringMatcher }). Many of the mock's faker-generated lists can be empty,
// which this allows; arrayContaining would fail on them. Use nonEmptyArrayOfMatcher only where
// the mock guarantees at least one item.
export const arrayOfMatcher = (matcher) =>
  expect.toSatisfy(
    (value) => Array.isArray(value) && value.every((item) => itemMatches(item, matcher)),
    'an array (possibly empty) whose every item matches'
  )

// an array with at least one item, every item matching. Only use it where the mock guarantees
// items (a generator minimum of 1 or a static override), not where a faker seed happens to
// produce some today: a mock release that regenerates them would break the test.
export const nonEmptyArrayOfMatcher = (matcher) =>
  expect.toSatisfy(
    (value) =>
      Array.isArray(value) && value.length > 0 && value.every((item) => itemMatches(item, matcher)),
    'a non-empty array whose every item matches'
  )

// faker picks one of these for each person-business link
// (mock: src/factories/person/person.factory.js)
export const customerRoleMatcher = expect.toBeOneOf([
  'Owner or Sole Trader',
  'Key Contact',
  'Agent',
  'Director',
  'Trustee'
])

export const numericStringMatcher = expect.stringMatching(/^\d+$/)
// YYYY-MM-DD
export const isoDateMatcher = expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
// YYYY-MM-DDTHH:mm:ss.sssZ
export const isoDateTimeMatcher = expect.stringMatching(
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/
)

export const statusMatcher = {
  locked: booleanMatcher,
  confirmed: booleanMatcher,
  deactivated: booleanMatcher
}

export const addressMatcher = {
  pafOrganisationName: nullOrMatcher(String),
  line1: nullOrMatcher(String),
  line2: nullOrMatcher(String),
  line3: nullOrMatcher(String),
  line4: nullOrMatcher(String),
  line5: nullOrMatcher(String),
  buildingNumberRange: nullOrMatcher(String),
  buildingName: nullOrMatcher(String),
  flatName: nullOrMatcher(String),
  street: nullOrMatcher(String),
  city: nullOrMatcher(String),
  county: nullOrMatcher(String),
  postalCode: nullOrMatcher(String),
  country: nullOrMatcher(String),
  uprn: nullOrMatcher(numericStringMatcher),
  dependentLocality: nullOrMatcher(String),
  doubleDependentLocality: nullOrMatcher(String),
  typeId: nullOrMatcher(String)
}
