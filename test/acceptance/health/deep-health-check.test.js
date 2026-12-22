import { describe, expect, test } from 'vitest'

const targetURL = process.env.TARGET_URL ?? 'http://localhost:3000/graphql'
const healthURL = new URL('/health', targetURL)
const deepHealthURL = new URL('/health?deep=true', targetURL)

const passed = (name, extra = {}) => ({
  name,
  status: 'pass',
  ...extra,
  latencyMs: expect.any(Number)
})

// The probes come from test/acceptance/compose.yml, so this only runs where that config is used.
// Set DEEP_HEALTH_CHECK_EXPECTED=true to run it against a local DAL with the same probes.
describe.runIf(process.env.DEEP_HEALTH_CHECK_EXPECTED === 'true')('deep health check', () => {
  test('runs every probe and fails when one of them fails', async () => {
    const response = await fetch(deepHealthURL)

    expect(response.status).toBe(503)
    expect(await response.json()).toEqual({
      status: 'fail',
      cached: false,
      checkedAt: expect.any(String),
      nextAllowedAt: expect.any(String),
      probes: [
        passed('mongo'),
        passed('jwks'),
        passed('defra-id'),
        passed('rp-internal'),
        passed('rp-external'),
        passed('hitachi'),
        passed('rp-country-codes', { httpStatus: 200 }),
        passed('rp-update-person-invalid', { httpStatus: 415 }),
        {
          name: 'rp-missing-route',
          status: 'fail',
          reason: 'unexpected-status',
          httpStatus: 404,
          latencyMs: expect.any(Number)
        }
      ]
    })
  })

  test('returns the last result, without running the probes again, inside the interval', async () => {
    const response = await fetch(deepHealthURL)
    const body = await response.json()

    expect(response.status).toBe(503)
    expect(body.cached).toBe(true)
  })

  test('does not return upstream URLs or error messages', async () => {
    const body = await (await fetch(deepHealthURL)).text()

    expect(body).not.toMatch(/upstream-mock|https?:\/\/|extapi|error/i)
  })

  test('leaves the plain health check unchanged', async () => {
    const response = await fetch(healthURL)

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('ok')
  })
})
