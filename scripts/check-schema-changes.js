import { execFileSync } from 'node:child_process'
import {
  appendFileSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual, parseArgs } from 'node:util'
import { compareSchemaSnapshots } from './schema-changes.js'

const repository = fileURLToPath(new URL('..', import.meta.url))
const snapshotScript = 'scripts/schema-snapshot.js'

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'origin/main' },
    head: { type: 'string' },
    'allow-breaking': { type: 'boolean', default: false }
  }
})

const git = (...args) => execFileSync('git', args, { cwd: repository, encoding: 'utf8' }).trim()

const resolveCommit = (ref) => git('rev-parse', '--verify', '--end-of-options', `${ref}^{commit}`)

const readDependencyTree = (directory) => {
  const { packages } = JSON.parse(readFileSync(join(directory, 'package-lock.json'), 'utf8'))

  // Root metadata can change without changing the installed dependencies.
  delete packages['']
  return packages
}

const dependencySources = [{ directory: repository, tree: readDependencyTree(repository) }]

const prepareDependencies = (directory) => {
  const tree = readDependencyTree(directory)
  const matchingSource = dependencySources.find((source) => isDeepStrictEqual(source.tree, tree))

  if (matchingSource) {
    symlinkSync(
      join(matchingSource.directory, 'node_modules'),
      join(directory, 'node_modules'),
      'dir'
    )
    return
  }

  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: directory,
    stdio: 'inherit'
  })
  dependencySources.push({ directory, tree })
}

const exportRevision = (revision, directory) => {
  const archive = `${directory}.tar`

  mkdirSync(directory)
  git('archive', '--format=tar', '--output', archive, revision)
  execFileSync('tar', ['-xf', archive, '-C', directory])

  // Use the same snapshot format on both revisions, including older revisions.
  copyFileSync(join(repository, snapshotScript), join(directory, snapshotScript))
  prepareDependencies(directory)
}

const generateSnapshot = (directory, outputPath) => {
  execFileSync(process.execPath, ['-r', 'dotenv/config', snapshotScript, outputPath], {
    cwd: directory,
    env: {
      ...process.env,
      ENVIRONMENT: 'prod',
      DISABLE_AUTH: 'false',
      DOTENV_CONFIG_PATH: './.env.test'
    },
    stdio: 'inherit'
  })

  return JSON.parse(readFileSync(outputPath, 'utf8'))
}

const reportChanges = (changes, base, candidate, allowBreaking) => {
  const lines = [
    '## GraphQL schema compatibility',
    '',
    `Base: ${base}`,
    `Candidate: ${candidate}`,
    ''
  ]
  const counts = { BREAKING: 0, DANGEROUS: 0, SAFE: 0 }

  for (const change of changes) {
    counts[change.severity] += 1
  }

  lines.push(`${counts.BREAKING} breaking, ${counts.DANGEROUS} dangerous, ${counts.SAFE} safe`)

  for (const severity of Object.keys(counts)) {
    if (!counts[severity]) {
      continue
    }

    lines.push('', `### ${severity}`, '')

    for (const change of changes.filter((change) => change.severity === severity)) {
      lines.push(`- **${change.path}**: ${change.description}`, `  - Impact: ${change.impact}`)
    }
  }

  if (counts.BREAKING) {
    lines.push(
      '',
      allowBreaking
        ? 'Breaking changes acknowledged.'
        : 'Breaking changes detected. If intentional, acknowledge them with #major in the PR title or --allow-breaking locally.'
    )
  }

  const report = lines.join('\n') + '\n'
  console.log(report)

  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, report)
  }

  if (counts.BREAKING && !allowBreaking) {
    process.exitCode = 1
  }
}

const head = resolveCommit(values.head ?? 'HEAD')
const base = git('merge-base', resolveCommit(values.base), head)
const temporaryDirectory = mkdtempSync(join(tmpdir(), 'dal-schema-check-'))

try {
  const baseDirectory = join(temporaryDirectory, 'base')
  exportRevision(base, baseDirectory)
  const baseSnapshot = generateSnapshot(baseDirectory, join(temporaryDirectory, 'base.json'))

  let currentDirectory = repository
  if (values.head) {
    currentDirectory = join(temporaryDirectory, 'current')
    exportRevision(head, currentDirectory)
  }

  const currentSnapshot = generateSnapshot(
    currentDirectory,
    join(temporaryDirectory, 'current.json')
  )
  const changes = await compareSchemaSnapshots(baseSnapshot, currentSnapshot)
  const candidate = values.head ? head : `working tree (HEAD ${head})`

  reportChanges(changes, base, candidate, values['allow-breaking'])
} finally {
  rmSync(temporaryDirectory, { recursive: true, force: true })
}
