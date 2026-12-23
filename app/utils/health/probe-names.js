// Kept free of imports so the config validators can use these without a circular import.

/** Health checks that can be listed by name in `health.deep.probes` */
export const BUILT_IN_PROBE_NAMES = [
  'mongo',
  'jwks',
  'defra-id',
  'rp-internal',
  'rp-external',
  'hitachi'
]

/** The upstreams a declarative probe can call; each maps onto an existing data source */
export const PROBE_GATEWAYS = ['internal', 'external', 'hitachi']

/** DELETE is deliberately not allowed, so a probe can never remove data */
export const PROBE_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'OPTIONS']
