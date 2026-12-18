import { afterEach, beforeEach, describe, expect, vi, test } from 'vitest'
import { config } from '../../../../../app/config.js'
import { apolloServer, enableApolloLandingPage } from '../../../../../app/graphql/server.js'

describe('GraphQL Dashboard test', () => {
  let configMockPath

  beforeEach(async () => {
    configMockPath = {}
    const originalConfig = { ...config }
    vi.spyOn(config, 'get').mockImplementation((path) =>
      configMockPath[path] === undefined ? originalConfig.get(path) : configMockPath[path]
    )
  })

  afterEach(async () => {
    vi.restoreAllMocks()
  })
  test('expects graphql dashboard to be enabled when GRAPHQL_DASHBOARD_ENABLED is set in .env.test', async () => {
    expect(apolloServer.internals.plugins.length).toBe(5)
    expect(apolloServer.internals.plugins[0].__is_disabled_plugin__).toBeUndefined()
  })

  test('enables graphql dashboard when GRAPHQL_DASHBOARD_ENABLED is enabled', async () => {
    configMockPath.graphqlDashboardEnabled = 'true'

    const response = enableApolloLandingPage()

    expect(response.__is_disabled_plugin__).toBeUndefined()
  })

  test('disables graphql dashboard when GRAPHQL_DASHBOARD_ENABLED is disabled', async () => {
    configMockPath.graphqlDashboardEnabled = false

    const response = enableApolloLandingPage()

    expect(response.__is_disabled_plugin__).toBeDefined()
    expect(response.__is_disabled_plugin__).toBe(true)
  })
})
