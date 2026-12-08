# Parcel geometries load test

Load test of the experimental `business.land.parcelGeometries` query (see [geometries.md](geometries.md)), to see how many concurrent requests the DAL can serve, and how quickly, at different container sizes. The experimental REST route, `GET /business/{sbi}/land/parcel-geometries`, was then tested the same way: see [REST route](#rest-route).

Run on 2026-12-07 with [`scripts/parcel-geometries-load-test.mjs`](../scripts/parcel-geometries-load-test.mjs).

## Setup

- **Business:** SBI `830000000` in the upstream mock, which has 23,000 parcels (~49MB of geometries in total).
- **Queries:**

  | Query          | Arguments         | Parcels | Response |
  | -------------- | ----------------- | ------- | -------- |
  | All geometries | no `group`        | 23,000  | 48.9MB   |
  | 100km group    | `group: "ST"`     | 2,490   | 5.3MB    |
  | Sheet id (1km) | `group: "ST2825"` | 38      | 0.1MB    |

  ST is the business's largest 100km group, and ST2825 its busiest sheet in ST.

- **Container sizes:** the production image from `compose.limits.yml` (no swap, so exceeding the memory limit OOM-kills the container, as on CDP), at 1GB/0.5 vCPU, 1GB/1 vCPU, 2GB/0.5 vCPU and 2GB/1 vCPU. Node's heap limit was left at its default, which is about 55% of the container's memory: 560MiB at 1GB and 1120MiB at 2GB.
- **Timeouts:** `KITS_GATEWAY_TIMEOUT_MS` and `DAL_REQUEST_TIMEOUT_MS` were raised from compose's 3s to 600s, so the limits found are memory and CPU rather than timeouts. The [3s column](#results) shows what fits within a 3s timeout.
- **Method:** for each size and query, the script fires bursts of concurrent requests at 1, 2, 4, 8… until a burst has any failure (up to 64 for all geometries, 256 for ST and 1024 for the sheet), then bisects to within ~10%. Every burst runs against a freshly recreated container, after one warm-up request of the same query. Peak memory and CPU come from the container's cgroup.
- **Machine:** a MacBook running Docker Desktop, with the upstream mock as a single Node process on the host.

## Results

These results are with `RESTDataSource`'s request deduplication, which the geometries no longer use, and Apollo's trailing newline: see [Without request deduplication or a trailing newline](#without-request-deduplication-or-a-trailing-newline).

Response times are the average across the burst, with the slowest response in brackets. "Within 3s" is the most concurrent requests at which every response took under 3s.

| Container     | Query          | Max concurrent | 1 request | At max concurrent | Within 3s | Peak memory at max |
| ------------- | -------------- | -------------- | --------- | ----------------- | --------- | ------------------ |
| 1GB, 0.5 vCPU | All geometries | **0**¹         | crashes   | -                 | 0         | -                  |
|               | ST             | **144**²       | 0.86s     | 90s (150s)        | 2         | 1008MiB            |
|               | Sheet          | **≥ 1024**     | 18ms      | 9.8s (28s)        | 64        | 174MiB             |
| 1GB, 1 vCPU   | All geometries | **0**¹         | crashes   | -                 | 0         | -                  |
|               | ST             | **≥ 136**³     | 0.52s     | 27s (45s)         | 8         | 807MiB             |
|               | Sheet          | **≥ 1024**     | 21ms      | 3.8s (7.7s)       | 256       | 204MiB             |
| 2GB, 0.5 vCPU | All geometries | **5**¹         | 11.9s     | 51s (51s)         | 0         | 1691MiB            |
|               | ST             | **≥ 160**³     | 0.87s     | 88s (144s)        | 2         | 1223MiB            |
|               | Sheet          | **≥ 1024**     | 21ms      | 7.2s (15s)        | 128       | 247MiB             |
| 2GB, 1 vCPU   | All geometries | **5**¹         | 4.4s      | 18s (18s)         | 0         | 1629MiB            |
|               | ST             | **≥ 136**³     | 0.46s     | 23s (39s)         | 8         | 906MiB             |
|               | Sheet          | **≥ 1024**     | 22ms      | 2.8s (5.3s)       | 512       | 303MiB             |

1. Fails at the next step with `FATAL ERROR: ... JavaScript heap out of memory` (exit 134): Node's heap fills before the container's memory limit is reached. A single request needs about 750MiB more than the ~150MiB baseline, which is more than the 560MiB heap at 1GB.
2. OOM-killed by the container's memory limit (exit 137) at 152 concurrent.
3. A limit of the test setup, not the DAL. From about 140 concurrent, some of the DAL's upstream calls fail with `connect ECONNREFUSED`: macOS limits a listening socket's queue to 128 pending connections (`kern.ipc.somaxconn`), and the single-threaded mock can't accept them fast enough. The DAL stayed up, with memory to spare. The DAL's real limit is higher, roughly where memory runs out (152 at 1GB).

### CPU and memory per request

| Query          | CPU per request (0.5 vCPU / 1 vCPU) | Memory per extra concurrent request |
| -------------- | ----------------------------------- | ----------------------------------- |
| All geometries | 5.0s / 3.2s                         | ~200MiB (the first needs ~750MiB)   |
| ST             | 0.45s / 0.29s                       | ~5MiB                               |
| Sheet          | ~8ms / ~6ms                         | negligible                          |

The cost is roughly proportional to the response size: about 0.06s of CPU (at 1 vCPU) per MB of response. Under load, requests queue for CPU, so response time grows roughly linearly with concurrency: at 0.5 vCPU the DAL serves about one ST response a second, or one whole-business response every 10s, however many arrive at once.

## Findings

- **All geometries for a large business doesn't work at 1GB.** A single request crashes the DAL (heap out of memory), at 0.5 or 1 vCPU, and it takes every other in-flight request with it. At 2GB it fits, but only 5 at a time, and a single request takes 4–12s, well over a 3s timeout.
- **More memory only raises the point of failure; CPU sets response times.** Going from 1GB to 2GB barely changes response times, whereas 1 vCPU is 2–3× faster than 0.5 vCPU under load.
- **Memory isn't the practical limit for a 100km group.** ST would reach ~150 concurrent before running out of memory at 1GB, but responses are already over a minute by then. Within a 3s timeout, only 2 (0.5 vCPU) or 8 (1 vCPU) concurrent ST requests succeed.
- **Sheet ids scale comfortably.** Memory hardly moves even at 1024 concurrent, and at 1 vCPU all responses stay under 3s up to 256–512 concurrent.
- Node's default heap (~55% of container memory) is the first limit for large responses. Raising it with `--max-old-space-size` lets a single whole-business request succeed at 1GB, but the container is then OOM-killed at 3 concurrent.

## Without request deduplication or a trailing newline

Two changes to the GraphQL path, measured one after the other:

- **No request deduplication.** `RESTDataSource` deduplicates identical upstream calls within a request, and to do that it deep-clones (lodash `cloneDeep`) the parsed body of every response it returns, even when nothing shares it. The geometries were moved to their own data source, `RuralPaymentsLandGeometries`, which doesn't deduplicate, so their responses are no longer cloned. The other Rural Payments data sources still deduplicate.
- **No trailing newline.** Apollo Server's default `stringifyResult` is `JSON.stringify(value) + '\n'`, and appending to a 49MB string makes V8 copy the whole string when the response is written out. The DAL now passes `stringifyResult: (value) => JSON.stringify(value)`.

All geometries through GraphQL at 2GB/0.5 vCPU, rerun on 2026-12-08 with the same method:

|                      | Before                             | Without deduplication           | And without the trailing newline  |
| -------------------- | ---------------------------------- | ------------------------------- | --------------------------------- |
| Max concurrent       | 5                                  | **7–8**¹                        | **8**                             |
| Next step fails with | Node heap out of memory (exit 134) | Container OOM-killed (exit 137) | Container OOM-killed (exit 137)   |
| 1 request            | 11.9s, 899MiB peak, 5.7s CPU       | **3.9s, 645MiB peak, 1.7s CPU** | **3.9s, ~600MiB² peak, 1.7s CPU** |
| 2 concurrent         | 20.8s, 1134MiB                     | 6.5s, 839MiB                    | 7.4s, 850MiB                      |
| 4 concurrent         | 41.4s, 1503MiB                     | 15.2s, 1369MiB                  | 14.3s, 1313MiB                    |
| At max concurrent    | 5: 51s, 1691MiB                    | 8: 28s, 1986MiB                 | 8: 28s, 2039MiB                   |

1. 8 concurrent passed at 1986MiB, right at the 2GB limit, while an earlier run with the same change was OOM-killed at 8 and passed at 7.
2. 602MiB in the load test, and 593–601MiB in three repeat runs, against 645MiB in two runs with the newline.

- **The clone was two-thirds of the CPU:** about 3.8s of each request's 5.7s at 0.5 vCPU, so a single request is now 3× faster.
- **It also used ~250MiB per request.** Without it, the limit is the container's memory rather than Node's heap, and 7–8 requests fit instead of 5.
- **The trailing newline cost ~45MiB per request**, about one copy of the response, but no measurable CPU or time. Under load the difference is lost in run-to-run variation, and the limit stays at 8.
- **It's still no match for REST:** at 1GB/0.5 vCPU the REST route takes 1.9s and ~10–15MiB per request, and serves 64 at once.
- The same clone runs on every other deduplicated Rural Payments response, at a cost proportional to its size, so other large responses (e.g. land parcels and covers) may benefit too.

## REST route

`GET /business/{sbi}/land/parcel-geometries?group=&date=` returns the same geometries as the GraphQL query, but streams the upstream response body straight to the client, rather than parsing it into objects, deep-cloning it and serialising it again. It takes the same authentication headers as `/graphql`, and is only enabled where `@wip` fields are (dev and perf-test).

Run on 2026-12-08 at 1GB, with the same business and timeouts (raised to 120s). Each burst ran against a freshly restarted container after one warm-up request, at fixed levels of concurrency rather than searching for the limit, so "max concurrent" is the highest level tried and none of them failed. `API=rest node scripts/parcel-geometries-load-test.mjs` runs the full search instead.

| Container     | Query          | Max concurrent tried | 1 request | At max concurrent | Within 3s | Peak memory at max |
| ------------- | -------------- | -------------------- | --------- | ----------------- | --------- | ------------------ |
| 1GB, 0.5 vCPU | All geometries | **≥ 64**             | 1.9s      | 83s (85s)         | 1         | 542MiB             |
|               | ST             | **≥ 128**            | 0.30s     | 23s (25s)         | 8         | 429MiB             |
| 1GB, 1 vCPU   | All geometries | **≥ 64**             | 1.5s      | 45s (45s)         | 2         | 391MiB             |
|               | ST             | **≥ 128**            | 0.19s     | 7.6s (8.7s)       | 16        | 347MiB             |
| 1GB, 2 vCPU   | All geometries | **≥ 64**             | 1.5s      | 38s (38s)         | 4         | 265MiB             |
|               | ST             | **≥ 128**            | 0.17s     | 5.8s (6.7s)       | 48        | 265MiB             |

The sheet id query wasn't tested over REST: it was already well within the limits through GraphQL.

### REST compared with GraphQL

| Container     | Query          | REST         | GraphQL     |
| ------------- | -------------- | ------------ | ----------- |
| 1GB, 0.5 vCPU | All geometries | 1.9s, 154MiB | crashes     |
|               | ST, 1 request  | 0.30s        | 0.86s       |
|               | ST, 128        | 23s, 429MiB  | 72s, 865MiB |
| 1GB, 1 vCPU   | All geometries | 1.5s, 153MiB | crashes     |
|               | ST, 1 request  | 0.19s        | 0.52s       |
|               | ST, 128        | 7.6s, 347MiB | 23s, 789MiB |

| Query          | CPU per request, REST (0.5 / 1 / 2 vCPU) | CPU per request, GraphQL (0.5 / 1 vCPU)           |
| -------------- | ---------------------------------------- | ------------------------------------------------- |
| All geometries | ~0.6s / ~0.5s / ~0.65s                   | 5.0s / 3.2s (2GB; 1.7s / - without deduplication) |
| ST             | ~0.10s / ~0.07s / ~0.08s                 | 0.45s / 0.29s                                     |

GraphQL wasn't tested at 2 vCPU.

### REST findings

- **All geometries works at 1GB.** A single request adds only ~10–15MiB to the DAL's idle ~125MiB, and 64 concurrent requests all succeed at under 550MiB. Through GraphQL, one request crashes the DAL. (The "1 request" peaks above, ~150MiB, are no higher than the DAL's own start-up peak, so they hide such a small increase: the ~10–15MiB comes from sampling the container's memory every 100ms during a request.)
- **Memory stays low even for slow clients.** With the client reading at 5MB/s (9s for the whole response) the container peaked at 140MiB, and at 1MB/s (47s) at 146MiB. When the client reads slowly, backpressure stops the DAL reading from upstream, so the response never builds up in memory. That 47s response only completed because the timeouts were raised: with a 3s `KITS_GATEWAY_TIMEOUT_MS` it would have been cut off.
- **Memory grows slowly with concurrency:** about 4–6MiB per extra whole-business request, and about 2MiB per extra ST request. Each in-flight request holds only a few chunks of the stream at a time, not the whole response; most of the increase under load is chunks already sent but not yet garbage-collected.
- **CPU per request is 4–8× lower than GraphQL**, but it isn't zero: about 0.5s for a whole business, which is probably spent moving 49MB of stream chunks through undici and Hapi (not profiled). Under load, requests still queue for CPU, so response time grows linearly with concurrency.
- **1 vCPU is about twice as fast as 0.5 vCPU under load, but 2 vCPU is only 15–25% faster than 1.** Node runs the DAL's JavaScript on one thread, so a second core only helps with work off that thread, such as garbage collection and network I/O: 64 concurrent whole-business requests used about 1.1 cores on average. Within 3s, the DAL serves 1, 2 or 4 whole-business requests at a time (0.5, 1 or 2 vCPU), and 8, 16 or 48 ST requests. To use more cores, run more instances rather than larger ones.
- The upstream call's timeout (`KITS_GATEWAY_TIMEOUT_MS`) now covers streaming the whole body, so a slow client or a slow upstream could have a large response cut off part-way through.

## Caveats

- The upstream mock responds in a fraction of a second. Real upstream responses for a 50MB payload are slower, which spreads requests out but holds memory for longer.
- One 2GB/0.5 vCPU ST burst (176 concurrent) was invalidated by the Mac sleeping mid-run and is ignored above. The 192-concurrent burst either side of it failed with the same mock connection limit (footnote 3).
- The DAL's real ST limit at 1 vCPU, and at 2GB, wasn't reached because of the mock connection limit. To find it, raise `kern.ipc.somaxconn` (e.g. `sudo sysctl kern.ipc.somaxconn=1024`) and rerun with `CONFIGS=1g-1cpu,2g-0.5cpu,2g-1cpu QUERIES=group-ST`.

## Running the test

Start the upstream mock on port 3001 (in `fcp-dal-upstream-services-mock`):

```sh
PORT=3001 NODE_ENV=production node --use-strict .
```

Then, from the root of this repo:

```sh
node scripts/parcel-geometries-load-test.mjs [outputDir]
```

Set `API=rest` to test the REST route instead of the GraphQL query.

It builds the `compose.limits.yml` image, then writes every burst to `bursts.jsonl` and the table of results to `summary.md` and `summary.json` in the output directory, along with the DAL's logs from any failed burst. `API`, `CONFIGS`, `QUERIES`, `SBI`, `TIMEOUT_MS`, `SHEET_CAP` and `NO_BUILD` narrow or change the run: see the comment at the top of the script. A full run takes about an hour; keep the machine awake (e.g. `caffeinate -i`) while it runs.
