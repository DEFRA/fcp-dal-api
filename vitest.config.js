import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    setupFiles: ['dotenv/config', './test/setup.js'],
    globalSetup: ['./test/vitest-global-setup.js'],
    mockReset: true,
    server: {
      deps: {
        inline: [
          '@apollo/server',
          '@graphql-inspector/core',
          '@graphql-tools/merge',
          '@graphql-tools/schema',
          '@graphql-tools/utils',
          'graphql',
          'graphql-scalars'
        ]
      }
    },
    coverage: {
      provider: 'v8',
      include: ['app/**/*.js'],
      reportsDirectory: 'coverage',
      reportOnFailure: true,
      reporter: ['text-summary', 'lcov', 'json-summary', 'json'],
      thresholds: {
        branches: 95,
        functions: 95,
        lines: 95,
        statements: 95
      }
    }
  }
})
