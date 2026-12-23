import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'

const playgroundRoute = { method: 'POST', path: '/graphql-playground', handler: () => null }
const getPlaygroundApolloServer = vi.fn()

vi.doMock('../../../app/utils/health/index.js', () => ({ runHealthChecks: vi.fn() }))
vi.doMock('../../../app/graphql/playground.js', () => ({
  getPlaygroundApolloServer,
  playgroundRoute
}))

describe('App initialization of the playground route', () => {
  let server

  // app/index.js initialises the app on import, so each test needs a fresh copy of the modules
  const startApp = async (graphqlDashboardEnabled) => {
    const { config } = await import('../../../app/config.js')
    config.set('graphqlDashboardEnabled', graphqlDashboardEnabled)

    const { apolloServer } = await import('../../../app/graphql/server.js')
    ;({ server } = await import('../../../app/server.js'))
    vi.spyOn(apolloServer, 'start').mockResolvedValue()
    vi.spyOn(server, 'register').mockResolvedValue()
    vi.spyOn(server, 'route').mockReturnValue()
    vi.spyOn(server, 'start').mockResolvedValue()
    server.info = { uri: 'http://localhost:3000' }

    await import('../../../app/index.js')
  }

  let originalListeners

  beforeEach(() => {
    vi.resetModules()
    originalListeners = {
      unhandledRejection: process.listeners('unhandledRejection'),
      uncaughtException: process.listeners('uncaughtException')
    }
  })

  afterEach(() => {
    // Remove only the process handlers that app/index.js added
    for (const [event, original] of Object.entries(originalListeners)) {
      process
        .listeners(event)
        .filter((listener) => !original.includes(listener))
        .forEach((listener) => process.removeListener(event, listener))
    }
    vi.restoreAllMocks()
  })

  test('does not register the route when the GraphQL dashboard is disabled', async () => {
    await startApp(false)

    expect(getPlaygroundApolloServer).not.toHaveBeenCalled()
    expect(server.route).not.toHaveBeenCalledWith(playgroundRoute)
    expect(server.start).toHaveBeenCalled()
  })

  test('builds the fallback schema, then registers the route, when the GraphQL dashboard is enabled', async () => {
    await startApp(true)

    expect(getPlaygroundApolloServer).toHaveBeenCalledExactlyOnceWith(undefined)
    expect(server.route).toHaveBeenCalledExactlyOnceWith(playgroundRoute)
    expect(getPlaygroundApolloServer).toHaveBeenCalledBefore(server.route)
    expect(server.start).toHaveBeenCalled()
  })
})
