import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const manifest = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8'))
const changelog = await readFile(new URL('../CHANGELOG.md', import.meta.url), 'utf8')
assert.match(changelog, /^## Unreleased$/m, 'document unreleased changes before releasing')
assert.equal(manifest.publishConfig.access, 'public')

const [packed] = JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
  encoding: 'utf8',
}))
const paths = new Set(packed.files.map(({ path }) => path))
const expected = ['package.json', 'LICENSE', 'README.md', 'CHANGELOG.md']
for (const entry of Object.values(manifest.exports['.'])) {
  for (const target of Object.values(entry)) expected.push(target.slice(2))
}
for (const path of expected) assert.ok(paths.has(path), `Missing package file: ${path}`)
const metadata = new Set(['package.json', 'README.md', 'LICENSE', 'CHANGELOG.md'])
for (const path of paths) assert.ok(metadata.has(path) || path.startsWith('dist/'), `Unexpected package file: ${path}`)

const esm = await import(manifest.name)
const cjs = createRequire(import.meta.url)(manifest.name)
assert.equal(typeof esm.createSupabaseFileStorage, 'function')
assert.equal(typeof cjs.createSupabaseFileStorage, 'function')
process.stdout.write(`Package contract validated for ${packed.name}@${packed.version} (${paths.size} files).\n`)
