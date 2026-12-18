import diagnosticsChannel from 'node:diagnostics_channel'
import { performance } from 'node:perf_hooks'
import { util } from 'undici'
import { config as appConfig } from '../config.js'
import { logger } from '../logger/logger.js'
import { RURALPAYMENTS_REQUEST_TIMING_001 } from '../logger/codes.js'
import { maskUrlPII } from '../logger/winstonFormatters.js'
import { gatewayNamesByOrigin } from './kitsGateways.js'

// Unlike the connect events (which only carry a content-alike connectParams, rebuilt fresh per
// publish), undici passes the SAME request object through every event for one attempt - so timing
// state can be stashed directly against it, with no need for the AsyncLocalStorage correlation
// undiciConnectTiming.js relies on.
const timings = new WeakMap()

// Set once, in registerRequestTiming, from the same config the KITS gateways themselves are built
// from (see gateway-dispatcher.js) - not read per-event.
let gatewayNames = new Map()

const round = (ms) => Math.round(ms * 100) / 100

// Each request moves through three phases, in order:
// - queue:    created, but not yet written to a socket. Includes waiting for a connection, and so
//             any new proxy tunnel and TLS handshake
// - wait:     written to the socket, waiting for response headers. Covers the network, the proxy,
//             the gateway and whatever sits behind it
// - download: headers received, waiting for the rest of the response. Doesn't include the
//             JSON.parse that happens later, in our own parseBody
function startPhase(timing, phase) {
  endPhase(timing)
  timing.phase = phase
}

function endPhase(timing) {
  const now = performance.now()
  timing.durations.push(`${timing.phase}Ms=${round(now - timing.phaseStart)}`)
  timing.phaseStart = now
}

export function onRequestCreate({ request }) {
  const gateway = gatewayNames.get(request.origin)
  // CONNECT requests open the proxy tunnel, which undiciConnectTiming.js reports on
  if (!gateway || request.method === 'CONNECT') {
    return
  }
  const start = performance.now()
  timings.set(request, { gateway, start, phase: 'queue', phaseStart: start, durations: [] })
}

export function onSendHeaders({ request }) {
  const timing = timings.get(request)
  if (timing) {
    startPhase(timing, 'wait')
  }
}

// Shows whether the gateway asked for the connection to be closed, or limited how long it can be
// idle for, either of which stops it being reused whatever kits.keepAliveTimeoutMs is set to.
// undici publishes the raw headers, as a flat list of name and value buffers.
function formatConnectionHeaders(rawHeaders) {
  const { connection = 'none', 'keep-alive': keepAlive = 'none' } = util.parseHeaders(rawHeaders)
  return `connection=${connection}, keepAlive=${keepAlive}`
}

export function onRequestHeaders({ request, response }) {
  const timing = timings.get(request)
  if (timing) {
    timing.status = response.statusCode
    timing.connectionHeaders = formatConnectionHeaders(response.headers)
    startPhase(timing, 'download')
  }
}

// Stops tracking the request, so that a later event can't report on it again.
function finish(request) {
  const timing = timings.get(request)
  if (!timing) {
    return null
  }
  timings.delete(request)
  endPhase(timing)
  return {
    ...timing,
    // phaseStart is when the last phase ended
    requestTimeMs: timing.phaseStart - timing.start
  }
}

// The phases are carried in the message, as the CDP log schema translator drops arbitrary metadata
// fields. The total is logged as requestTimeMs because that is the field name which
// winstonFormatters.js's cdpSchemaTranslator uses to populate http.response.response_time and
// event.duration.
// The path is masked here because the translator only masks long numbers in messages, and some
// paths contain an email address or a short ID.
export function onRequestTrailers({ request }) {
  const timing = finish(request)
  if (!timing) {
    return
  }
  const { gateway, status, connectionHeaders, durations, requestTimeMs } = timing

  logger.info(
    `#instrumentation - undici - KITS ${gateway} gateway request completed (path=${maskUrlPII(request.path)}, status=${status}, ${durations.join(', ')}, ${connectionHeaders})`,
    { type: 'http', code: RURALPAYMENTS_REQUEST_TIMING_001, requestTimeMs }
  )
}

// Includes requests aborted by the gateway timeout. The last duration is for the phase that the
// request failed in, up to the point of failure.
// Note that undici only reports a request aborted in the queue phase once its connection attempt
// finishes, which can be long after the caller gave up. undiciConnectTiming.js warns about
// connections that are still pending, to cover that gap.
export function onRequestError({ request, error }) {
  const timing = finish(request)
  if (!timing) {
    return
  }
  const { gateway, phase, durations, requestTimeMs } = timing

  logger.warn(
    `#instrumentation - undici - KITS ${gateway} gateway request failed (path=${maskUrlPII(request.path)}, phase=${phase}, ${durations.join(', ')})`,
    {
      type: 'http',
      code: RURALPAYMENTS_REQUEST_TIMING_001,
      requestTimeMs,
      error: { message: error?.message, name: error?.name }
    }
  )
}

const subscriptions = {
  'undici:request:create': onRequestCreate,
  'undici:client:sendHeaders': onSendHeaders,
  'undici:request:headers': onRequestHeaders,
  'undici:request:trailers': onRequestTrailers,
  'undici:request:error': onRequestError
}

let subscribed = false

export function registerRequestTiming() {
  if (subscribed || !appConfig.get('kits.connectTimingEnabled')) {
    logger.info(
      `Not registering for request diagnostics: subs ${subscribed}, enabled ${appConfig.get('kits.connectTimingEnabled')}`
    )
    return
  }
  gatewayNames = gatewayNamesByOrigin(({ origin }) => origin)
  for (const [channel, handler] of Object.entries(subscriptions)) {
    diagnosticsChannel.subscribe(channel, handler)
  }
  subscribed = true
}

// Exported for test isolation only - diagnostics_channel's channel registry is a process-wide
// singleton keyed by name, so tests need a real way to unhook between cases.
export function unregisterRequestTiming() {
  if (!subscribed) {
    return
  }
  for (const [channel, handler] of Object.entries(subscriptions)) {
    diagnosticsChannel.unsubscribe(channel, handler)
  }
  subscribed = false
}
