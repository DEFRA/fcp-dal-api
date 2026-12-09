import { CRN_MISMATCH_MESSAGE } from '../../app/auth/defra-id.js'
import { Forbidden } from '../../app/errors/graphql.js'

// A stand-in for the context built by defraIdContext (app/auth/defra-id.js) for a token whose
// contactId is ownCrn, without needing a signed token
export const fakeDefraIdContext = (ownCrn) => ({
  crn: () => ownCrn,
  assertCrnMatchesToken: (crn) => {
    if (`${crn}` !== ownCrn) {
      throw new Forbidden(CRN_MISMATCH_MESSAGE)
    }
  }
})
