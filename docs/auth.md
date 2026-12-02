# DAL Authentication

The <abbr title="Data Access Layer">DAL</abbr> requires multiple things to be provided to successfully return a response.
**Please note the DAL on the <abbr title="Core Delivery Platform">CDP</abbr> `dev` environment has auth _disabled_ so will return a response to all requests**

## Required for all requests

- If making a request from a DEFRA environment, you will need to either be within the CDP network or request your IP to be whitelisted.
  NOTE: the CDP `ext-test` and `prod` environments are externally accessible.
- You will need a valid Entra access token, supplied in the `Authorization: Bearer <token>` header. The token must
  identify a configured DAL consumer through its `appid` (or `azp`) claim, or through a configured legacy group.
  Application ID matching takes precedence over group matching. This **POST** request shows how to get a token:
  ```shell
  curl --location 'https://login.microsoftonline.com/{tenant_id}/oauth2/v2.0/token' \
      --form 'client_id="{client_id}"' \
      --form 'scope="{client_id}/.default"' \
      --form 'client_secret="{client_secret}"' \
      --form 'grant_type="client_credentials"'
  ```

## Consumer authentication errors

When authentication is enabled, requests rejected by the consumer authentication gate return the following responses:

| Failure                              | HTTP status | GraphQL error code | Message                                                           | `WWW-Authenticate` header      |
| ------------------------------------ | ----------- | ------------------ | ----------------------------------------------------------------- | ------------------------------ |
| Missing access token                 | 401         | `UNAUTHORIZED`     | Access token required                                             | `Bearer`                       |
| Invalid or unverifiable access token | 401         | `UNAUTHORIZED`     | Invalid access token                                              | `Bearer error="invalid_token"` |
| Expired access token                 | 401         | `UNAUTHORIZED`     | Access token has expired                                          | `Bearer error="invalid_token"` |
| Unrecognised application or group    | 403         | `FORBIDDEN`        | Authorization failed, requester is not an authorised DAL consumer | Not set                        |

Malformed tokens, invalid signatures and other verification failures intentionally return the same error message to
avoid exposing unnecessary verification details.

An expiry-specific response is only returned when expiry is identified during JWT verification. As defined by
[RFC 6750](https://www.rfc-editor.org/rfc/rfc6750#section-3.1), expired access tokens use the `invalid_token` Bearer
error code.

A missing groups claim does not prevent application-based authentication. Where neither the application nor any legacy
group is recognised, the same 403 response is returned regardless of whether the groups claim is present.

Consumer access token verification does not currently require or validate all expected issuer, audience, tenant and
expiry claims. A successfully verified token therefore does not necessarily satisfy all intended trust requirements.

Consumers should use HTTP status codes and GraphQL error codes rather than relying on exact error message text.

These responses do not change existing field-level authorisation behaviour, authentication-disabled environments or
anonymous introspection where the GraphQL dashboard is enabled.

## Internal User requests

- The email address of the user making the request, sent in the `email` header.
  NOTE: This email must match an account on the RP portal (with the correct permissions)

## External User requests

- Set `x-forwarded-authorization` header to a Defra ID token that contains the relevant <abbr title="Customer Reference Number">CRN</abbr> and <abbr title="Single Business Identifier">SBI</abbr> (if requesting business data)

## Service Account requests

The internal and external routes above require a user to be accessing the system. If a client needs to make a DAL call when there is no user initiating the request (for example a batch), then a service account may be used.
Please refer to the [Service Account](https://eaflood.atlassian.net/wiki/spaces/FDM/pages/6535938295/Service+account) documentation for more information. <!-- sfd-id-check: allow -->

- The email address of the service account should be added to the `service-account` header.

[< back to Homepage](./)
