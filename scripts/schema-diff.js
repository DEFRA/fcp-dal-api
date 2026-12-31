/**
 * Compare the GraphQL schema consumers see in prod between a base git ref and the working tree.
 *
 * Reports breaking and dangerous changes to the published schema, plus the changes the published
 * schema can't show because its directives are stripped: @auth access and @validateVariable rules.
 *
 * With --coverage, it also lists new fields and arguments that no acceptance test touches, read
 * from the report `npm run test:acceptance:coverage` writes (schema-coverage.json).
 *
 * Usage: node scripts/schema-diff.js [base-ref] [--coverage <schema-coverage.json>]
 *        (base-ref defaults to origin/main)
 * Prints a markdown report to stdout. Exits 0 whatever it finds; it only fails if a schema can't
 * be built.
 */
import { getDirective } from '@graphql-tools/utils'
import {
  buildSchema,
  findBreakingChanges,
  findDangerousChanges,
  isEnumType,
  isInputObjectType,
  isInterfaceType,
  isObjectType,
  print,
  printSchema
} from 'graphql'
import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const MARKER = '<!-- schema-diff -->'

const scriptPath = fileURLToPath(import.meta.url)
const repoRoot = resolve(dirname(scriptPath), '..')
const NAMED_DIRECTIVES = new Set(['auth', 'validateVariable', 'wip', 'pattern'])

// --- Reading a schema --------------------------------------------------------------------------

/**
 * Map ValidationRule enum values to their regex, so `rule: SBI` and an inline `pattern: "..."`
 * compare as the same thing
 */
const ruleRegexes = (schema) => {
  const rules = schema.getType('ValidationRule')
  if (!isEnumType(rules)) return {}
  return Object.fromEntries(
    rules
      .getValues()
      .map((value) => [value.name, getDirective(schema, value, 'pattern')?.[0]?.regex])
  )
}

const describeNode = (schema, node, rules) => {
  const entry = {}

  const auth = getDirective(schema, node, 'auth')?.[0]
  if (auth) {
    entry.auth = {
      consumers: [...auth.consumers].sort(),
      userType: auth.userType ? [...auth.userType].sort() : null
    }
  }

  const validation = getDirective(schema, node, 'validateVariable')?.[0]
  if (validation) {
    entry.validation =
      validation.pattern ?? rules[validation.rule] ?? `unknown rule ${validation.rule}`
  }

  if (getDirective(schema, node, 'wip')?.[0]) {
    entry.wip = true
  }

  const other = (node.astNode?.directives ?? [])
    .filter((directive) => !NAMED_DIRECTIVES.has(directive.name.value))
    .map((directive) => print(directive))
  if (other.length) {
    entry.other = other.sort()
  }

  return entry
}

/**
 * Every field, argument, input field and enum value in the schema, keyed by schema coordinate,
 * with the directives applied to it
 */
export const collectDirectives = (schema) => {
  const rules = ruleRegexes(schema)
  const coordinates = {}
  const add = (coordinate, node) => {
    coordinates[coordinate] = describeNode(schema, node, rules)
  }

  for (const type of Object.values(schema.getTypeMap())) {
    if (type.name.startsWith('__')) continue

    if (isObjectType(type) || isInterfaceType(type)) {
      for (const field of Object.values(type.getFields())) {
        add(`${type.name}.${field.name}`, field)
        for (const arg of field.args) {
          add(`${type.name}.${field.name}(${arg.name}:)`, arg)
        }
      }
    } else if (isInputObjectType(type)) {
      for (const field of Object.values(type.getFields())) {
        add(`${type.name}.${field.name}`, field)
      }
    } else if (isEnumType(type) && type.name !== 'ValidationRule') {
      for (const value of type.getValues()) {
        add(`${type.name}.${value.name}`, value)
      }
    }
  }

  return coordinates
}

/**
 * Child process mode: build the schemas from the app code in `treeDir` and write them to `outFile`
 */
const dump = async (treeDir, outFile) => {
  const schemaModule = pathToFileURL(join(treeDir, 'app/graphql/schema.js')).href
  const { createSchema, createRawSchema } = await import(schemaModule)

  await writeFile(
    outFile,
    JSON.stringify({
      published: printSchema(await createSchema()),
      directives: createRawSchema ? collectDirectives(await createRawSchema()) : {}
    })
  )
}

/**
 * Build a tree's schemas in a separate process, so the base and working tree app code (and their
 * config) never share a module cache
 */
const buildTree = async (treeDir, outFile) => {
  execFileSync(process.execPath, ['-r', 'dotenv/config', scriptPath, '--dump', treeDir, outFile], {
    cwd: repoRoot,
    stdio: ['ignore', 'ignore', 'inherit'],
    env: {
      ...process.env,
      DOTENV_CONFIG_PATH: join(repoRoot, '.env.test'),
      // The schema consumers see in prod: no @wip fields, auth directives applied
      ENVIRONMENT: 'prod',
      DISABLE_AUTH: 'false',
      DEFRA_ID_WELL_KNOWN_URL: process.env.DEFRA_ID_WELL_KNOWN_URL ?? 'http://localhost/unused'
    }
  })
  return JSON.parse(await readFile(outFile, 'utf8'))
}

// --- Comparing ---------------------------------------------------------------------------------

const code = (value) => `\`${value}\``

const formatAuth = (auth) =>
  `consumers ${code(auth.consumers.join(', '))}` +
  (auth.userType ? `, userType ${code(auth.userType.join(', '))}` : '')

const compareDirectives = (base, head) => {
  const access = []
  const validation = []
  const other = []

  for (const [coordinate, after] of Object.entries(head)) {
    const before = base[coordinate]
    if (!before) continue // new in this branch, so no caller depends on it yet

    // Fields still behind @wip aren't in the prod schema, so changes to them affect no one
    const field = coordinate.split('(')[0]
    if (base[field]?.wip && head[field]?.wip) continue

    const name = code(coordinate)

    if (JSON.stringify(before.auth) !== JSON.stringify(after.auth)) {
      if (!before.auth) access.push(`${name}: access rule added, ${formatAuth(after.auth)}`)
      else if (!after.auth)
        access.push(`${name}: access rule removed, was ${formatAuth(before.auth)}`)
      else access.push(`${name}: ${formatAuth(before.auth)} → ${formatAuth(after.auth)}`)
    }

    if (before.validation !== after.validation) {
      if (!before.validation)
        validation.push(`${name}: validation added, ${code(after.validation)}`)
      else if (!after.validation) {
        validation.push(`${name}: validation removed, was ${code(before.validation)}`)
      } else {
        validation.push(`${name}: ${code(before.validation)} → ${code(after.validation)}`)
      }
    }

    if (JSON.stringify(before.other ?? []) !== JSON.stringify(after.other ?? [])) {
      const list = (directives) => (directives?.length ? code(directives.join(' ')) : 'none')
      other.push(`${name}: ${list(before.other)} → ${list(after.other)}`)
    }
  }

  return { access, validation, other }
}

/**
 * New fields and arguments with no hits in the acceptance coverage report. The report covers
 * output types and their arguments only, so input fields and enum values aren't checked. An
 * argument is left out when its field is already listed, as testing the field covers it.
 */
const findUntested = (base, head, coverage) => {
  const untested = []

  for (const coordinate of Object.keys(head)) {
    if (base[coordinate]) continue // not new

    const [, typeName, fieldName, argName] = coordinate.match(/^(\w+)\.(\w+)(?:\((\w+):\))?$/)
    if (head[`${typeName}.${fieldName}`]?.wip) continue // not live in prod yet

    const field = coverage.types?.[typeName]?.children?.[fieldName]
    const covered = argName ? field?.children?.[argName] : field
    if (!covered || covered.hits) continue // not in the report, or tested

    if (argName && untested.includes(code(`${typeName}.${fieldName}`))) continue
    untested.push(code(coordinate))
  }

  return untested
}

const section = (title, note, lines) =>
  lines.length
    ? [
        `**${title} (${lines.length})**${note ? `: ${note}` : ''}`,
        ...lines.map((line) => `- ${line}`),
        ''
      ]
    : []

/**
 * @param coverage the parsed acceptance coverage report, to list untested new fields; omit it to
 *                 skip that check
 */
export const report = (baseRef, base, head, coverage) => {
  const baseSchema = buildSchema(base.published)
  const headSchema = buildSchema(head.published)
  const describeChange = ({ type, description }) => `${description} (${type})`

  const breaking = findBreakingChanges(baseSchema, headSchema).map(describeChange)
  const dangerous = findDangerousChanges(baseSchema, headSchema).map(describeChange)
  const { access, validation, other } = compareDirectives(base.directives, head.directives)
  const untested = coverage ? findUntested(base.directives, head.directives, coverage) : []

  // 💥 something breaks, ⚠️ nothing breaks for certain but a change needs checking, ✅ no changes
  const needsReview = [dangerous, access, validation, other, untested].some((list) => list.length)
  const status = breaking.length ? '💥' : needsReview ? '⚠️' : '✅'
  const lines = [MARKER, `### ${status} Schema changes against ${code(baseRef)} (prod schema)`, '']

  if (!breaking.length && !needsReview) {
    return [...lines, 'No breaking, dangerous, access or validation changes found.'].join('\n')
  }

  return [
    ...lines,
    ...section('Breaking', 'existing queries can fail', breaking),
    ...section('Dangerous', 'can change behaviour for existing callers', dangerous),
    ...section('Access changes', 'check no caller loses access it relies on', access),
    ...section(
      'Validation changes',
      "check these don't reject values that were accepted",
      validation
    ),
    ...section('Other directive changes', '', other),
    ...section('New fields without acceptance tests', 'add a test that queries them', untested)
  ]
    .join('\n')
    .trimEnd()
}

// --- Entry point -------------------------------------------------------------------------------

const git = (...args) => execFileSync('git', args, { cwd: repoRoot, stdio: 'pipe' })

const main = async (args) => {
  const coverageFlag = args.indexOf('--coverage')
  const coveragePath = coverageFlag === -1 ? undefined : args[coverageFlag + 1]
  const baseRef =
    args.find(
      (arg, i) => !arg.startsWith('--') && (coverageFlag === -1 || i !== coverageFlag + 1)
    ) ?? 'origin/main'

  // An explicit path only: a leftover local report would describe an older schema
  let coverage
  if (coveragePath) {
    try {
      coverage = JSON.parse(await readFile(resolve(coveragePath), 'utf8'))
    } catch (error) {
      console.error(
        `Skipping the untested fields check, can't read ${coveragePath}: ${error.message}`
      )
    }
  }

  const tmp = await mkdtemp(join(tmpdir(), 'schema-diff-'))
  const baseTree = join(tmp, 'base')

  try {
    git('worktree', 'add', '--detach', baseTree, baseRef)
    await symlink(join(repoRoot, 'node_modules'), join(baseTree, 'node_modules'))

    const base = await buildTree(baseTree, join(tmp, 'base.json'))
    const head = await buildTree(repoRoot, join(tmp, 'head.json'))

    console.log(report(baseRef, base, head, coverage))
  } finally {
    try {
      git('worktree', 'remove', '--force', baseTree)
    } catch {
      // the worktree was never created
    }
    await rm(tmp, { recursive: true, force: true })
  }
}

if (process.argv[1] === scriptPath) {
  if (process.argv[2] === '--dump') {
    await dump(process.argv[3], process.argv[4])
    process.exit(0)
  } else {
    await main(process.argv.slice(2))
  }
}
