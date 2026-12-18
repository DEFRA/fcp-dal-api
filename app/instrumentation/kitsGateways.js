import { config as appConfig } from '../config.js'

/**
 * Maps the origin of each KITS gateway to its name, for labelling instrumentation logs.
 *
 * Gateways can only be told apart by origin, so if both are configured with the same one (as they
 * are in the docker compose environments) it is labelled 'internal/external'.
 *
 * @param {(url: URL) => string} originFor formats a gateway URL the way undici reports it
 * @returns {Map<string, string>} gateway name, keyed by origin
 */
export function gatewayNamesByOrigin(originFor) {
  const names = new Map()
  for (const name of ['internal', 'external']) {
    const origin = originFor(new URL(appConfig.get(`kits.${name}.gatewayUrl`)))
    names.set(origin, names.has(origin) ? `${names.get(origin)}/${name}` : name)
  }
  return names
}
