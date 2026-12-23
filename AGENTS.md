This file provides guidance to AI coding agents working with code in this repository.

## Approach / Guardrails

Do not propose loosening engine/version constraints or quick-fix workarounds; prefer the correct root-cause fix and ask before applying band-aid solutions.

## Workflow / Commands

```bash
# Development
npm run dev          # Start with auto-reload (requires .env)
npm start            # Start without auto-reload

# Testing
npm test             # Run unit + graphql tests (primary CI suite, 95% coverage threshold)
npm run test:unit    # Unit tests only
npm run test:graphql # GraphQL schema + resolver integration tests
npm run test:acceptance  # Acceptance tests (requires running DAL + mock upstream)
npm run test:acceptance:docker  # Acceptance tests via docker compose (self-contained)

# Run a single test file
DOTENV_CONFIG_PATH=./.env.test npx vitest run test/unit/resolvers/customer/customer.test.js

# Linting / formatting
npm run lint         # ESLint + Prettier check
npm run lint:fix     # Auto-fix
```

## Project Conventions

This is an ESM project.
When running vitest directly (not via an npm script), set `DOTENV_CONFIG_PATH=./.env.test`.

## Testing

Always use synthetic data in tests. Prefer the Ofcom drama range for phone numbers (e.g. 07700 900123 or 0118 496 0123). Postcodes should be fictional (e.g. ZZ99 9ZZ).
SBIs should be 9 numbers starting with 8 (e.g. 800000001). CRNs should be 10 digits starting with 9 (e.g. 9000000001).
Never guess or use random values for identifiers, formats or data shapes: find the definition in the codebase first (e.g. the `@validateVariable` patterns in the `.gql` files, or `app/audit/` for audit events).
Using `sfd-id-check: allow` to allow non-synthetic numbers should always be a last-resort and permission to do this should be asked for.

### Git hooks

Husky hooks run `sfd-id-check`, which rejects 9-digit numbers outside the synthetic SBI range and 10-digit numbers outside the synthetic CRN range:

- **pre-commit** — runs Prettier on staged files (and re-stages them), then `npm run check:synthetic-ids` on the staged changes. The commit is blocked if the ID check fails.
- **pre-push** — runs `sfd-id-check` against `origin/main` and blocks the push if it fails.
- The same check runs on pull requests in CI.

Don't bypass the hooks with `--no-verify`; fix the identifiers instead.

## Dev builds after a rebase

The Publish Dev Build workflow (see the README) numbers images `<next-version>-dev-<branch-slug>.N`, counting only the dev tags reachable from the branch's HEAD (`git tag --merged HEAD`). After a branch is rebased, its earlier dev tags point at commits that are no longer on it, so the count restarts at `.0`. ECR tags for `fcp-dal-api` are immutable, so the build then fails with `The image tag '…dev-<branch-slug>.0' already exists … the tag is immutable`.

To fix it, once the rebased branch has been pushed:

1. Find the highest dev tag for the branch on the remote, not just the reachable ones: `git ls-remote --tags origin | grep dev-<branch-slug>`.
2. Push a lightweight tag with the next number onto HEAD, e.g. `git tag --no-sign 2.78.0-dev-feat-new-thing.5 HEAD && git push origin refs/tags/2.78.0-dev-feat-new-thing.5`. Existing dev tags are lightweight; `--no-sign` stops a git config that signs or annotates tags by default from making an annotated one.
3. Run the workflow once. Because the latest tag already points at HEAD, the action reuses it as the image tag instead of counting on, so it publishes exactly that version. Running it again on the same commit would reuse the tag and fail; new commits on top count on normally.

Pushing a tag and running the workflow are remote actions: ask before doing either.

## Architecture

### Request flow

A GraphQL query arrives at Hapi → Apollo Server → resolver → data source → upstream API: KITS / Rural Payments (via mTLS + Squid proxy in live environments), or Hitachi for payments. MongoDB caches CRN→personId and SBI→orgId/FRN lookups to reduce upstream calls.

### Key layers

**`app/graphql/types/`** — GraphQL SDL files (`.gql`). Every `.gql` file under this folder is read by `getFiles` in `schema.js`. Fields are included by default; fields marked `@wip` are removed unless `ENVIRONMENT` is `dev` or `perf-test` (where they are kept and marked deprecated). The `@auth` directive restricts access by consumer group (e.g. `CONSOLIDATED_VIEW`, `SINGLE_FRONT_DOOR`) and optionally by user type. Access is denied by default: a root field (on `Query`, `Mutation` or `Subscription`) without `@auth` cannot be called by anyone, so every new root field needs one. Use `@auth(consumers: [ALL_CONSUMERS])` to open a field to every authorised consumer. Nested fields are protected by the `@auth` of the root field they are reached through, plus any `@auth` of their own. Mutations cannot be called by service accounts.

**`app/graphql/resolvers/`** — Resolver modules exported as plain objects (`Customer`, `CustomerBusiness`, `Query`, etc.) and merged by `mergeResolvers` in `schema.js`. Each module is imported and listed there by hand, so a new resolver file must be added to that list. Resolver functions receive `(parent, args, { dataSources, auditTrail }, info)`; resolvers record accessed account identifiers (CRN, SBI, etc.) with `auditTrail?.recordAccount(info, name, value)`, and record an operation on a specific entity (e.g. a payment list read by SBI) with `auditTrail?.recordEntity(info, { entity, action, entityid })`. Parent objects pass context between nested resolvers (e.g. `{ personId, crn }` flows from `Query.customer` down into `Customer.*`).

**`app/data-sources/`** — REST data sources extend `BaseRESTDataSource`. The KITS ones extend it via `RuralPayments`: `RuralPaymentsCustomer` handles person/customer endpoints, `RuralPaymentsBusiness` handles organisation endpoints and `RuralPaymentsReferenceData` handles reference data. `HitachiPayments` (`hitachi/`) extends `BaseRESTDataSource` directly for payments. Each method maps to one upstream REST endpoint. `MongoCustomer` and `MongoBusiness` (`mongo/`) hold the cached ID lookups. Data sources are instantiated per-request in `app/graphql/context.js` and injected via `dataSources`.

**`app/transformers/`** — Pure functions that map upstream REST response shapes to GraphQL type shapes. Resolvers call a data source method then pass the result through a transformer.

### Adding a new field to the Customer type

1. **Data source** — add a method to `RuralPaymentsCustomer.js` that calls the upstream endpoint.
2. **Resolver** — add a field resolver to the `Customer` object in `app/graphql/resolvers/customer/customer.js`. The first argument is the parent (`{ personId, crn }`).
3. **Schema** — add the field (and any new types) to `app/graphql/types/customer/customer.gql`. Fields are exposed by default; add `@wip` if the field should only be available in `dev`/`perf-test` while it is in progress. Add `@auth` if access to the field should be narrower than access to `Customer` itself (a new root field on `Query` or `Mutation` must always have `@auth`, or it is denied to everyone).
4. **Tests** — unit test the resolver in `test/unit/resolvers/customer/customer.test.js` and the data source method in `test/unit/data-sources/rural-payments/rural-payments-customer.test.js`. Add a graphql-level test in `test/graphql/customer.test.js`.

### Mutations

Mutation resolvers live in `app/graphql/resolvers/customer/mutation.js` and `app/graphql/resolvers/business/mutation.js`, and their SDL in `app/graphql/types/customer/mutation.gql` and `app/graphql/types/business/mutation/*.gql` (each file does `extend type Mutation`).

- Every mutation is a root field, so it must have `@auth` or it is denied to everyone. Mutations cannot be called by service accounts.
- Record the accounts touched with `auditTrail?.recordAccount` and the change itself with `auditTrail?.recordEntity` (e.g. `{ entity: 'person', action: 'updated', entityid: crn }`). Record them before the upstream call (or in a `finally`) so failed attempts are still audited.
- Tests: unit tests in `test/unit/resolvers/customer/customer-mutation.test.js` and `test/unit/resolvers/business/business-mutation.test.js`; graphql-level tests in `test/graphql/mutation/`.
- This service is live and mutations change upstream data, so flag any change to an existing mutation's behaviour.

### Schema directives

| Directive                                  | Purpose                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@wip`                                     | Work in progress: field is removed unless `ENVIRONMENT` is `dev` or `perf-test`.                                                                                                                                                                                                                            |
| `@auth(consumers: [...], userType: [...])` | Restricts a field to the named `DalConsumer` groups (`ALL_CONSUMERS`, `CONSOLIDATED_VIEW`, `SINGLE_FRONT_DOOR`, `GRANTS_UI`, `LAND_GRANTS_API`, `LAND_APP_TECH_SPIKES`) and, optionally, `UserAccessType` (`INTERNAL`, `EXTERNAL`, `ALL`). Required on every root field: root fields without it are denied. |
| `@excludeFromList`                         | Field is excluded when the parent type appears in a list (avoids N+1 in list resolvers).                                                                                                                                                                                                                    |
| `@validateVariable`                        | Validates an argument / input field against a regex `pattern`.                                                                                                                                                                                                                                              |

### Testing patterns

- `npm test` runs `test/unit/**` and `test/graphql/**` — these are fast and self-contained.
- `test/graphql/` tests spin up an in-memory Apollo server with nocked HTTP responses; they test the full resolver-to-schema pipeline without a real upstream.
- `test/unit/` tests call resolver/transformer functions directly with `vi`-mocked data sources.
- `test/acceptance/` tests require a running DAL instance and the upstream mock (`defradigital/fcp-dal-upstream-services-mock`).
- 95% coverage is enforced; every new resolver branch needs a test.

### Environment

Copy `.env.example` to `.env`. Key variables:

- `KITS_INTERNAL_GATEWAY_URL` / `KITS_EXTERNAL_GATEWAY_URL` / `HITACHI_BASE_URL` — upstream base URLs (point at the mock locally: port 3100 when the mock runs in docker, 3002 when run locally; start it with `PORT=3002 npm run dev`, as its own default is 3001)
- `ENVIRONMENT=dev` — includes `@wip` fields
- `DISABLE_AUTH=true` — skip `@auth` checks. Only allowed when `ENVIRONMENT=dev`; startup fails otherwise
