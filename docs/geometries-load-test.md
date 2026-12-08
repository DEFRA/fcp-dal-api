# Parcel geometries load test

Load test of the experimental `business.land.parcelGeometries` query (see [geometries.md](geometries.md)), to see how many concurrent requests the DAL can serve, and how quickly, at different container sizes.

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

It builds the `compose.limits.yml` image, then writes every burst to `bursts.jsonl` and the table of results to `summary.md` and `summary.json` in the output directory, along with the DAL's logs from any failed burst. `CONFIGS`, `QUERIES`, `SBI`, `TIMEOUT_MS`, `SHEET_CAP` and `NO_BUILD` narrow or change the run: see the comment at the top of the script. A full run takes about an hour; keep the machine awake (e.g. `caffeinate -i`) while it runs.
