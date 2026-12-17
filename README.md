# fcp-dal-api

The Data Access Layer (DAL) for the Farming and Countryside Programme (FCP) - a GraphQL API.

## Consumers' TL;DR

This README was created for project contributors; as a potential consumer of the DAL API, you probably only care about
the following quick start steps:

```bash
curl https://raw.githubusercontent.com/DEFRA/fcp-dal-api/refs/heads/main/compose.yml -o dal-api-compose.yml
docker compose -f dal-api-compose.yml up
```

The graphQL explorer should now be available, head to http://localhost:3000/graphql in your browser, and have a play!

> NOTE: the IDs of the available customers and businesses can be found in
> the [mock code](https://github.com/DEFRA/fcp-dal-upstream-services-mock/blob/main/src/factories/id-lookups.js), along
> with their corresponding CRN or SBI (respectively), as well as the relationships between entities.

> NOTE: The above is a simplified setup that is intended to aid consumer development.
> For access to the live instances, [schema availability](#the-wip-directive) and [authorisation](#security) would need
> to be carefully considered.

More consumer focused documentation can be found on the project [Homepage...](https://defra.github.io/fcp-dal-api/)

## Requirements

- ### Node.js

  The service is built in JavaScript code and requires the [Node.js](http://nodejs.org/) version specified in [
  `.nvmrc`](.nvmrc) (run `nvm use` to switch to it), and [npm](https://nodejs.org/) `v11` or later (older versions will
  likely work, but are unsupported).

- ### Docker

  A modern version of `docker` (with the `compose` extensions) will allow a local environment to be simply run. This
  will mimic the live services, and facilitate development and testing.

## Local development

### Setup

#### Install application dependencies

Install application dependencies:

```bash
npm install
```

#### Implicit lifecycle scripts are disabled

Due to the prevalence of NPM supply-chain attacks, scripts that would usually be run during npm install (and also
pre/post scripts that are run alongside the target script) have been forcibly disabled with the following
setting in `.npmrc`:

```.npmrc
ignore-scripts=true
```

All required post install steps have been gathered into a `postinstall` script. This script contains calls to commands
that would have been run by 3rd party library installers, if `ignore-scripts` had not been set. These commands in this
file have been limited to those that are required for our build process. It would still be prudent to examine this
script,
prior to running to ensure that you understand what will be run (you will be prompted to confirm at each step). To run
this script, execute the following:

```bash
npm run postinstall
```

#### 3rd party libraries must be at least 7 days old before they can be installed

The `.npmrc` setting below prevents libraries that have been released in the past 7 days from being installed.

```.npmrc
min-release-age=7
```

This gives the npm community time to detect a compromised release before this repo consumes it.

This does create a potential issue. If `npm audit` identifies an issue that must be fixed, and the patched library
has been released less than 7 days ago, then you will need to investigate the library in question:

- Look at the published release
- Verify that it's safe
- Run `npm install {your-dependency}@{version-number} --min-release-age=0` (including `--save-dev` if it's a dev only
  dependency)

#### Setup environment file

Ensure the `.env` file exists. This can be copied from `.env.example`:

```bash
cp .env.example .env
```

Also make sure to set the upstream datasource, e.g. for local testing against mock running in docker:

```env
KITS_INTERNAL_GATEWAY_URL=http://localhost:3100/v1
KITS_EXTERNAL_GATEWAY_URL=http://localhost:3100/v1
HITACHI_BASE_URL=http://localhost:3100/api
```

#### Start mongo

You will need to run mongodb locally. You can do this with the following command:

```bash
docker-compose up -d mongodb
```

### Development

To run the application in `development` mode run:

```bash
npm run dev
```

This will spin up the API and automatically reload when changes are made to the API code.

### KITS API mock

There is a local mock for the KITS API (the source of all the DAL's data).
It can be started, at the version pinned in [compose.yml](compose.yml), by running:

```bash
docker compose up -d upstream-mock
```

The code for the Mock can be found [here](https://github.com/DEFRA/fcp-dal-upstream-services-mock).
The `fixtures` folder is probably the most interesting, as this contains all the mock's raw data.

#### Updating the mock version

The mock image is pinned to a release tag (e.g. `defradigital/fcp-dal-upstream-services-mock:0.18.0`), so local runs
and the CI acceptance tests always use a known version and a new mock release can't break unrelated PRs. The tag appears
in [compose.yml](compose.yml) and
[test/acceptance/cdp-kits-emulation.yml](test/acceptance/cdp-kits-emulation.yml), which must stay on the same version.

- **Routine updates:** [Dependabot](#dependabot) checks for new mock releases every weekday and opens a
  `#patch build(deps)` PR bumping the tag. Review the mock's changes since the current version in
  [its releases](https://github.com/DEFRA/fcp-dal-upstream-services-mock/releases), and fix any acceptance test
  failures in that PR.
- **A DAL change that needs a new mock:** release the mock first, then bump the tag in both files as part of your DAL
  PR, rather than waiting for Dependabot.

To check the DAL against a mock version before bumping the tag, change the tag locally and run the acceptance tests:

```bash
npm run test:acceptance:docker
```

### Testing

To test the application run:

```bash
npm test
```

#### GraphQL schema coverage

The acceptance test suite is checked against the GraphQL schema to ensure enough of the schema is actually exercised by
tests. This runs as part of CI, but can also be run locally:

```bash
npm run test:acceptance:coverage
```

This prints the schema to `schema.graphql`, runs [
`graphql-inspector coverage`](https://the-guild.dev/graphql/inspector/docs/products/cli#coverage) against the acceptance
tests, and fails (via `scripts/check-schema-coverage.js`) if type or field coverage falls below a threshold (default
`80%` for both, override with the `SCHEMA_TYPE_COVERAGE_THRESHOLD` and `SCHEMA_FIELD_COVERAGE_THRESHOLD` env vars). Any
uncovered types and fields are listed in the output.

There is also a helper script to print the current schema to `schema.graphql` on its own:

```bash
npm run schema:print
```

And one to check for structurally similar types in the schema (useful for spotting duplication):

```bash
npm run schema:type:similarity
```

#### Verifying email addresses when customer emails are disabled

In environments where emails aren't sent to customers, we need to construct the verification link ourselves.

Rather than logging the verification link, we record the digital contact party ID as part of the audit event for the
`sendConfirmEmailAddressEmail` mutation.

To verify an email address:

1. Request a verification email as normal.
2. Locate the corresponding successful audit event, making use of the correlation ID or the customer's CRN.
3. Retrieve the digital contact party ID from `audit.accounts.digitalContactPartyId`.
4. Construct the verification link using the Rural Payments portal URL for the environment, the email address being
   verified and the digital contact party ID.

The format of the URL is:

`{portalUrl}/validate-email/{encodedEmail}/{digitalContactPartyId}`

Note that the email address needs to be URL encoded. For example, `test+user@example.com` becomes
`test%2Buser%40example.com`.

Where an email address was explicitly supplied to the mutation, it can be found in `audit.details.requestBody`.
Otherwise, use the existing email address of the customer being tested.

The resulting URL can then be used to verify the email address as though it had been received by email.

Access to the audit records is required to retrieve the digital contact party ID. The verification link and its
constituent values shouldn't be copied into the application logs.

### Production

To mimic the application running in `production` mode locally run:

```bash
docker compose up
```

### Npm scripts

All available Npm scripts can be seen in [package.json](./package.json).
To view them in your command line run:

```bash
npm run
```

### Update dependencies

Update dependencies explicitly or through Dependabot, and commit the resulting
`package.json` and `package-lock.json` changes.

### Formatting

[Prettier](https://prettier.io/docs/) is used to format non-JavaScript files.
[ESLint](https://eslint.org/docs/latest/) with [Neostandard](https://github.com/neostandard/neostandard)
is used to lint and format JavaScript.

After installing the development dependencies, run `npm run check` locally before opening a pull
request. CI runs the same code quality checks.

#### Windows prettier issue

If you are having issues with formatting of line breaks on Windows update your global git config by running:

```bash
git config --global core.autocrlf false
```

## API endpoints

| Endpoint         | Description                                                                      |
| :--------------- | :------------------------------------------------------------------------------- |
| `GET: /health`   | Health check (should also be publicly available without auth on live envs).      |
| `GET: /graphql`  | The interactive GraphQL service frontend (like Swagger docs but for GraphQL 😉). |
| `POST: /graphql` | For making GraphQL requests to the DAL API.                                      |

Where the GraphQL dashboard is enabled, there are also playground routes that show a filtered schema. See
[Filtered schema playgrounds](#filtered-schema-playgrounds-spike).

### The `@wip` directive

The `@wip` directive marks fields that are still a work in progress. It is only valid on field definitions:

```graphql
directive @wip on FIELD_DEFINITION
```

Fields annotated with `@wip` behave differently depending on the environment:

- In `dev` and `perf-test`, the fields are included in the schema but are marked as deprecated with the reason:
  `Work in progress — may change or be removed`.
- In all other environments (`test`, `ext-test`, `prod`), the fields are removed entirely from the schema.

> **Note:** `dev` and `perf-test` are the environments backed by the upstream mock service (rather than a real KITS or
> Hitachi instance). The `@wip` directive is only active in these mock-backed environments.

This allows WIP functionality to be safely exercised in supported environments without exposing it to consumers
elsewhere.

Example usage:

```graphql
type Query {
  customers: [Customer]
  experimentalFeature: String @wip
}

type Customer {
  id: ID!
  name: String
  wipOnlyField: Int @wip
}
```

In non-WIP environments, `Query.experimentalFeature` and `Customer.wipOnlyField` will not exist in the schema. In `dev`
and `perf-test` they will be present (with the deprecation reason).

### Security

The platform provides features for handling authentication to APIs.
However, access to the DAL is handled differently.
Consumers must first get an access token, which must be supplied in the `Authorization` header as part of every request.

Every request to `/graphql` is checked before the query is parsed. A request that fails the check gets no data and,
except as described below, no
schema access (including introspection):

| Request                                                                        | Response             |
| ------------------------------------------------------------------------------ | -------------------- |
| No `Authorization` header, or a malformed, wrongly signed or expired token     | `401` `UNAUTHORIZED` |
| A valid token whose app registration (or groups) is not an authorised consumer | `403` `FORBIDDEN`    |
| A valid token for an authorised consumer                                       | handled as normal    |

The `@auth` directive still controls which authorised consumers can reach each field. The check is skipped when
`DISABLE_AUTH=true` (only allowed in the `dev` environment).

Where the GraphQL dashboard is enabled (`GRAPHQL_DASHBOARD_ENABLED=true`, non-prod only), unauthorised callers can still
introspect the schema, so Apollo Sandbox and
schema tooling work without a token. Only queries whose root fields are all `__schema`, `__type` or `__typename` are
allowed; any other query gets the `401`/`403` above.
In those environments, an unauthorised request whose query is malformed or doesn't match the schema gets Apollo's normal
`400` error instead of `401`, because the query
is checked before the token decision is applied. It still gets no data. Where the dashboard is disabled,
introspection needs an authorised token like any other query.

> NOTE: all endpoints (except posts to `/graphql`) are protected by default. Modifications can be made by submitting a
> PR with changes to the relevant spec files:
>
> - [dev](https://github.com/DEFRA/cdp-tf-svc-infra/blob/main/environments/dev/apis/fcp-dal-api.yml)
> - [test](https://github.com/DEFRA/cdp-tf-svc-infra/blob/main/environments/test/apis/fcp-dal-api.yml)
> - [ext-test](https://github.com/DEFRA/cdp-tf-svc-infra/blob/main/environments/ext-test/apis/fcp-dal-api.yml)
> - [perf-test](https://github.com/DEFRA/cdp-tf-svc-infra/blob/main/environments/perf-test/apis/fcp-dal-api.yml)
> - [prod](https://github.com/DEFRA/cdp-tf-svc-infra/blob/main/environments/prod/apis/fcp-dal-api.yml)

### Filtered schema playgrounds (spike)

> **Spike:** two approaches are implemented here so that they can be compared. Expect one of them to be removed.

`/graphql` shows the full schema, including fields the caller's `@auth` access doesn't allow. Where the GraphQL
dashboard is enabled (`GRAPHQL_DASHBOARD_ENABLED=true`), the playground routes below serve a schema with those fields
removed, so that a developer can see which fields a consumer, and optionally a type of end user, can use.

A field is hidden when `@auth` would deny it:

- **Consumer:** `@auth(consumers: [...])` doesn't include the consumer or `ALL_CONSUMERS`. `ADMIN` always passes this
  check.
- **User type:** `@auth(userType: [...])` doesn't include the user type or `ALL`. Like `checkUserAccess`, `ADMIN`
  doesn't bypass this check. With no user type given, `userType` restrictions are ignored.

Root fields without `@auth` are hidden, because they are denied to every caller. A `Mutation` type with every field
hidden is removed.

The filtering only affects what is visible through introspection (for example, the Sandbox Docs panel). Queries are
executed as they are on `/graphql`: the caller's token is verified and `@auth` is enforced. Where `DISABLE_AUTH=true`,
the route's consumer is simulated when the query runs.

Visit `/graphql-playground` for links to every route.

#### Approach 1: a route per consumer

| Endpoint                                  | Schema shown                                                     |
| :---------------------------------------- | :--------------------------------------------------------------- |
| `/graphql-playground/{consumer}`          | Fields that `{consumer}` can use, ignoring `userType`            |
| `/graphql-playground/{consumer}/internal` | Fields that `{consumer}` can use for an internal user (`email`)  |
| `/graphql-playground/{consumer}/external` | Fields that `{consumer}` can use for an external (Defra ID) user |

`{consumer}` is an `authName` from the `auth.entities` config, for example `SINGLE_FRONT_DOOR`.

- **Pros:** you can browse any consumer's view without that consumer's token, and links are easy to share. It uses the
  standard Apollo hapi integration.
- **Cons:** the schema follows the route, not the caller. A token for one consumer on another consumer's route shows
  fields that then fail with `Unauthorized`. Every consumer's access is visible to anyone who can reach the playground.
  Each consumer needs three servers, all built at startup.

#### Approach 2: one route, filtered by token

`/graphql-playground-by-token` picks the schema for each request from the request's headers:

| Header                      | Effect                                                                            |
| :-------------------------- | :-------------------------------------------------------------------------------- |
| `Authorization`             | The consumer is the authorised entity for the verified token                      |
| `email`                     | Shows the internal user view                                                      |
| `x-forwarded-authorization` | Shows the external (Defra ID) user view                                           |
| `x-playground-consumer`     | Only where `DISABLE_AUTH=true`: the consumer to simulate, since there is no token |

Set the headers in the Sandbox connection settings, then reload the schema. With no token, or an unrecognised one, the
schema shows only `ALL_CONSUMERS` fields, so Sandbox still loads. With neither `email` nor `x-forwarded-authorization`,
or both, `userType` restrictions are ignored. Responses set `Vary` on these headers, so one caller's view isn't cached
for another.

- **Pros:** the schema matches what the caller's own token and end user can do. It reveals nothing about other
  consumers. Servers are only built for the combinations that are used.
- **Cons:** you need a real token to see a consumer's view, except where `DISABLE_AUTH=true`. The route uses a custom
  handler instead of the Apollo hapi integration, so it doesn't support incremental delivery. The token is verified
  twice per request: once to pick the schema and once to run the query.

#### Server caching and memory

Both approaches share one cache of Apollo servers, one per consumer and user type. Each server is kept for the life of
the process. Only configured consumers and the three user-type options are possible, so the cache is limited to
(entities + 1) × 3 servers.

Each server holds its own filtered copy of the schema, which uses about 2 MB of heap. Approach 1 builds 18 servers at
startup, using about 34 MB of heap and 55 MB of RSS. Approach 2 builds servers only when they are first requested.

### Dummy Defra ID CRN to SBI mapping (dev/test only)

Testers can usually only get Defra ID tokens for dummy CRNs, and those tokens may not verify. The dummy CRN to SBI
mapping lets a token for a dummy CRN query real businesses in `dev` and `test`.

The mapping is set in the `DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING` secret, as a comma separated list of `crn:sbi|sbi...`
entries:

```bash
DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING=9100000001:810000000|810000001,9100000002:810000002
```

Each dummy CRN may appear only once, and needs at least one SBI. A malformed value stops the service starting.

The feature is two plugins in [`app/auth/mapped-defra-id.js`](app/auth/mapped-defra-id.js), which are only registered
when a mapping is set. The rest of the DAL's authentication code is unchanged.

1. **A hapi `onRequest` extension maps the request.** A request is mapped when its `x-forwarded-authorization` Defra ID
   token has a dummy CRN (its `contactId`) in the mapping, and it has no `email` or `service-account` header. The token
   header is removed and replaced with the DAL service account (`service-account: <KITS_DAL_SERVICE_ACCOUNT_EMAIL>`).
   From then on, the DAL handles it like any other service-account request:
   - **No verification:** the token's signature and expiry are not checked, so testers can use long-lived dummy tokens.
     Any other token is verified as normal.
   - **Internal routing:** the request goes to the internal gateway as the DAL service account, so the dummy token is
     never sent upstream.
2. **An Apollo plugin restricts what a mapped request can do.** It checks the operation before any resolver runs, and
   fails closed:
   - **Queries only:** any mutation gets a `FORBIDDEN` error, as it would change real data under the DAL service
     account.
   - **`business` only:** the only root fields allowed are `business` and `__typename`. Anything else gets a
     `FORBIDDEN` error, including `customer`, `businessSearch`, introspection and any root field added to the schema
     later. Everything under `business`, including its `customers`, can be queried.
   - **Mapped SBIs only:** the `business` SBI must be one of those mapped to the dummy CRN. Any other SBI gets a
     `BAD REQUEST` error. This is checked however the SBI is given, including through aliases, fragments and variables.

The calling service still needs its own access token and `@auth` group, as for any other request.

**Logging and audit:** each mapped request logs a `warn` with code `DAL_REQUEST_AUTHENTICATION_DEFRA_ID_MAPPED_001`,
with the CRN and SBIs masked. Everything after that, including audit events, records the request as coming from the DAL
service account. Use the trace ID to link an audit event back to the dummy CRN.

> **Note:** the mapping can only be set when `ENVIRONMENT` is `dev` or `test`, or unset for local development. The
> service refuses to start if it is set in any other environment. In production the mapping is empty, the plugins aren't
> registered, and none of this code runs.

To try it locally, set `DUMMY_DEFRA_ID_CRN_TO_SBI_MAPPING` in your `.env` file and send a JWT whose `contactId` is a
dummy CRN in the `x-forwarded-authorization` header. The token only needs to decode; it can be unsigned or signed with
any key.

### Protected customer CRNs

Some customer accounts must not be locked, unlocked or deactivated through the DAL to avoid an account being accidentally deactivated in our test environments. Their CRNs are set in the
`CUSTOMER_PROTECTED_CRNS` secret, as a comma separated list:

```bash
CUSTOMER_PROTECTED_CRNS=9100000001,9100000002
```

When the `crn` in the input of `updateLockCustomer`, `updateUnlockCustomer` or `updateDeactivateCustomer` is in the list,
the mutation fails with a `FORBIDDEN` error. Nothing is sent to Rural Payments. The attempt is still recorded in the
audit trail, with the CRN and the action that was requested.

The setting is optional. When it is unset or empty, no CRNs are protected. Spaces around each CRN are ignored.

## Development helpers

### Logging

See the [logging documentation](./docs/logging.md) for details of the fields we make use of, how these are mapped onto
the CDP schema and the filtering and masking performed by the formatter.

### Proxy

CPD uses a [forward-proxy](https://portal.cdp-int.defra.cloud/documentation/how-to/proxy.md) which is set up by default.
Modifications can be made by submitting a PR with changes to the relevant spec files:

- [dev](https://github.com/DEFRA/cdp-squid-proxy/blob/main/configs/dev/fcp-dal-api.json)
- [test](https://github.com/DEFRA/cdp-squid-proxy/blob/main/configs/test/fcp-dal-api.json)
- [ext-test](https://github.com/DEFRA/cdp-squid-proxy/blob/main/configs/ext-test/fcp-dal-api.json)
- [perf-test](https://github.com/DEFRA/cdp-squid-proxy/blob/main/configs/perf-test/fcp-dal-api.json)
- [prod](https://github.com/DEFRA/cdp-squid-proxy/blob/main/configs/prod/fcp-dal-api.json)

> NOTE: to ensure the proxy has been correctly configured, connections to the API's data source (KITS) can be tested by
> following [the steps in this guide](./test_scripts/kits-testing-on-cdp.md).

### SonarCloud

The project is setup with SonarCloud to ensure certain important code quality standards are met.
More information can be found [here](https://sonarcloud.io/project/overview?id=DEFRA_fcp-dal-api).

### Pull request titles

PRs are squash merged, and the PR title becomes the commit title on `main`. The title must contain:

- **A version bump token**: `#major`, `#minor` or `#patch` (see [Versioning](#versioning)).
- **A Jira ticket number** in the form `FCPDAL-123`. If there's no ticket for the change, add `#no-ticket` instead.
  Don't use both.

For example:

- `#minor feat(FCPDAL-123): Feature xxxx`
- `#patch docs(#no-ticket) : Fix typos in README`

The [`pr-title-check`](./.github/workflows/pr-title-check.yml) workflow checks both, and must pass before a PR can be
merged. It posts a comment on the PR with the result and runs again when the title is edited, so fixing the title is
enough; no new commit is needed.

The workflow also fails if a commit message in the PR contains a higher version bump token than the title (e.g. title
`#patch`, commit `#minor`), because commit messages are included in the squash commit and the higher token would win.
Either change the title or reword the commit.

Dependabot PRs are exempt from the Jira ticket check, and Dependabot is configured to start its titles with `#patch`.

Once a PR is approved and its checks pass, merge it with **Merge when ready**. This adds it to the merge queue, which
runs the checks again on top of `main` and any PRs queued ahead of it, then merges it. PRs merge one at a time, so each
one gets its own build and version. The queue checks the squash commit it built when the PR was queued, so get the title
right before you queue the PR.

You don't need to update your branch because it is behind `main`: the queue tests it against the latest `main` anyway.
Only update it (merge or rebase `main`) when GitHub reports a conflict.

### Versioning

We make use of the default versioning provided by [`cdp-build-action`](https://github.com/DEFRA/cdp-build-action), which
uses [`github-tag-action`](https://github.com/anothrNick/github-tag-action) under the hood to determine the next version
based on existing git tags and commit messages. As such, there is no need to increment the version in `package.json` or
`package-lock.json`, both of which should remain at `0.0.0`.

The version bump is controlled by including one of the following tokens in the PR title (see
[Pull request titles](#pull-request-titles)):

- `#major` - Breaking changes.
- `#minor` - Backwards compatible additions to functionality.
- `#patch` - Backwards compatible fixes.

For example, a PR titled `Fix customer validation #patch` would result in a patch version bump. Without a token,
`github-tag-action` would default to a minor bump, which is why the title check requires one.

It's worth noting that `github-tag-action` looks at all commit messages since the last release tag, not just the latest
commit. Where multiple tokens are present, the largest version bump takes precedence.

Whilst `github-tag-action` also supports `#none`, this prevents the version from being incremented but does not prevent
CDP from attempting to publish a build using the existing version.

### Publish Dev Build workflow

The [`publish-dev-build`](./.github/workflows/publish-dev-build.yml) GitHub Actions workflow allows a build from any
branch to be published to the `dev` environment ahead of merging to `main`, which is useful for testing changes before
they are merged.

For example, you might need to test logging works as expected within the cdp portal.

It is triggered manually (`workflow_dispatch`) from
the [Actions tab](https://github.com/DEFRA/fcp-dal-api/actions/workflows/publish-dev-build.yml) by selecting the branch
to build from, and running the workflow.

The workflow publishes the build via [`cdp-build-action`](https://github.com/DEFRA/cdp-build-action)'s `build` action
with `prerelease: true`, as recommended by
the [CDP hotfix builds guide](https://portal.cdp-int.defra.cloud/documentation/how-to/hotfix-builds.md#hotfix-builds)
for non-emergency builds. The prerelease suffix is `dev-` followed by the branch name (lower-cased, with any run of
characters other than `a-z` and `0-9` collapsed to a single `-`), so dispatching from `feat/new-thing` produces
`<next-version>-dev-feat-new-thing.0`, then `.1` after a new commit, where `<next-version>` is worked out from the
latest release reachable from the branch.

The `dev-` prefix keeps dev builds distinguishable from hotfixes (which are suffixed with the branch name only, e.g.
`2.45.2-hotfix-fix-login.0`), even when both are published from the same branch. Prerelease tags are ignored when
calculating the next mainline release version.

The publish step runs after the SonarCloud scan, so a failing scan stops the build from being published. Runs on the
same branch (across this and the hotfix workflow) are queued rather than run in parallel, to avoid two runs racing to
create the same tag.

> NOTE: this bypasses the usual release process and is intended for short-lived dev testing only, not for tracking real
> releases. Re-dispatching without a new commit reuses the existing tag, and once a branch has been tagged avoid
> rebasing,
> amending or force-pushing it, as this can orphan the tag and fail the next run with `422 Reference already exists`.

### Publish Hot Fix workflow

The [`publish-hotfix`](./.github/workflows/publish-hotfix.yml) GitHub Actions workflow publishes a patch release
directly from any non-`main` branch, bypassing the normal PR-to-main release flow. This is used to ship an urgent fix to
a live environment without waiting for a full release.

It is triggered manually (`workflow_dispatch`) from
the [Actions tab](https://github.com/DEFRA/fcp-dal-api/actions/workflows/publish-hotfix.yml) by selecting the branch to
build from, and running the workflow.

The workflow publishes the build via [`cdp-build-action`](https://github.com/DEFRA/cdp-build-action)'s `build-hotfix`
action, which auto-versions the build using [
`anothrNick/github-tag-action`](https://github.com/anothrNick/github-tag-action) (`DEFAULT_BUMP: patch`,
`TAG_CONTEXT: branch`, `PRERELEASE: true`) based on the tags reachable from the branch's history.

Hotfixes are tagged as semver prereleases, with the prerelease suffix derived from the branch name (lower-cased, with
any run of characters other than `a-z` and `0-9` collapsed to a single `-`). For example, dispatching from
`hotfix/fix-login` when the latest release reachable from the branch is `2.45.1` produces:

- `2.45.2-hotfix-fix-login.0` on the first dispatch
- `2.45.2-hotfix-fix-login.1` on the next dispatch after a new commit to the branch

Because the suffix is unique per branch, two hotfix branches cut from the same release get distinct tags (e.g.
`2.45.2-hotfix-a.0` and `2.45.2-hotfix-b.0`), and a hotfix can no longer collide with a plain release tag such as
`2.45.2`.

> NOTE: re-dispatching the workflow without a new commit on the branch reuses the existing tag rather than producing a
> new one, so push a commit if you need a fresh version.

To ship a hotfix (see
the [CDP hotfix builds guide](https://portal.cdp-int.defra.cloud/documentation/how-to/hotfix-builds.md#hotfix-builds)):

1. Create a branch from the release tag you need to patch, e.g. `git checkout -b hotfix/fix-login 2.45.1`
2. Commit and push the fix to that branch - don't raise a PR from it. Apply the fix to `main` separately.
3. Dispatch the workflow from the Actions tab, selecting the hotfix branch.
4. Deploy the published version (e.g. `2.45.2-hotfix-fix-login.0`) from the CDP portal as normal.
5. Merge the hotfix branch back into `main` afterwards.

> NOTE: the workflow file must exist on both `main` (for it to appear in the Actions tab) and the hotfix branch (it's
> the branch's copy that runs). Once the first hotfix tag exists, treat the branch as append-only - rebasing, amending
> or
> force-pushing can orphan the tag and fail the next run with `422 Reference already exists`. Hotfix builds are for
> emergencies; consider a feature flag first.

### Dependabot

[Dependabot](.github/dependabot.yml) opens version update PRs for:

- **npm packages:** weekly, with related packages grouped into shared PRs
- **GitHub Actions:** weekly
- **Docker Compose images:** daily (weekdays), mainly to keep the pinned upstream services mock current (see
  [Updating the mock version](#updating-the-mock-version)). MongoDB major-version bumps are ignored, as those should be
  a deliberate upgrade.

Commit messages are prefixed with `#patch`, so merging a Dependabot PR produces a patch release.

## Docker

### Production image

Build:

```bash
docker build --tag fcp-dal-api .
```

Then run:

```bash
docker run -p 3000:3000 fcp-dal-api
```

### Docker Compose

To run the DAL API backed by the KITS API mock, run:

```bash
docker compose up
```

### Running with CDP-like resource limits

[compose.limits.yml](compose.limits.yml) is an override that runs the DAL with roughly the resources it gets on CDP, so
you can see how a change affects memory and CPU (e.g. large land geometry responses) before deploying:

- 0.5 vCPU and 1GB memory, with no swap: going over 1GB gets the container killed, as on CDP
- built from the `production` Dockerfile stage, so nodemon's overhead isn't counted
- exposed on host port **3010** (MongoDB on **27018**), under its own compose project, network and image tag, so it can
  run alongside `npm start` or the default `docker compose up` stack without replacing or sharing anything with either
- upstreams (KITS internal/external and Hitachi) point at the upstream services mock on host port **3001**, with the
  same 29 second timeouts as CDP, so a response that is too slow under the CPU limit fails here as it would there

Requires Docker Compose v2.24.4 or later (check with `docker compose version`).

1. Start the [upstream services mock](https://github.com/DEFRA/fcp-dal-upstream-services-mock) on port 3001, e.g.
   `PORT=3001 npm start` from that repo, or:

   ```bash
   docker run -e PORT=3001 -p 3001:3001 defradigital/fcp-dal-upstream-services-mock
   ```

2. Start MongoDB and the limited DAL:

   ```bash
   docker compose -p fcp-dal-api-limits -f compose.yml -f compose.limits.yml up --build mongodb fcp-dal-api
   ```

   Keep the `-p fcp-dal-api-limits`: without it, this replaces the default stack's `fcp-dal-api` container.

3. Send requests to `http://localhost:3010/graphql` and watch memory and CPU use:

   ```bash
   docker stats
   ```

   Running out of memory shows up in one of two ways, so check for both:

   - **Node runs out of heap** (the more likely): Node sizes its heap below the 1GB container limit, so it usually
     crashes first, logging `JavaScript heap out of memory` and exiting with code 134. `OOMKilled` is `false`.
   - **The container goes over 1GB** (e.g. memory outside the JavaScript heap, such as buffers): Docker kills it, it
     exits with code 137, and `OOMKilled` is `true`.

   ```bash
   docker inspect --format '{{.State.ExitCode}} {{.State.OOMKilled}}' fcp-dal-api-limits-fcp-dal-api-1
   ```

4. Stop it with:

   ```bash
   docker compose -p fcp-dal-api-limits -f compose.yml -f compose.limits.yml down
   ```

`NODE_ENV` stays `development`: in `production` the DAL publishes metrics to a CloudWatch agent, which doesn't exist
locally, so the startup check would fail.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government license v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.

### REMOVE ME

Testing merge queue commit
