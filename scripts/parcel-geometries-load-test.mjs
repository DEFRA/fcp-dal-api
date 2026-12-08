#!/usr/bin/env node
// Load test for the experimental `business.land.parcelGeometries` GraphQL query, or the
// equivalent REST route, GET /business/{sbi}/land/parcel-geometries.
//
// For each container size (memory/CPU) and each query size (all geometries, a 100km group, a single
// sheet id), finds the largest number of concurrent requests the DAL serves without a failure, and
// records response times, peak container memory and CPU use.
//
// Every burst runs against a freshly recreated container (after one warm-up request of the same
// query), so one burst's garbage, or a crash, doesn't affect the next.
//
// Prerequisites:
//   - the upstream mock running on :3001, e.g. in fcp-dal-upstream-services-mock:
//       PORT=3001 NODE_ENV=production node --use-strict .
//   - Docker Compose v2.24.4+ (compose.limits.yml uses `!override`)
//
// Usage (from the repo root):
//   node scripts/parcel-geometries-load-test.mjs [outputDir]
//
// Env:
//   API         graphql (default) or rest
//   SBI         business to query (default 830000000, the mock's ~50MB "Large Geometries Holdings")
//   CONFIGS     comma-separated config names to run (default all), e.g. "1g-0.5cpu,2g-1cpu"
//   QUERIES     comma-separated query names to run (default all), e.g. "all,group-ST"
//   TIMEOUT_MS  KITS_GATEWAY_TIMEOUT_MS and DAL_REQUEST_TIMEOUT_MS in the container (default
//               600000), up from compose.yml's 3000 so the limit found is memory/CPU, not timeouts
//   SHEET_CAP   highest concurrency tried for the sheet id query (default 1024)
//   NO_BUILD    set to skip rebuilding the image

import { execSync } from 'node:child_process'
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import http from 'node:http'
import { join, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const API = process.env.API ?? 'graphql'
const SBI = process.env.SBI ?? '830000000'
const TIMEOUT_MS = Number(process.env.TIMEOUT_MS ?? 600000)
const PROJECT = 'fcp-dal-api-limits'
const CONTAINER = `${PROJECT}-fcp-dal-api-1`
const PORT = 3010

const ALL_CONFIGS = [
  { name: '1g-0.5cpu', mem: '1g', cpus: 0.5 },
  { name: '1g-1cpu', mem: '1g', cpus: 1 },
  { name: '2g-0.5cpu', mem: '2g', cpus: 0.5 },
  { name: '2g-1cpu', mem: '2g', cpus: 1 }
]
// cap: the highest concurrency tried; a query that never fails is reported as ">= cap"
const ALL_QUERIES = [
  { name: 'all', group: null, cap: 64 },
  { name: 'group-ST', group: 'ST', cap: 256 },
  { name: 'sheet-ST2825', group: 'ST2825', cap: Number(process.env.SHEET_CAP ?? 1024) }
]
const pick = (all, env) => (env ? all.filter(({ name }) => env.split(',').includes(name)) : all)
const CONFIGS = pick(ALL_CONFIGS, process.env.CONFIGS)
const QUERIES = pick(ALL_QUERIES, process.env.QUERIES)

const outDir = resolve(
  process.argv[2] ?? `load-test-results-${new Date().toISOString().slice(0, 16)}`
)
mkdirSync(outDir, { recursive: true })
const resultsFile = join(outDir, 'bursts.jsonl')
const log = (...args) => console.log(new Date().toISOString().slice(11, 19), ...args)
const sh = (cmd) => execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()

// ---- container control ----

function compose(config, args) {
  const override = join(outDir, `compose.${config.name}.yml`)
  writeFileSync(
    override,
    `services:
  fcp-dal-api:
    cpus: ${config.cpus}
    mem_limit: ${config.mem}
    memswap_limit: ${config.mem}
    environment:
      KITS_GATEWAY_TIMEOUT_MS: ${TIMEOUT_MS}
      DAL_REQUEST_TIMEOUT_MS: ${TIMEOUT_MS}
`
  )
  return sh(
    `docker compose -p ${PROJECT} -f compose.yml -f compose.limits.yml -f ${override} ${args}`
  )
}

const cgroup = (file) => sh(`docker exec ${CONTAINER} cat /sys/fs/cgroup/${file}`)
const cpuUsageUs = () => Number(cgroup('cpu.stat').match(/usage_usec (\d+)/)[1])
const containerState = () =>
  sh(
    `docker inspect -f '{{.State.Status}} oomKilled={{.State.OOMKilled}} exitCode={{.State.ExitCode}}' ${CONTAINER}`
  )

async function waitHealthy() {
  for (let i = 0; i < 120; i++) {
    const ok = await new Promise((done) =>
      http
        .get(`http://localhost:${PORT}/health`, (res) => {
          res.resume()
          done(res.statusCode === 200)
        })
        .on('error', () => done(false))
    )
    if (ok) return
    await sleep(500)
  }
  throw new Error('DAL did not become healthy')
}

async function freshContainer(config) {
  compose(config, 'up -d --force-recreate --no-deps fcp-dal-api')
  await waitHealthy()
}

// ---- requests ----

function requestFor(group) {
  if (API === 'rest') {
    const search = group ? `?group=${group}` : ''
    return { path: `/business/${SBI}/land/parcel-geometries${search}`, method: 'GET', headers: {} }
  }
  const args = group ? `(group: "${group}")` : ''
  const body = JSON.stringify({
    query: `{ business(sbi: "${SBI}") { land { parcelGeometries${args} } } }`
  })
  return {
    path: '/graphql',
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) },
    body
  }
}

function query(group) {
  const { path, method, headers, body } = requestFor(group)
  const start = performance.now()
  return new Promise((done) => {
    const req = http.request(
      {
        host: 'localhost',
        port: PORT,
        path,
        method,
        agent: false, // a connection per request, so the client doesn't queue them
        headers: { ...headers, email: 'test@example.com' }
      },
      (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString()
          const ok =
            res.statusCode === 200 &&
            // REST passes the upstream body through (some upstreams omit the FeatureCollection's
            // type), so it has no GraphQL errors to check for
            (API === 'rest'
              ? text.startsWith('{') && text.includes('"features"')
              : text.includes('FeatureCollection') && !text.includes('"errors"'))
          done({
            ok,
            ms: performance.now() - start,
            bytes: text.length,
            error: ok ? undefined : text.slice(0, 200)
          })
        })
        res.on('error', (e) =>
          done({ ok: false, ms: performance.now() - start, error: e.code ?? e.message })
        )
      }
    )
    req.on('error', (e) =>
      done({ ok: false, ms: performance.now() - start, error: e.code ?? e.message })
    )
    req.end(body)
  })
}

async function burst(config, q, n) {
  await freshContainer(config)
  const warmup = await query(q.group)
  if (!warmup.ok) {
    // a single request fails, so this concurrency can't pass either
    const record = {
      api: API,
      config: config.name,
      query: q.name,
      concurrency: n,
      ok: 0,
      passed: false,
      warmupFailed: true,
      containerState: containerState(),
      errors: [warmup.error]
    }
    appendFileSync(resultsFile, JSON.stringify(record) + '\n')
    log(`${config.name} ${q.name} x${n}: warm-up failed, ${record.containerState}, ${warmup.error}`)
    return record
  }
  await sleep(2000)

  const cpuBefore = cpuUsageUs()
  const start = performance.now()
  const results = await Promise.all(Array.from({ length: n }, () => query(q.group)))
  const wallMs = performance.now() - start

  const state = containerState()
  const running = state.startsWith('running')
  const times = results.map((r) => r.ms).sort((a, b) => a - b)
  const okTimes = results.filter((r) => r.ok).map((r) => r.ms)
  const record = {
    api: API,
    config: config.name,
    query: q.name,
    concurrency: n,
    ok: okTimes.length,
    passed: okTimes.length === n && running,
    avgMs: Math.round(okTimes.reduce((a, b) => a + b, 0) / (okTimes.length || 1)),
    p50Ms: Math.round(times[Math.floor(n / 2)]),
    maxMs: Math.round(times.at(-1)),
    wallMs: Math.round(wallMs),
    responseBytes: results.find((r) => r.ok)?.bytes,
    peakMemMiB: running ? Math.round(Number(cgroup('memory.peak')) / 2 ** 20) : null,
    cpuMsPerRequest: running ? Math.round((cpuUsageUs() - cpuBefore) / 1000 / n) : null,
    containerState: state,
    errors: [...new Set(results.filter((r) => !r.ok).map((r) => r.error))]
  }
  appendFileSync(resultsFile, JSON.stringify(record) + '\n')
  if (!record.passed) {
    // keep the DAL's logs: the container is recreated before the next burst
    sh(`docker logs ${CONTAINER} > ${join(outDir, `${config.name}-${q.name}-x${n}.log`)} 2>&1`)
  }
  log(
    `${config.name} ${q.name} x${n}: ${record.ok}/${n} ok, avg ${record.avgMs}ms, max ${record.maxMs}ms,`,
    `peak ${record.peakMemMiB ?? '-'}MiB, cpu ${record.cpuMsPerRequest ?? '-'}ms/req, ${state}`,
    record.errors.length ? `errors: ${record.errors.join(' | ')}` : ''
  )
  return record
}

// Doubles the concurrency until a burst fails (or the cap passes), then bisects to within ~10%.
async function findMaxConcurrency(config, q) {
  const runs = []
  let pass = 0
  let fail = null
  for (let n = 1; n <= q.cap; n *= 2) {
    const r = await burst(config, q, n)
    runs.push(r)
    if (!r.passed) {
      fail = n
      break
    }
    pass = n
  }
  while (fail && fail - pass > Math.max(1, Math.floor(pass * 0.1))) {
    const n = Math.floor((pass + fail) / 2)
    const r = await burst(config, q, n)
    runs.push(r)
    if (r.passed) pass = n
    else fail = n
  }
  const single = runs.find((r) => r.concurrency === 1 && r.passed)
  const atMax = runs.find((r) => r.concurrency === pass && r.passed)
  const failed = runs.find((r) => r.concurrency === fail)
  return {
    api: API,
    config: config.name,
    query: q.name,
    responseMB: single ? +(single.responseBytes / 1e6).toFixed(1) : null,
    maxConcurrency: fail ? pass : `>= ${pass}`,
    avgMsAt1: single?.avgMs ?? null,
    peakMemMiBAt1: single?.peakMemMiB ?? null,
    cpuMsPerRequestAt1: single?.cpuMsPerRequest ?? null,
    avgMsAtMax: atMax?.avgMs ?? null,
    maxMsAtMax: atMax?.maxMs ?? null,
    peakMemMiBAtMax: atMax?.peakMemMiB ?? null,
    failedAt: fail,
    failure: failed ? `${failed.containerState} ${failed.errors.join(' | ')}`.trim() : null
  }
}

// ---- main ----

const summary = []
if (!process.env.NO_BUILD) {
  log('building image')
  compose(CONFIGS[0], 'build fcp-dal-api')
}
compose(CONFIGS[0], 'up -d mongodb')
for (const config of CONFIGS) {
  await freshContainer(config)
  const heapMiB =
    Number(
      sh(
        `docker exec ${CONTAINER} node -e "console.log(require('v8').getHeapStatistics().heap_size_limit)"`
      )
    ) /
    2 ** 20
  log(`config ${config.name}: node heap limit ${Math.round(heapMiB)}MiB`)
  for (const q of QUERIES) {
    const s = { ...(await findMaxConcurrency(config, q)), heapLimitMiB: Math.round(heapMiB) }
    summary.push(s)
    log('summary', JSON.stringify(s))
    writeFileSync(join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  }
}

const header =
  '| config | query | response MB | max concurrent | avg ms (1) | peak MiB (1) | cpu ms/req (1) | avg ms (max) | max ms (max) | peak MiB (max) | failure (at n) |'
const rows = summary.map(
  (s) =>
    `| ${s.config} | ${s.query} | ${s.responseMB} | ${s.maxConcurrency} | ${s.avgMsAt1} | ${s.peakMemMiBAt1} | ${s.cpuMsPerRequestAt1} | ${s.avgMsAtMax} | ${s.maxMsAtMax} | ${s.peakMemMiBAtMax} | ${s.failure ? `${s.failure} (${s.failedAt})` : '-'} |`
)
writeFileSync(
  join(outDir, 'summary.md'),
  [`API: ${API}`, '', header, header.replace(/[^|]/g, '-'), ...rows].join('\n') + '\n'
)
log(`done: ${outDir}`)
