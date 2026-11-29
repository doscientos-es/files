import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { planRelease, registryVersions, releaseNotes } from './release.mjs'

const initial = '# Changelog\n\n## Unreleased\n\n## 0.1.0\n\n- Primera edición.\n'
const plan = (override = {}) => planRelease({
  changelog: initial,
  current: '0.1.0',
  lastTag: '0.1.0',
  atTag: false,
  prepared: false,
  published: new Set(['0.1.0']),
  messages: [],
  sourceSubjects: [],
  date: '2026-11-29',
  ...override,
})

test('generates a deterministic patch with manual notes, stable categories and old entries intact', () => {
  const value = plan({
    changelog: initial.replace('## Unreleased\n\n', '## Unreleased\n\n- Notas preparadas.\n\n'),
    messages: ['feat(storage): Signed previews', 'fix: Better expiry validation', 'feat(storage): Signed previews', 'ci: Run faster'],
  })
  assert.equal(value.mode, 'prepare')
  assert.equal(value.version, '0.1.1')
  assert.equal(value.changelog, '# Changelog\n\n## Unreleased\n\n## 0.1.1 (2026-11-29)\n\n- Notas preparadas.\n\n### Añadido\n\n- Signed previews\n\n### Corregido\n\n- Better expiry validation\n\n## 0.1.0\n\n- Primera edición.\n')
})

test('maintenance, test and release commits do not trigger duplicate releases', () => {
  const subjects = ['chore(release): v0.1.0 [skip ci]', 'test: Synthetic stubs', 'Preparar las pruebas']
  assert.deepEqual(plan({ messages: subjects }), { mode: 'noop', version: '0.1.0' })
  assert.match(releaseNotes(['Expose bulk download'], ['Expose bulk download']), /Expose bulk download/)
})

test('preserves an explicitly higher package version and guards against existing versions', () => {
  assert.equal(plan({ current: '0.2.0', messages: ['feat: New operation'] }).version, '0.2.0')
  assert.throws(() => plan({ current: '0.0.9' }), /backwards/)
  assert.throws(() => plan({ published: new Set(['0.1.0', '0.1.2']) }), /ahead/)
  assert.throws(() => plan({ messages: ['fix: Repair'], changelog: initial + '\n## 0.1.1\n' }), /not available/)
})

test('bootstrap and interrupted publication are fail-closed, except an exact prepared tip may resume', () => {
  assert.throws(() => plan({ lastTag: undefined }), /Bootstrap/)
  assert.throws(() => plan({ published: new Set() }), /Reconcile/)
  assert.deepEqual(plan({ atTag: true, prepared: true, published: new Set() }), {
    mode: 'resume', version: '0.1.0',
  })
  assert.deepEqual(plan({ atTag: true, prepared: true }), { mode: 'noop', version: '0.1.0' })
})

test('npm outage and missing bootstrap never mean a release is available', async () => {
  const name = '@doscientos/files-core'
  const fetchResponse = (status, json = {}) => async () => new Response(JSON.stringify(json), { status })
  await assert.rejects(registryVersions(name, fetchResponse(503)), /Could not verify/)
  await assert.rejects(registryVersions(name, fetchResponse(404)), /Bootstrap/)
  await assert.rejects(registryVersions(name, fetchResponse(200, { versions: {} })), /Unexpected/)
  const valid = await registryVersions(name, fetchResponse(200, { name, versions: { '0.1.0': {} } }))
  assert.deepEqual([...valid], ['0.1.0'])
})

test('exact main checker and atomic Git push protect against a competing local writer', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'd200-release-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const remote = join(directory, 'origin.git')
  const author = join(directory, 'author')
  const publisher = join(directory, 'publisher')
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const configure = (cwd) => {
    git(cwd, 'config', 'user.name', 'Local fixture')
    git(cwd, 'config', 'user.email', 'fixture@example.test')
  }
  const commit = (cwd, name, text) => {
    writeFileSync(join(cwd, name), text)
    git(cwd, 'add', name)
    git(cwd, 'commit', '-m', text)
    return git(cwd, 'rev-parse', 'HEAD')
  }
  git(directory, 'init', '--bare', '--initial-branch=main', remote)
  git(directory, 'clone', remote, author)
  configure(author)
  for (const kind of ['core', 'supabase']) {
    const path = join(author, 'packages', 'files-' + kind)
    mkdirSync(path, { recursive: true })
    writeFileSync(join(path, 'package.json'), JSON.stringify({name: '@doscientos/files-' + kind, version: '0.1.0'}))
    writeFileSync(join(path, 'CHANGELOG.md'), initial)
  }
  git(author, 'add', 'packages')
  git(author, 'commit', '-m', 'Add bootstrap package')
  const source = git(author, 'rev-parse', 'HEAD')
  git(author, 'tag', '-a', 'v0.1.0', '-m', 'v0.1.0')
  git(author, 'push', 'origin', 'main', '--follow-tags')
  git(directory, 'clone', remote, publisher)
  configure(publisher)
  const script = fileURLToPath(new URL('./release.mjs', import.meta.url))
  const guard = () => spawnSync(process.execPath, [script, 'guard', source], { cwd: publisher, encoding: 'utf8' })
  assert.equal(guard().status, 0)
  const advance = commit(author, 'packages/files-core/sentinel', 'feat: A newer main commit')
  git(author, 'push', 'origin', 'main', '--follow-tags')
  assert.match(guard().stderr, /main advanced/)
  commit(publisher, 'CHANGELOG.md', 'Stale release candidate')
  git(publisher, 'tag', '-a', 'v0.1.1', '-m', 'release candidate')
  const rejected = spawnSync('git', ['push', '--atomic', `--force-with-lease=refs/heads/main:${source}`, 'origin', 'HEAD:refs/heads/main', 'refs/tags/v0.1.1:refs/tags/v0.1.1'], { cwd: publisher })
  assert.notEqual(rejected.status, 0)
  assert.equal(git(directory, '--git-dir', remote, 'rev-parse', 'refs/heads/main'), advance)
  assert.equal(git(directory, '--git-dir', remote, 'tag', '--list'), 'v0.1.0')

  const clean = join(directory, 'clean-publisher')
  git(directory, 'clone', remote, clean)
  configure(clean)
  const npmFixture = join(directory, 'npm-fixture.mjs')
  writeFileSync(npmFixture, `
    globalThis.fetch = async (url) => {
      const name = decodeURIComponent(new URL(url).pathname.slice(1))
      if (!['@doscientos/files-core', '@doscientos/files-supabase'].includes(name)) throw Error('unexpected URL')
      return Response.json({name, versions: JSON.parse(process.env.NPM_FIXTURE_VERSIONS)})
    }
  `)
  const cli = (command, sha, versions) => spawnSync(
    process.execPath, ['--import', npmFixture, script, command],
    { cwd: clean, encoding: 'utf8', env: {
      PATH: process.env.PATH,
      GITHUB_SHA: sha,
      NPM_FIXTURE_VERSIONS: JSON.stringify(Object.fromEntries(versions.map((item) => [item, {}]))),
    } },
  )
  const candidate = cli('prepare', advance, ['0.1.0'])
  assert.equal(candidate.status, 0, candidate.stderr)
  assert.match(candidate.stdout, /prepare: prepare v0.1.1/)
  assert.match(readFileSync(join(clean, 'packages/files-core/CHANGELOG.md'), 'utf8'), /A newer main commit/)
  git(clean, 'add', 'packages')
  git(clean, 'commit', '-m', 'chore(release): v0.1.1 [skip ci]')
  const prepared = git(clean, 'rev-parse', 'HEAD')
  assert.equal(git(clean, 'rev-parse', 'HEAD^'), advance)
  assert.equal(git(clean, 'diff', '--name-only', 'HEAD^', 'HEAD'), 'packages/files-core/CHANGELOG.md\npackages/files-core/package.json\npackages/files-supabase/CHANGELOG.md\npackages/files-supabase/package.json')
  git(clean, 'tag', '-a', 'v0.1.1', '-m', 'v0.1.1')
  git(clean, 'push', '--atomic', `--force-with-lease=refs/heads/main:${advance}`, 'origin', 'HEAD:refs/heads/main', 'refs/tags/v0.1.1:refs/tags/v0.1.1')
  assert.equal(git(directory, '--git-dir', remote, 'rev-parse', 'refs/heads/main'), prepared)
  assert.equal(git(directory, '--git-dir', remote, 'rev-parse', 'refs/tags/v0.1.1^{commit}'), prepared)
  const waiting = cli('verify', prepared, ['0.1.0'])
  assert.equal(waiting.status, 0, waiting.stderr)
  assert.match(waiting.stdout, /verify: resume v0.1.1/)
  const completed = cli('verify', prepared, ['0.1.0', '0.1.1'])
  assert.equal(completed.status, 0, completed.stderr)
  assert.match(completed.stdout, /verify: noop v0.1.1/)
})


test('workspace gives both packages the same new version even for a core-only change', async () => {
  const { planWorkspaceRelease } = await import('./release.mjs')
  const make = (kind) => ({
    name: `@doscientos/files-${kind}`,
    version: '0.1.0',
    changelog: '# Cambios\n\n## Unreleased\n\n## 0.1.0\n\n- Primera versión.\n',
    published: new Set(['0.1.0']),
    messages: kind === 'core' ? ['fix: validar nombre'] : [],
    sourceSubjects: [],
  })
  const packages = [make('core'), make('supabase')]
  const plan = planWorkspaceRelease({ packages, lastTag: '0.1.0', atTag: false, prepared: false, date: '2026-11-29' })
  assert.equal(plan.mode, 'prepare')
  assert.equal(plan.version, '0.1.1')
  assert.match(plan.plans[0].changelog, /validar nombre/)
  assert.match(plan.plans[1].changelog, /## 0.1.1/)
})

test('workspace resumes only missing packages of an exact prepared release', async () => {
  const { planWorkspaceRelease } = await import('./release.mjs')
  const make = (kind, published) => ({
    name: `@doscientos/files-${kind}`,
    version: '0.1.1',
    changelog: '# Cambios\n\n## Unreleased\n\n## 0.1.1\n\n## 0.1.0\n',
    published: new Set(published),
    messages: [],
    sourceSubjects: [],
  })
  const packages = [make('core', ['0.1.0', '0.1.1']), make('supabase', ['0.1.0'])]
  const input = { packages, lastTag: '0.1.1', atTag: true, prepared: true, date: '2026-11-29' }
  assert.deepEqual(planWorkspaceRelease(input), {
    mode: 'resume', version: '0.1.1', remaining: ['@doscientos/files-supabase'],
  })
  assert.throws(() => planWorkspaceRelease({ ...input, prepared: false }), /still pending/)
  assert.throws(() => planWorkspaceRelease({ ...input, atTag: false }), /still pending/)
  packages[0].published.add('0.1.2')
  assert.throws(() => planWorkspaceRelease(input), /advanced/)
})
