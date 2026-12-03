# Logging

We make use of Winston for logging, with a custom [formatter](../app/logger/winstonFormatters.js) to map the information
we provide to the logger onto the schema supported by CDP.

Whilst CDP itself filters the information prior to ingestion into OpenSearch, we shouldn't be relying on this to prevent
sensitive information from making its way into our logs. Where possible, we perform the filtering and masking within the
formatter so that we don't have to account for this each time we make use of the logger.

Note that the following relates to application logging, not the audit mechanism.

## Supported fields

The fields supported by CDP are documented in
the [CDP logging documentation](https://portal.cdp-int.defra.cloud/documentation/how-to/logging.md) (see Current
Streamlined ECS Schema).

We don't make use of all of these fields. The following describes the fields we currently make use of and how they're
populated by the formatter.

| Logger metadata                              | CDP field(s)                                    |
| -------------------------------------------- | ----------------------------------------------- |
| `level`                                      | `log.level`                                     |
| `message`                                    | `message`                                       |
| `code`                                       | `event.category`, `error.code`                  |
| `traceId`                                    | `trace.id`, `span.id`                           |
| `@timestamp`                                 | `event.created`                                 |
| `type`                                       | `event.kind`                                    |
| `graphql.reason`                             | `event.reason`                                  |
| `graphql.operations`                         | `event.reference`                               |
| `graphql.operationType`                      | `event.action`                                  |
| `gatewayType`                                | `event.action`                                  |
| `requestTimeMs`                              | `http.response.response_time`, `event.duration` |
| `request.id`                                 | `http.request.id`                               |
| `request.method`                             | `http.request.method`, `event.type`             |
| `request.headers`                            | `http.request.headers`                          |
| `request.url`                                | `url.full`                                      |
| `request.path`                               | `url.path`, `event.reference`                   |
| `request.body`                               | `url.query`                                     |
| `response.statusCode` (or `response.status`) | `http.response.status_code`, `event.outcome`    |
| `error.name`                                 | `error.type`                                    |
| `error.message`                              | `error.message`                                 |
| `error.stack`                                | `error.stack_trace`                             |
| `tenant.id`                                  | `tenant.id`                                     |
| `tenant.message`                             | `tenant.message`                                |

Some of these values are derived from others. For example, where we provide a URL but no path, the formatter attempts to
derive the path from the URL. `event.duration` is expressed in nanoseconds, whereas `requestTimeMs` is supplied in
milliseconds.

Where GraphQL operation information is available, we make use of it when populating `event.reference` and `event.action`
in preference to the request path and gateway type respectively. We log the names of the root fields as defined in the
schema, rather than the names or aliases supplied by the consumer, and don't include the arguments supplied to those
fields.

The metadata that can be supplied to the logger is defined by `LogMetadata` in `winstonFormatters.js`. We make use of
this in the `DalLogger` type definition so that this information is also available to the developer at the point at
which they make use of the logger.

It's worth noting that we make use of some of these fields in queries on the Grafana dashboard (e.g. `event.reference`).
As such, changes to the formatter may also require changes to the dashboard.

## HTTP headers

Of the HTTP headers supported by CDP, we've chosen to allow the following:

- `accept-language`
- `accept-encoding`
- `cache-control`

CDP also supports `referer`, however the URL contained within it could contain sensitive information.

Rather than attempting to account for all of the headers that could contain sensitive information, we maintain an
allow-list (`ALLOWED_HEADERS`). This applies irrespective of the case in which the header names are supplied, whether
they're supplied as an object or an instance of `Headers`, and to both incoming and outgoing requests.

Should we find a need to log an additional header, we should first establish what information it could contain. The fact
that a header is supported by CDP doesn't necessarily mean we should be logging it.

Response headers and bodies aren't included in the formatted logs.

## Request bodies

Similarly to HTTP headers, we maintain an allow-list of fields that can be logged from a request body (`ALLOWED_KEYS`).
Of those fields, we mask the values of those in `MASKED_KEYS` so that only the last four characters are logged.

The fields we currently allow are:

| Field                     | Masked |
| ------------------------- | ------ |
| `crn`                     | Yes    |
| `customerReferenceNumber` | Yes    |
| `id`                      | Yes    |
| `sbi`                     | Yes    |
| `searchFieldType`         | No     |

`primarySearchPhrase` is somewhat different in that whether or not we want to log or mask the value depends on the value
of `searchFieldType`. For example, the value could be an SBI, in which case we want to mask it, or it could be a
customer name, in which case we don't want to log it at all.

| `searchFieldType`     | `primarySearchPhrase` |
| --------------------- | --------------------- |
| `CUSTOMER_REFERENCE`  | Masked                |
| `SBI`                 | Masked                |
| `VENDOR_NUMBER`       | Logged                |
| `TRADER_NUMBER`       | Logged                |
| `PERSONAL_IDENTIFIER` | Logged                |
| All others            | Not logged            |

The filtering is performed recursively so that we can make use of these fields irrespective of where they occur within
the body. Where an array contains primitive values rather than objects, those values are excluded as we have no means by
which to match them against the allow-list.

Not all request bodies are JSON (e.g. when sending an email address to an upstream service as `text/plain`). Non-JSON
bodies supplied as strings aren't logged.

## Authentication

With regards to JWTs, whilst some of the claims are useful for diagnosing authentication issues, for the most part we
don't need to know their values.

For both consumer access tokens and Defra ID tokens, we log the `iat` and `exp` claims where they're present and
numeric.

In the case of consumer access tokens, we also log the service name that we've resolved from the token, along with the
`appid`, `azp`, `aud`, `tid` and `ver` claims where present. These are useful for diagnosing authentication issues,
particularly where we're unable to identify the consuming service.

For Defra ID tokens, we also log the `serviceId` and `correlationId` claims where they're present and supplied as
strings.

When logging information regarding the end-user authentication headers (`email`, `service-account` and
`x-forwarded-authorization`), we only need to know which of these were supplied, not their values.

## Masking sensitive information

There are two functions in [`app/logger/utils.js`](../app/logger/utils.js) that can be made use of when logging
identifiers:

- `maskAllButLastFour()` - Masks all but the last four characters of a given value.
- `maskReferenceNumbers()` - Masks numbers resembling organisation IDs, SBIs, CRNs and FRNs within a string.

The latter is also used within the formatter to account for instances where one of these identifiers may inadvertently
be included in a log message, error message or stack trace.

Where identifiers or email addresses form part of a URL (e.g. an email address in the path of an upstream request), the
formatter also attempts to identify and mask these.

Whilst the formatter only permits the `id` and `message` properties of `tenant` to be logged, the value of
`tenant.message` isn't subject to the same masking. We make use of this field to log information such as the JWT expiry
time, which could otherwise be mistaken for an identifier. As such, we need to account for any masking when constructing
its value.

Where `CUSTOMER_EMAILS_DISABLED` is enabled, we log the email verification URL with both the email address and digital
contact party ID masked.

Where we know that a particular segment of a URL contains sensitive information, we shouldn't rely solely on the format
of the value to determine whether it needs to be masked. A data source can specify which segments are sensitive by
making use of `SENSITIVE_PATH_SEGMENTS` when constructing the request. The indices are relative to the end of the path
(e.g. `-2` refers to the penultimate segment). These values are masked in their entirety when logging the request,
without altering the URL used to communicate with the upstream service.

## Error logging

Whilst we want to retain as much useful diagnostic information as possible in our error messages and stack traces, we
need to be mindful of where the information originates from.

Take for example an error thrown by `validateDateInput()`. Whilst it's useful to the consumer to know which value was
deemed invalid, we don't necessarily need that value in our logs. In this instance we redact the value when logging the
error rather than changing the error returned to the consumer.

In the case of consumer access token verification failures, rather than logging the exception itself, we log the error
code provided by JOSE where available. Where the failure relates to the validation of a particular claim, we also log
which claim failed validation and why, without logging the value of the claim itself. Where the exception isn't a JOSE
error, we retain the original error message and stack trace, along with the messages from any underlying causes, as we
do when logging errors from upstream requests.

Where we're unable to parse a JSON response from an upstream service, the resulting exception can contain part of the
response body in both its message and stack trace. We replace the message in both instances, retaining the stack frames
where we're able to reliably separate them from the message. This applies to both the upstream request log and the
subsequent GraphQL error log without modifying the original exception.

The filtering and masking performed by the formatter should be considered a safety net. We can't reasonably expect it to
identify every piece of sensitive information that could be supplied to it.

For more information regarding what should and shouldn't be logged, see
the [OWASP Logging Cheat Sheet - Data to exclude](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html#data-to-exclude).
