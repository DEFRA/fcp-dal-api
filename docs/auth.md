# DAL Authentication

The <abbr title="Data Access Layer">DAL</abbr> requires multiple things to be provided to successfully return a
response. **Please note the DAL on the <abbr title="Core Delivery Platform">CDP</abbr> `dev` environment has auth
_disabled_ so will return a response to all requests**

## Required for all requests

- If making a request from a DEFRA environment, you will need to either be within the CDP network or request your IP to
  be whitelisted.
  NOTE: the CDP `ext-test` and `prod` environments are externally accessible.
- You will need a valid Microsoft Entra ID access token, supplied in the `Authorization: Bearer <token>` header.

  Consumers should obtain an access token using the OAuth 2.0 client credentials flow:

  ```shell
  curl --request POST \
      'https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token' \
      --data-urlencode 'client_id={client_id}' \
      --data-urlencode 'scope={resource}/.default' \
      --data-urlencode 'client_secret={client_secret}' \
      --data-urlencode 'grant_type=client_credentials'
  ```

  Under the current Entra configuration, the resource is the consumer's own application ID.

  Note that the OAuth token endpoint version does not determine the access token version. DAL supports both v1.0 and
  v2.0 access tokens.

## Consumer access token verification

When authentication is enabled, DAL verifies consumer access tokens against the trusted Entra tenant and audiences
configured for the environment.

The following requirements apply:

- The token must have a valid RS256 signature from a trusted Entra signing key.
- The JWT header must contain a non-empty signing key identifier (`kid`).
- The `iss` claim must identify the configured tenant's issuer for the access token version.
- The `tid` claim must match the configured tenant ID.
- The `aud` claim must be a string matching a configured audience. For v2.0 access tokens, it must also be a valid UUID.
- The `exp` claim must be present and the token must not have expired.
- The `nbf` claim, where present, must be satisfied.
- The `ver` claim must be `1.0` or `2.0`.

The expected issuer, OpenID Connect discovery endpoint and application identity claim depend on the access token
version:

| Version | Expected issuer                                      | Discovery endpoint path                              | Application ID claim |
| ------- | ---------------------------------------------------- | ---------------------------------------------------- | -------------------- |
| `1.0`   | `https://sts.windows.net/{tenant_id}/`               | `/{tenant_id}/.well-known/openid-configuration`      | `appid`              |
| `2.0`   | `https://login.microsoftonline.com/{tenant_id}/v2.0` | `/{tenant_id}/v2.0/.well-known/openid-configuration` | `azp`                |

Discovery endpoints use `https://login.microsoftonline.com` and the configured tenant ID. The unverified token version
is used only to select the applicable verification configuration.

The discovery metadata, signing key endpoint and signing key issuer metadata, where present, are validated against the
configured Entra trust information. Signing keys are cached and refreshed independently for each supported token
version.

When consumer authentication is enabled, startup health checks verify that signing keys can be discovered and resolved
for both versions.

The audience identifies the resource for which the token was issued. It is validated independently of the identity of
the calling application.

See the
[Microsoft Entra access token claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/access-token-claims-reference)
for further information.

## Consumer authorisation

A successfully verified access token does not automatically grant access to DAL.

DAL supports application-based authorisation and legacy group-based authorisation. Both require:

- A valid application ID (`appid` for v1.0 or `azp` for v2.0).
- A valid subject ID (`oid`).
- The absence of the delegated permissions claim (`scp`).
- The token type claim (`idtyp`), where present, to be `app`.

### Application-based authorisation

In addition to the common authorisation requirements, the token must satisfy the following:

- The application ID claim (`appid` for v1.0 or `azp` for v2.0) matches a configured consumer's application ID.
- `oid` matches that application's configured service principal Object ID.

Application-based authorisation takes precedence over group-based authorisation. A failed application authorisation
check does not fall back to group membership.

### Legacy group-based authorisation

Where application-based authorisation does not apply, the token must identify exactly one configured legacy consumer
group through its `groups` claim.

Tokens matching multiple authorised groups are rejected. Application IDs cannot be used as group identifiers to obtain
application permissions.

Membership of authorised Entra groups must be managed in accordance with the consumer's intended access requirements.

Legacy group-based authorisation is retained for compatibility and will be removed once the remaining consumers have
migrated to application-based authorisation.

Successful consumer authorisation does not override the existing field-level access restrictions or end-user
authentication requirements.

## Consumer authentication configuration

The following environment variables configure consumer authentication.

| Environment variable | Description                                                   |
| -------------------- | ------------------------------------------------------------- |
| `OIDC_TENANT_ID`     | The trusted Entra tenant ID.                                  |
| `OIDC_AUDIENCES`     | Comma-separated list of permitted token audiences.            |
| `OIDC_TIMEOUT_MS`    | Timeout in milliseconds for OIDC discovery and JWKS requests. |

The expected issuer and discovery endpoint are derived from `OIDC_TENANT_ID` and the supported access token version.
They are not independently configurable.

Each consumer is configured using the following environment variables, where `<CONSUMER>` is the consumer's
configuration prefix.

| Environment variable              | Description                                                          |
| --------------------------------- | -------------------------------------------------------------------- |
| `<CONSUMER>_ENTITY_ID`            | The active application or group ID.                                  |
| `<CONSUMER>_SERVICE_PRINCIPAL_ID` | The service principal Object ID for application-based authorisation. |
| `<CONSUMER>_AD_GROUP_ID`          | The group Object ID for legacy group-based authorisation.            |

All tenant, application, service principal and group IDs must be valid UUIDs.

The active authorisation mechanism is determined by the configured entity ID:

- Where the entity ID matches the configured group ID, group-based
  authorisation is used.
- Otherwise, application-based authorisation is used and a service principal
  ID must be configured.
- A consumer without an entity ID is not authorised.

Invalid or incomplete required configuration prevents application startup. Consumer configuration requirements vary by
environment.

### Migrating a legacy consumer to application-based authorisation

A legacy consumer can be migrated without changing DAL application code.

1. Configure the service principal Object ID.
2. Ensure the required token audience is included in `OIDC_AUDIENCES`.
3. Change the consumer's entity ID from the group ID to the application ID.
4. Remove the obsolete group configuration once the migration has been verified.

The group configuration may remain present during the migration. It does not grant access once application-based
authorisation has been selected.

The application-based configuration supports one application ID and service principal per consumer. Where a legacy group
contains multiple active consumers, their identities must be consolidated or configured separately before the
group-based configuration is replaced.

### Audience configuration

All consumers use the same configured audience allow-list.

Currently, consumers obtain tokens using their own application registrations as resources.

A dedicated DAL resource registration would allow consumers to request access tokens for a common DAL audience,
providing stronger assurance that tokens were issued specifically for DAL.

The audience validation implementation supports this approach without requiring application code changes for either
supported access token version.

Until such a registration is introduced, DAL cannot independently establish that a token with an accepted audience was
acquired specifically for DAL. The configured audiences must therefore be restricted to resources intended for DAL
consumer access.

## Consumer authentication errors

When authentication is enabled, consumer authentication and authorisation failures return the following responses:

| Failure                              | HTTP status | GraphQL error code    | Message                                                           | `WWW-Authenticate` header      |
| ------------------------------------ | ----------- | --------------------- | ----------------------------------------------------------------- | ------------------------------ |
| Missing access token                 | 401         | `UNAUTHORIZED`        | Access token required                                             | `Bearer`                       |
| Invalid or unverifiable access token | 401         | `UNAUTHORIZED`        | Invalid access token                                              | `Bearer error="invalid_token"` |
| Expired access token                 | 401         | `UNAUTHORIZED`        | Access token has expired                                          | `Bearer error="invalid_token"` |
| Consumer authorisation failure       | 403         | `FORBIDDEN`           | Authorization failed, requester is not an authorised DAL consumer | Not set                        |
| Signing key retrieval failure        | 503         | `SERVICE UNAVAILABLE` | Service Unavailable                                               | Not set                        |

Authentication and authorisation failures intentionally use generic responses to avoid disclosing trust configuration,
consumer identities or internal verification diagnostics.

An expiry-specific response is returned when expiry is identified during JWT verification, in accordance with the Bearer
token error conventions defined in [RFC 6750](https://www.rfc-editor.org/rfc/rfc6750#section-3.1).

A 403 response indicates that the token was verified but the consumer did not satisfy the authorisation requirements.
The reason for the authorisation failure is recorded in the DAL authentication log but is not included in the response
to the consumer.

A 503 response indicates that signing key retrieval failed and the token could not be verified. Consumers should treat
this as a temporary service failure rather than a rejection of their credentials.

Consumers should use HTTP status codes and GraphQL error codes rather than relying on exact error message text.

These responses do not change field-level authorisation, authentication-disabled environments or anonymous introspection
where the GraphQL dashboard is enabled.

## Identifying the end user

Each request identifies its end user with **exactly one** of the headers below: `email` for an
internal user, `x-forwarded-authorization` for an external user, or `service-account` for a service
account. The DAL checks authorisation against this end user, so it must be the same identity the
DAL uses when calling upstream services.

| Request                                                                    | HTTP status | GraphQL error code | Message                                                                               |
| -------------------------------------------------------------------------- | ----------- | ------------------ | ------------------------------------------------------------------------------------- |
| More than one of `email`, `service-account` or `x-forwarded-authorization` | 401         | `UNAUTHORIZED`     | Only one of email, service-account, x-forwarded-authorization headers may be supplied |
| A service account (`robot-account.`) address in the `email` header         | 401         | `UNAUTHORIZED`     | Service accounts must not use email header                                            |

Any combination of these headers is rejected, including `email` with `x-forwarded-authorization`,
which was previously accepted (the request was treated as an internal user).

A request with none of these headers is not rejected outright, so the schema can still be
introspected. Fields restricted to internal or external users are refused, and anything that needs
to call Rural Payments fails with a 422.

Some fields are always fetched from Rural Payments using the DAL's own service account, even for an
external user. This is done inside the DAL; consumers must not add a `service-account` header to do
it, and authorisation still applies to the external user.

## Internal User requests

- The email address of the user making the request, sent in the `email` header.
  NOTE: This email must match an account on the RP portal (with the correct permissions)

## External User requests

- Set `x-forwarded-authorization` header to a Defra ID token that contains the
  relevant <abbr title="Customer Reference Number">CRN</abbr> and <abbr title="Single Business Identifier">SBI</abbr>
  (if requesting business data)

## Service Account requests

The internal and external routes above require a user to be accessing the system. If a client needs to make a DAL call
when there is no user initiating the request (for example a batch), then a service account may be used. Please refer to
the [Service Account](https://eaflood.atlassian.net/wiki/spaces/FDM/pages/6535938295/Service+account) <!-- sfd-id-check: allow -->
documentation for more information.

- The email address of the service account should be added to the `service-account` header.

[< back to Homepage](./)
