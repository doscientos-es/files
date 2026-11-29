import { execFileSync } from 'node:child_process'
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const versionPattern = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/
const releaseTitle = (version) => `chore(release): v${version} [skip ci]`
const sections = new Map([
  ['feat', 'Añadido'],
  ['fix', 'Corregido'],
  ['perf', 'Rendimiento'],
  ['refactor', 'Cambios'],
  ['change', 'Cambios'],
])

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()
const compare = (a, b) => {
  const left = a.split('.').map(Number)
  const right = b.split('.').map(Number)
  return left[0] - right[0] || left[1] - right[1] || left[2] - right[2]
}

function headingFor(changelog, version) {
  return changelog.split('\n').some((line) => line === `## ${version}` || line.startsWith(`## ${version} (`))
}

export function releaseNotes(messages, sourceSubjects = []) {
  const groups = new Map([...new Set(sections.values())].map((label) => [label, new Set()]))
  const source = new Set(sourceSubjects)
  for (const subject of messages) {
    if (/\[skip (?:ci|release)\]/i.test(subject) || subject.startsWith('chore(release):')) continue
    const conventional = /^(\w+)(?:\([^)]*\))?!?:\s+(.+)$/.exec(subject)
    const category = conventional
      ? sections.get(conventional[1])
      : source.has(subject) && 'Cambios'
    if (!category) continue
    const message = (conventional?.[2] ?? subject)
      .replace(/[\x00-\x1f\x7f]/g, ' ')
      .replace(/[<>\[\]`]/g, '\\$&')
      .trim()
    if (message) groups.get(category).add(message)
  }
  return [...groups]
    .filter(([, entries]) => entries.size > 0)
    .map(([label, entries]) => `### ${label}\n\n${[...entries].map((note) => `- ${note}`).join('\n')}`)
    .join('\n\n')
}

export function planRelease({
  changelog, current, lastTag, atTag, prepared, published, messages, sourceSubjects, date,
}) {
  if (!versionPattern.test(current)) throw new Error('package.json must use a stable X.Y.Z release version.')
  if (!lastTag) throw new Error('Bootstrap npm manually and add the initial vX.Y.Z Git tag (see RELEASING.md).')
  if (!headingFor(changelog, lastTag))
    throw new Error(`The changelog must include the baseline version ${lastTag}.`)
  if (compare(current, lastTag) < 0) throw new Error('The package version went backwards.')
  const ahead = [...published].find((version) => versionPattern.test(version) && compare(version, lastTag) > 0)
  if (ahead) throw new Error(`npm already has version ${ahead} ahead of the last Git tag. Reconcile first.`)
  if (!published.has(lastTag)) {
    if (atTag && prepared && current === lastTag) return { mode: 'resume', version: lastTag }
    throw new Error(`Git tags v${lastTag} but npm does not. Reconcile the pending release before continuing.`)
  }
  const unreleased = /^## Unreleased\s*\n([\s\S]*?)(?=^## |$(?![\s\S]))/gm
  const blocks = [...changelog.matchAll(unreleased)]
  if (blocks.length !== 1) throw new Error('Keep exactly one "## Unreleased" section.')
  const block = blocks[0]
  const manual = block[1].trim()
  const generated = releaseNotes(messages, sourceSubjects)
  if (!manual && !generated && current === lastTag) return { mode: 'noop', version: current }
  const [major, minor, patch] = lastTag.split('.').map(Number)
  const version = current === lastTag ? `${major}.${minor}.${patch + 1}` : current
  if (!versionPattern.test(version) || published.has(version) || headingFor(changelog, version))
    throw new Error(`Version ${version} is not available for this release.`)
  const notes = [manual, generated].filter(Boolean).join('\n\n') || '- Actualización de versión.'
  const update = `## Unreleased\n\n## ${version} (${date})\n\n${notes}\n\n`
  return {
    mode: 'prepare',
    version,
    changelog: changelog.slice(0, block.index) + update + changelog.slice(block.index + block[0].length),
  }
}

export async function registryVersions(name, fetcher = fetch) {
  if (!/^@doscientos\/files-(?:core|supabase)$/.test(name)) throw new Error('Unexpected package name.')
  const response = await fetcher(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
    headers: { accept: 'application/vnd.npm.install-v1+json' },
    redirect: 'error',
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })
  if (response.status === 404)
    throw new Error('Bootstrap the package manually on npm before enabling Trusted Publishing.')
  if (!response.ok) throw new Error(`Could not verify npm versions (HTTP ${response.status}).`)
  const body = await response.json()
  if (body.name !== name || !body.versions || Array.isArray(body.versions) || typeof body.versions !== 'object')
    throw new Error('Unexpected npm registry response; refusing to publish.')
  return new Set(Object.keys(body.versions))
}

export function assertExactMain(expected) {
  if (!/^[0-9a-f]{40}$/.test(expected ?? '') || git('rev-parse', 'HEAD') !== expected)
    throw new Error('The checkout does not match the expected release SHA.')
  git('fetch', '--no-tags', 'origin', '+refs/heads/main:refs/remotes/origin/main')
  if (git('rev-parse', 'refs/remotes/origin/main') !== expected)
    throw new Error('main advanced or changed; refusing an obsolete release.')
}

const packageDirs = ['packages/files-core', 'packages/files-supabase']

export function planWorkspaceRelease({ packages, lastTag, atTag, prepared, date }) {
  const current = packages[0].version
  if (packages.length !== 2 || packages.some(({ version }) => version !== current))
    throw new Error('Set the same version in both package.json files.')
  if (!lastTag) throw new Error('Publish both initial packages and then add the baseline tag. See RELEASING.md.')
  const published = packages.map((pkg) => pkg.published)
  if (published.some((versions) => [...versions].some((v) => versionPattern.test(v) && compare(v, lastTag) > 0)))
    throw new Error('npm has advanced past the last Git tag. Reconcile first.')
  const remaining = packages.filter((pkg) => !pkg.published.has(lastTag)).map((pkg) => pkg.name)
  if (remaining.length) {
    if (!atTag || !prepared || current !== lastTag)
      throw new Error('A tagged release is still pending; resume from its exact prepared commit.')
    if (packages.some(({ changelog }) => !headingFor(changelog, lastTag)))
      throw new Error('Both changelogs must record the prepared version.')
    return { mode: 'resume', version: lastTag, remaining }
  }
  const [core, adapter] = packages
  const corePlan = planRelease({
    ...core, current, lastTag, atTag, prepared, date, published: core.published,
  })
  const adapterPlan = planRelease({
    ...adapter, current, lastTag, atTag, prepared, date, published: adapter.published,
  })
  if (corePlan.mode === 'noop' && adapterPlan.mode === 'noop')
    return { mode: 'noop', version: current, remaining: [] }
  const version = [corePlan, adapterPlan].find((plan) => plan.mode === 'prepare').version
  const plans = [corePlan, adapterPlan].map((plan, i) => {
    if (plan.mode === 'prepare') return plan
    return planRelease({
      ...packages[i], current: version, lastTag, atTag, prepared, date, published: published[i],
    })
  })
  return { mode: 'prepare', version, plans }
}

async function run() {
  const command = process.argv[2]
  if (command === 'guard') return assertExactMain(process.argv[3])
  if (command !== 'prepare' && command !== 'verify') throw new Error('Expected prepare, verify or guard.')
  const expected = process.env.EXPECTED_SOURCE_SHA || process.env.GITHUB_SHA
  assertExactMain(expected)
  const tags = git('tag', '--merged', 'HEAD').split('\n')
  const lastTag = tags.filter((tag) => /^v/.test(tag) && versionPattern.test(tag.slice(1))).map((tag) => tag.slice(1)).sort(compare).at(-1)
  const reference = lastTag && `refs/tags/v${lastTag}`
  const atTag = Boolean(reference && git('rev-parse', `${reference}^{commit}`) === expected)
  const prepared = atTag && git('show', '-s', '--format=%s', 'HEAD') === releaseTitle(lastTag)
  const log = (...paths) => reference
    ? git('log', '--reverse', '--no-merges', '--format=%s', `${reference}..HEAD`, '--', ...paths).split('\n')
    : []
  const packages = await Promise.all(packageDirs.map(async (dir) => {
    const manifest = JSON.parse(readFileSync(`${dir}/package.json`, 'utf8'))
    return {
      manifest, ...manifest, dir,
      changelog: readFileSync(`${dir}/CHANGELOG.md`, 'utf8'),
      published: await registryVersions(manifest.name),
      messages: log(dir), sourceSubjects: log(`${dir}/src`),
    }
  }))
  const plan = planWorkspaceRelease({ packages, lastTag, atTag, prepared, date: git('show', '-s', '--format=%cs', 'HEAD') })
  if (command === 'verify' && (!atTag || plan.mode === 'prepare'))
    throw new Error('Only the current prepared release commit can publish.')
  if (command === 'prepare' && plan.mode === 'prepare') {
    if (git('tag', '--list', `v${plan.version}`)) throw new Error(`Tag v${plan.version} already exists.`)
    packages.forEach(({ dir, manifest }, i) => {
      manifest.version = plan.version
      writeFileSync(`${dir}/package.json`, `${JSON.stringify(manifest, null, 2)}\n`)
      writeFileSync(`${dir}/CHANGELOG.md`, plan.plans[i].changelog)
    })
  }
  console.log(`${command}: ${plan.mode} v${plan.version}`)
  if (process.env.GITHUB_OUTPUT) {
    const remaining = plan.remaining ?? []
    appendFileSync(process.env.GITHUB_OUTPUT, `mode=${plan.mode}\nversion=${plan.version}\ncore=${remaining.includes('@doscientos/files-core')}\nsupabase=${remaining.includes('@doscientos/files-supabase')}\n`)
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
}
