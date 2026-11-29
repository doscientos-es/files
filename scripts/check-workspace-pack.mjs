import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const output = mkdtempSync(join(tmpdir(), 'doscientos-files-pack-'))
try {
  const readManifest = (dir) => JSON.parse(readFileSync(join('packages', dir, 'package.json'), 'utf8'))
  const core = readManifest('files-core')
  const adapter = readManifest('files-supabase')
  assert.equal(adapter.version, core.version, 'Both packages use the same release version')
  for (const { name, version } of [core, adapter]) {
    execFileSync('pnpm', ['--dir', 'packages/' + name.split('/')[1], 'pack', '--pack-destination', output], { stdio: 'inherit' })
    const archive = name.replace(/^@/, '').replace('/', '-') + '-' + version + '.tgz'
    assert.ok(readdirSync(output).includes(archive))
    const manifest = JSON.parse(execFileSync('tar', ['-xOzf', join(output, archive), 'package/package.json'], { encoding: 'utf8' }))
    assert.equal(manifest.name, name)
    assert.equal(manifest.version, version)
    assert.equal(manifest.repository.directory, 'packages/' + name.split('/')[1])
    assert.deepEqual(manifest.dependencies ?? {}, name === adapter.name ? { [core.name]: '^' + core.version } : {})
    assert.doesNotMatch(JSON.stringify(manifest.dependencies ?? {}), /workspace:/)
  }
} finally {
  rmSync(output, { recursive: true, force: true })
}
