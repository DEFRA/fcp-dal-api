import { getDirective } from '@graphql-tools/utils'
import { isInterfaceType, isIntrospectionType, isObjectType, printSchema } from 'graphql'
import { writeFile } from 'node:fs/promises'
import { config } from '../app/config.js'
import { createRawSchema, createSchema } from '../app/graphql/schema.js'

const outputPath = process.argv[2]

if (!outputPath) {
  throw new Error('Usage: node scripts/schema-snapshot.js <output-path>')
}

if (config.get('cdp.env') !== 'prod' || config.get('auth.disabled')) {
  throw new Error('Schema snapshots must be generated with ENVIRONMENT=prod and DISABLE_AUTH=false')
}

const rawSchema = await createRawSchema()
const schema = await createSchema()
const auth = {}

for (const type of Object.values(schema.getTypeMap())) {
  if (isIntrospectionType(type) || (!isObjectType(type) && !isInterfaceType(type))) {
    continue
  }

  for (const field of Object.values(type.getFields())) {
    const directive = getDirective(rawSchema, field, 'auth')?.[0]

    auth[`${type.name}.${field.name}`] = directive
      ? {
          consumers: [...new Set(directive.consumers)].sort((a, b) => a.localeCompare(b)),
          userType: [...new Set(directive.userType ?? [])].sort((a, b) => a.localeCompare(b))
        }
      : null
  }
}

const consumerNames = Object.values(config.get('auth.entities'))
  .map(({ authName }) => authName)
  .sort((a, b) => a.localeCompare(b))
const snapshot = {
  schema: printSchema(schema),
  consumerNames,
  auth
}

await writeFile(outputPath, JSON.stringify(snapshot, null, 2) + '\n')
