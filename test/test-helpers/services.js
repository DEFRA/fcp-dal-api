import { createServices } from '../../app/services/index.js'

// Adds the services that buildContext would create to a resolver test's context, bound to the
// context's own (mock) data sources and Defra ID context
export const withServices = (context) => ({
  ...context,
  services: createServices({
    dataSources: context.dataSources,
    defraIdContext: context.defraIdContext
  })
})
