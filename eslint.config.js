import js from '@eslint/js'
import stylistic from '@stylistic/eslint-plugin'
import graphqlPlugin from '@graphql-eslint/eslint-plugin'
import globals from 'globals'

export default [
  {
    files: ['**/*.js'],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { ...globals.node, ...globals.es2021 }
    },
    rules: {
      ...js.configs.recommended.rules,
      'no-unused-vars': [
        'error',
        {
          varsIgnorePattern: '^_',
          argsIgnorePattern: '^_'
        }
      ]
    }
  },
  {
    files: ['**/*.gql'],
    languageOptions: { parser: graphqlPlugin.parser },
    plugins: { '@graphql-eslint': graphqlPlugin },
    rules: {
      '@graphql-eslint/naming-convention': [
        'error',
        {
          types: 'PascalCase',
          FieldDefinition: 'camelCase',
          InputValueDefinition: 'camelCase',
          Argument: 'camelCase',
          DirectiveDefinition: 'camelCase',
          EnumValueDefinition: 'UPPER_CASE',
          'FieldDefinition[parent.name.value=Query]': {
            forbiddenPrefixes: ['query', 'get'],
            forbiddenSuffixes: ['Query']
          },
          'FieldDefinition[parent.name.value=Mutation]': {
            forbiddenPrefixes: ['mutation'],
            requiredPrefixes: ['create', 'update', 'delete', 'validate', 'add'],
            forbiddenSuffixes: ['Mutation', 'Create', 'Update', 'Delete', 'Validate', 'Add']
          },
          'FieldDefinition[parent.name.value=Subscription]': {
            forbiddenPrefixes: ['subscription'],
            forbiddenSuffixes: ['Subscription']
          },
          'EnumTypeDefinition,EnumTypeExtension': {
            forbiddenPrefixes: ['Enum'],
            forbiddenSuffixes: ['Enum']
          },
          'InterfaceTypeDefinition,InterfaceTypeExtension': {
            forbiddenPrefixes: ['Interface'],
            forbiddenSuffixes: ['Interface']
          },
          'UnionTypeDefinition,UnionTypeExtension': {
            forbiddenPrefixes: ['Union'],
            forbiddenSuffixes: ['Union']
          },
          'ObjectTypeDefinition,ObjectTypeExtension': {
            forbiddenPrefixes: ['Type'],
            forbiddenSuffixes: ['Type']
          }
        }
      ],
      '@graphql-eslint/input-name': [
        'error',
        { checkInputType: true, caseSensitiveInputType: false }
      ],
      '@graphql-eslint/no-typename-prefix': 'error'
    }
  },
  {
    files: ['**/*.js', '**/*.gql'],
    plugins: { '@stylistic': stylistic },
    rules: {
      // Matches prettier printWidth; prettier can't wrap comments, strings or
      // single-specifier imports
      '@stylistic/max-len': [
        'error',
        {
          code: 100,
          ignoreUrls: true,
          ignoreStrings: true,
          ignoreTemplateLiterals: true,
          ignoreRegExpLiterals: true,
          ignorePattern: String.raw`^import\s.+\sfrom\s.+;?$`
        }
      ]
    }
  }
]
