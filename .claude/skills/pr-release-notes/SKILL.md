---
name: pr-release-notes
description: Write the description / release notes for a pull request from the current branch's changes. Use when the user asks for PR notes, release notes, a PR description, or invokes /pr-release-notes.
---

# PR release notes

Write the PR description for the current branch, in the voice of the developer who did the
work, for the reviewers and the teams who consume the service.

## Principles

These override everything below when they conflict.

- **Respect your readers.** They are busy. Every line should be clear, accurate and worth their
  time. If a sentence doesn't help them review or release the change, cut it.
- **Know your audience.** The readers are other developers: they know the codebase and GraphQL,
  so don't explain what a directive or a resolver is. They want to know what changed, why, and
  what to look at when reviewing.
- **Keep it short.** A reader should understand what the PR solves or fixes from the first line
  or two. Open with the problem and the fix in one or two sentences; the detail comes after, and
  only as much as a reviewer needs. Most PRs need a few lines, not sections.

## 1. Gather the changes

- Find the base branch (usually `main`) and run `git log <base>..HEAD` and `git diff <base>...HEAD`.
  Include staged/unstaged changes too, and say so if the notes cover uncommitted work.
- Read the diff itself, not just the commit messages - commit messages are often stale or vague.
- Look for the repo's PR template (`.github/pull_request_template.md` or similar) and follow it.
- Find the ticket reference (e.g. `FCPDAL-123`) in the branch name or commits. If there isn't
  one, leave the template's placeholder and tell the user it needs filling in - never invent one.

## 1b. Check for breaking API changes

This covers the API contract only: schema shape, `@auth` access and `@validateVariable`
validation. It does not cover resolver behaviour (different data returned, different upstream
calls), error codes or messages, transformer mapping, config/env vars or performance.

Only when the diff touches the API: schema files (`*.gql`, `*.graphql`), directives, resolvers or
input validation. Otherwise skip this and write
"Breaking API changes (schema, access, validation): none (no schema changes)".

- If the repo has a schema diff script (`npm run schema:diff`, i.e. `scripts/schema-diff.js`), run
  `npm run schema:diff -- <base>` (e.g. `main`). It compares the prod schema of the base with the
  working tree, including uncommitted changes, and reports breaking and dangerous schema changes
  plus `@auth` access and `@validateVariable` changes. Treat its output as the source of truth
  for what changed; your job is to explain it.
- Without the script, read the schema diff yourself and look for the cases below.
- Breaking for callers: fields, types, arguments or enum values removed or renamed; an input made
  required; an output made non-null; a type changed; `@auth` consumers or user types removed;
  validation added or made stricter. Removed validation or wider access isn't breaking but is
  worth a line.
- For a validation change, compare the regexes and say concretely what is now rejected (e.g.
  "SBIs with 10 digits are now rejected"). If you can't tell whether it is stricter, say so.
- Check the PR title's version tag fits: a breaking change under `#patch` is worth flagging to the
  user.

## 2. Work out what matters to a reader

Lead with what changed for the people using the service, then the detail. Look out for:

- **API/schema changes**: new or removed fields, mutations, queries and input types. Flag anything
  breaking - a field made required, removed or renamed, a type changed, a validation tightened.
- **Access/auth changes**: new or changed auth rules, e.g. which groups or user types can call a
  field.
- **Behaviour changes**: validation added or removed, different errors, different upstream calls,
  audit changes. A check that was removed deserves a sentence on why.
- **Breaking API changes**: always include a line for this, even when there are none, from step
  1b: `**Breaking API changes (schema, access, validation):** none`, or a bullet per change with
  the field, what changed and what callers need to do. Put it after the description, before
  tests. When none, say briefly how you know (e.g. "schema diff against `main` found no changes").
  Keep the label as it is: it names what was checked, so "none" doesn't read as a promise that
  nothing else changed.
- **Behaviour changes callers may notice**: if reading the diff shows a resolver, transformer or
  error path behaving differently (e.g. returning `null` where it used to throw, a different
  upstream value mapped to a field), add it as its own line under the breaking API changes line.
  Say it came from reading the code, not from the check.
- **Dependencies on other work**: a mock, upstream API, config or env var that must be in place
  before this can be released.
- **Tests**: what is covered (unit / integration / acceptance) in a line or two.
- **Known gaps or follow-ups**: anything deliberately left out, or failures unrelated to this
  change.

Skip what nobody needs: formatting-only edits, lockfile churn, a list of every file touched.

## 3. Write it like a person

Match how the team already writes. If the repo has merged PRs or squash-merge commit bodies
(`git log <base> -20 --format='%s%n%b'`), skim a few and copy their tone and shape.

- Plain, direct sentences. Say what was wrong or missing, then what this PR does about it.
- Explain _why_ where it isn't obvious - the error that was happening, the reason a check moved.
- Use specifics: real field names, error messages, limits, group names. Put code identifiers in
  backticks.
- Short bullet lists for groups of specifics; prose for the story. Headings only if the PR is
  big enough to need them.
- First person plural or plain statements ("Adds...", "The resolver now..."), not "This PR
  leverages...".
- British English spelling (behaviour, authorise, organisation).
- Mention a deliberate decision or open question honestly, in a sentence, like you would to a
  colleague.

Avoid anything that reads machine-written:

- No hype or filler: "seamless", "robust", "comprehensive", "enhance", "leverage", "streamline",
  "ensure", "this PR introduces", "in order to".
- No emojis, no bold-everything, no "Summary / Overview / Conclusion" scaffolding on a small PR.
- No restating the title in the first line, no closing summary of what you just said.
- Don't pad a small change. A two-line fix gets two lines.

## 4. Hand it over

- Show the notes in a fenced markdown block, ready to paste, followed by a suggested PR title in
  the repo's commit style (e.g. `feat: create new customer`).
- Below it, list briefly anything you couldn't confirm (missing ticket, unclear intent of a
  change) so the user can fix it before posting.
- Don't create or edit the PR unless the user asks. If they do and `gh` is available, use
  `gh pr create --body-file` / `gh pr edit`; otherwise tell them to paste it in.
