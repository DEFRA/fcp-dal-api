import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mockLogger = {
  logger: {
    error: vi.fn(),
    info: vi.fn()
  }
}

const mockRunHealthChecks = vi.fn()
const mockRegisterConnectTiming = vi.fn()
const mockRegisterRequestTiming = vi.fn()

vi.doMock('../../../app/logger/logger.js', () => mockLogger)
vi.doMock('../../../app/utils/health/index.js', () => ({
  runHealthChecks: mockRunHealthChecks
}))
vi.doMock('../../../app/instrumentation/undiciConnectTiming.js', () => ({
  registerConnectTiming: mockRegisterConnectTiming
}))
vi.doMock('../../../app/instrumentation/undiciRequestTiming.js', () => ({
  registerRequestTiming: mockRegisterRequestTiming
}))

describe('App initialization - undici timing registration gate', () => {
  // index.js runs on import, so each test needs a fresh module graph to evaluate the gate again
  const startApp = async (connectTimingEnabled) => {
    vi.resetModules()
    const { apolloServer } = await import('../../../app/graphql/server.js')
    const { server } = await import('../../../app/server.js')
    const { config } = await import('../../../app/config.js')

    vi.spyOn(apolloServer, 'start').mockResolvedValue()
    vi.spyOn(server, 'register').mockResolvedValue()
    vi.spyOn(server, 'start').mockResolvedValue()
    server.info = { uri: 'http://localhost:3000' }

    const originalConfigGet = config.get.bind(config)
    vi.spyOn(config, 'get').mockImplementation((key) =>
      key === 'kits.connectTimingEnabled' ? connectTimingEnabled : originalConfigGet(key)
    )

    await import('../../../app/index.js')
    expect(server.start).toHaveBeenCalled()
  }

  beforeEach(() => {
    mockRunHealthChecks.mockResolvedValue()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('registers connect and request timing when the flag is enabled', async () => {
    await startApp(true)

    expect(mockRegisterConnectTiming).toHaveBeenCalledTimes(1)
    expect(mockRegisterRequestTiming).toHaveBeenCalledTimes(1)
  })

  it('registers neither when the flag is disabled', async () => {
    await startApp(false)

    expect(mockRegisterConnectTiming).not.toHaveBeenCalled()
    expect(mockRegisterRequestTiming).not.toHaveBeenCalled()
  })
})
