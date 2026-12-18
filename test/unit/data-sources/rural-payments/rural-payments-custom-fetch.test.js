import tls from 'tls'
import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'

const mocks = vi.hoisted(() => {
  const EnvHttpProxyAgent = vi.fn(function (opts) {
    EnvHttpProxyAgent.mockConstructorArgs = opts
    return { isMockAgent: true }
  })
  return { fetch11: vi.fn(), EnvHttpProxyAgent }
})

// Ensure undici's fetch and EnvHttpProxyAgent are mocked so calls can be inspected in tests.
vi.mock('undici', async () => {
  const actual = await vi.importActual('undici')
  return {
    ...actual,
    EnvHttpProxyAgent: mocks.EnvHttpProxyAgent,
    fetch: (...args) => mocks.fetch11(...args)
  }
})

const { EnvHttpProxyAgent } = await vi.importMock('undici')

import { config } from '../../../../app/config.js'
import { withUpstreamAuth } from '../../../test-helpers/rural-payments.js'

const fakeCert = 'KITS_CONNECTION_CERT'
const fakeKey = 'KITS_CONNECTION_KEY'
const b64fakeCert = Buffer.from(fakeCert).toString('base64')
const b64fakeKey = Buffer.from(fakeKey).toString('base64')

const timeout = 1500

const fakeInternalURL = 'https://rp_kits_gateway_internal_url/v1/'
const fakeExternalURL = 'https://rp_kits_gateway_external_url/v1/'

describe('RuralPayments Custom Fetch', () => {
  let configMockPath
  beforeEach(async () => {
    // A fresh RuralPayments module still shares gateway-dispatcher.js unless the module cache is
    // reset first; clear that dispatcher's cache before each test.
    // Imported dynamically (rather than statically at the top of the file) so it resolves through
    // the mocked `undici` the same way RuralPayments.js's own import of it does.
    vi.resetModules()
    vi.doMock('../../../../app/config.js', () => ({ config }))
    const { resetGatewayDispatchers } =
      await import('../../../../app/data-sources/rural-payments/gateway-dispatcher.js')
    resetGatewayDispatchers()

    configMockPath = {
      'kits.gatewayTimeoutMs': timeout,
      'kits.internal.connectionCert': b64fakeCert,
      'kits.internal.connectionKey': b64fakeKey,
      'kits.internal.gatewayUrl': fakeInternalURL,
      'kits.disableMTLS': false,
      'kits.external.connectionCert': b64fakeCert,
      'kits.external.connectionKey': b64fakeKey,
      'kits.external.gatewayUrl': fakeExternalURL
    }
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
    )

    // ensure decoded MTLS objects are present on the config for constructor to pick up
    config.internalMTLS = { key: fakeKey, cert: fakeCert }
    config.externalMTLS = { key: fakeKey, cert: fakeCert }

    vi.spyOn(global, 'fetch').mockImplementation((...args) => args)
    // EnvHttpProxyAgent is mocked at module-level (see vi.mock above) so constructor args will be
    // available on EnvHttpProxyAgent.mockConstructorArgs.
    vi.spyOn(tls, 'createSecureContext').mockImplementation((...args) => args)
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue([timeout])
  })

  async function importRuralPayments () {
    vi.resetModules()
    vi.doMock('../../../../app/config.js', () => ({ config }))
    return import('../../../../app/data-sources/rural-payments/RuralPayments.js')
  }

  afterEach(() => {
    delete config.internalMTLS
    delete config.externalMTLS
    vi.restoreAllMocks()
  })

  test('should initialise; fetch has Internal mTLS, gateway, & timeout', async () => {
    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { email: 'test@test.test' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    expect(rp.request).toBe(request)
    expect(rp.isExternalRoute()).toBe(false)
    expect(rp.baseURL).toBe(fakeInternalURL)
    const requestTls = {
      host: 'rp_kits_gateway_internal_url',
      port: '',
      servername: 'rp_kits_gateway_internal_url',
      secureContext: [{ key: fakeKey, cert: fakeCert }]
    }

    // check that the fetch works as expected with mTLS and timeout and that the EnvHttpProxyAgent
    // constructor gets the decoded credentials when the fetch is invoked
    mocks.fetch11.mockImplementationOnce(() => 'data')
    expect(
      rp.httpCache.httpFetch(`${fakeInternalURL}example-path`, {
        method: 'GET',
        headers: {}
      })
    ).toBe('data')
    expect(EnvHttpProxyAgent.mockConstructorArgs).toEqual({ requestTls })

    expect(mocks.fetch11.mock.calls.length).toBe(1)
    const callArgs = mocks.fetch11.mock.calls[0]
    expect(callArgs[0]).toBe(`${fakeInternalURL}example-path`)
    expect(callArgs[1]).toMatchObject({
      method: 'GET',
      headers: {},
      signal: [timeout]
    })
    expect(callArgs[1].dispatcher).toBeDefined()
  })

  test('defaults options to {} when httpFetch is called without options (mTLS)', async () => {
    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { email: 'test@test.test' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    mocks.fetch11.mockImplementationOnce(() => 'data')
    expect(rp.httpCache.httpFetch(`${fakeInternalURL}example-path`)).toBe('data')

    const callArgs = mocks.fetch11.mock.calls[0]
    expect(callArgs[0]).toBe(`${fakeInternalURL}example-path`)
    expect(callArgs[1]).toMatchObject({ signal: [timeout] })
    expect(callArgs[1].dispatcher).toBeDefined()
  })

  test('should initialise; fetch has External mTLS, gateway, & timeout', async () => {
    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { 'x-forwarded-authorization': 'token123' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    expect(rp.request).toBe(request)
    expect(rp.isExternalRoute()).toBe(true)
    expect(rp.baseURL).toBe(fakeExternalURL)
    const requestTls = {
      host: 'rp_kits_gateway_external_url',
      port: '',
      servername: 'rp_kits_gateway_external_url',
      secureContext: [{ key: fakeKey, cert: fakeCert }]
    }
    expect(EnvHttpProxyAgent.mockConstructorArgs).toEqual({ requestTls })

    // check that the fetch works as expected with mTLS and timeout
    mocks.fetch11.mockImplementationOnce(() => 'data')
    expect(
      rp.httpCache.httpFetch(`${fakeExternalURL}example-path`, {
        method: 'GET',
        headers: {}
      })
    ).toBe('data')

    expect(mocks.fetch11.mock.calls.length).toBe(1)
    const callArgs = mocks.fetch11.mock.calls[0]
    expect(callArgs[0]).toBe(`${fakeExternalURL}example-path`)
    expect(callArgs[1]).toMatchObject({
      method: 'GET',
      headers: {},
      signal: [timeout]
    })
    expect(callArgs[1].dispatcher).toBeDefined()
  })

  test('should initialise; fetch has internal URL, a timeout, but no mTLS', async () => {
    configMockPath['kits.disableMTLS'] = true

    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { email: 'test@test.test' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    expect(rp.request).toBe(request)
    expect(rp.isExternalRoute()).toBe(false)
    expect(rp.baseURL).toBe(fakeInternalURL)

    // check that the fetch works as expected with timeout, but without mTLS
    fetch.mockImplementationOnce(() => 'data')
    expect(
      rp.httpCache.httpFetch(`${fakeInternalURL}example-path`, {
        method: 'GET',
        headers: {}
      })
    ).toBe('data')
    expect(fetch).toHaveBeenCalledWith(`${fakeInternalURL}example-path`, {
      method: 'GET',
      headers: {},
      signal: [timeout]
    })
  })

  test('defaults options to {} when httpFetch is called without options (no mTLS)', async () => {
    configMockPath['kits.disableMTLS'] = true

    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { email: 'test@test.test' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    fetch.mockImplementationOnce(() => 'data')
    expect(rp.httpCache.httpFetch(`${fakeInternalURL}example-path`)).toBe('data')
    expect(fetch).toHaveBeenCalledWith(`${fakeInternalURL}example-path`, {
      signal: [timeout]
    })
  })

  test('should initialise; fetch has external URL, a timeout, but no mTLS', async () => {
    configMockPath['kits.disableMTLS'] = true

    const { RuralPayments } = await importRuralPayments()
    const request = { headers: { 'x-forwarded-authorization': 'token123' } }
    const rp = new RuralPayments(
      config,
      withUpstreamAuth({
        request
      })
    )

    expect(rp.request).toBe(request)
    expect(rp.isExternalRoute()).toBe(true)
    expect(rp.baseURL).toBe(fakeExternalURL)

    // check that the fetch works as expected with timeout, but without mTLS
    fetch.mockImplementationOnce(() => 'data')
    expect(
      rp.httpCache.httpFetch(`${fakeExternalURL}example-path`, {
        method: 'GET',
        headers: {}
      })
    ).toBe('data')
    expect(fetch).toHaveBeenCalledWith(`${fakeExternalURL}example-path`, {
      method: 'GET',
      headers: {},
      signal: [timeout]
    })
  })
})
