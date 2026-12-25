import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const workflow = read('.github/workflows/release.yml')
const pkg = JSON.parse(read('package.json'))

test('release workflow is tag-only, least-privilege, bounded, and serialized per tag', () => {
  assert.match(workflow, /^name: Release$/m)
  assert.match(workflow, /^on:\n  push:\n    tags:\n      - 'v\*'\n/m)
  assert.equal(workflow.includes('pull_request'), false)
  assert.equal(workflow.includes('workflow_dispatch'), false)
  assert.match(workflow, /^permissions:\n  contents: read\n/m)
  assert.equal((workflow.match(/^[ \t]+permissions:/gm) ?? []).length, 1, 'only the release job overrides top-level permissions')
  assert.match(workflow, /^    permissions:\n      contents: write\n/m)
  assert.equal((workflow.match(/contents: write/g) ?? []).length, 1)
  assert.equal(workflow.includes('write-all'), false)
  assert.match(workflow, /^concurrency:\n  group: release-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false\n/m)
  assert.match(workflow, /^    runs-on: ubuntu-latest$/m)
  assert.match(workflow, /^    timeout-minutes: 15$/m)
})

test('every third-party Action is an official GitHub Action pinned to a full verified commit SHA', () => {
  const uses = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({ ref: match[1], comment: (match[2] ?? '').trim() }))
  assert.deepEqual(uses, [
    { ref: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', comment: 'v7.0.1' },
    { ref: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', comment: 'v7.2.0' },
  ])
  for (const { ref, comment } of uses) {
    assert.match(ref, /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(comment, /^v\d+\.\d+\.\d+$/)
  }
  assert.equal(/\buses:\s*[^\s#]+@(?![0-9a-f]{40}\b)/.test(workflow), false, 'mutable or short Action refs are forbidden')
})

test('workflow uses hardened checkout, fixed Node tooling, and scoped credentials', () => {
  assert.match(workflow, /persist-credentials: false/)
  assert.match(workflow, /node-version: '22\.18\.0'/)
  assert.match(pkg.engines.node, />=22\.18\.0/)
  assert.match(workflow, /package-manager-cache: false/)
  assert.equal(/^[ \t]+cache:/m.test(workflow), false, 'no lockfile-based cache is configured')
  assert.equal((workflow.match(/GH_TOKEN:/g) ?? []).length, 1)
  assert.match(workflow, /GH_TOKEN: \$\{\{ github\.token \}\}/)
  assert.equal(/secrets\./.test(workflow), false, 'no long-lived repository or personal secrets are referenced')
  assert.equal(/pull_request_target/.test(workflow), false)
})

test('pipeline orders validation before packing and publishing and emits DSH-compatible release assets', () => {
  const steps = [
    'Verify tag, version, and release notes',
    'Check syntax and run tests',
    'Pack versioned tarball and checksums',
    'Publish GitHub Release',
  ]
  let previous = -1
  for (const step of steps) {
    const index = workflow.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.match(workflow, /\bnpm run check\b/)
  assert.match(workflow, /\bnpm test\b/)
  assert.match(workflow, /npm pack --pack-destination dist --json/)
  assert.match(workflow, /^[ \t]+'LICENSE',$/m)
  assert.match(workflow, /TGZ="\$\{PACKAGE_NAME\}-\$\{VERSION\}\.tgz"/)
  assert.match(workflow, /sha256sum "\$\{TGZ\}" > SHA256SUMS\.txt/)
  assert.match(workflow, /gh release create "\$TAG"/)
  assert.match(workflow, /"dist\/\$\{TGZ\}" \\\n\s+"dist\/SHA256SUMS\.txt"/)
  assert.match(workflow, /--repo "\$GITHUB_REPOSITORY"/)
  assert.match(workflow, /--verify-tag/)
  assert.match(workflow, /--notes-file "\$NOTES_FILE"/)
  assert.match(workflow, /--prerelease/)
  assert.match(workflow, /--latest/)
  assert.equal(/\bnpm publish\b/.test(workflow), false, 'release workflow publishes GitHub assets, not the npm registry')
  assert.equal(/softprops|create-release|action-gh-release/.test(workflow), false, 'publishing uses the runner-provided gh CLI, not a third-party release Action')
  assert.equal(workflow.includes('set -euo pipefail'), true)
})

test('tag guard requires v-prefixed SemVer matching package.json and an existing notes file', () => {
  assert.equal(pkg.version, '0.1.2')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0')
  assert.match(pkg.version, /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/)
  assert.match(workflow, /\[\[ "\$TAG" != "v\$\{VERSION\}" \]\]/)
  assert.match(workflow, /NOTES_FILE="docs\/releases\/\$\{VERSION\}\.md"/)
  assert.match(workflow, /\[\[ ! -s "\$NOTES_FILE" \]\]/)
  for (const version of ['0.1.0', '0.1.1']) {
    assert.equal(existsSync(path.join(root, `docs/releases/${version}.md`)), true, `${version} release notes remain available`)
  }
  const notes = read(`docs/releases/${pkg.version}.md`)
  assert.equal(notes.split('\n')[0], `# dsh-model-rollcall v${pkg.version}`)
  assert.match(notes, /2026-12-25/)
  assert.match(notes, new RegExp(`dsh-model-rollcall-${pkg.version.replaceAll('.', '\\.')}\\.tgz`))
  assert.match(notes, /SHA256SUMS\.txt/)
  assert.match(notes, />=0\.4\.0-alpha\.1 <=0\.5\.0/)
  assert.match(notes, /0\.5\.1/)
  assert.ok(notes.trimEnd().endsWith('[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)'))
})

test('README documents the tag contract and local build outputs are ignored', () => {
  const readme = read('README.md')
  assert.match(readme, /## 从 GitHub Release 安装/)
  assert.match(readme, /## 发布/)
  assert.match(readme, /v<version>/)
  assert.match(readme, /SHA256SUMS\.txt/)
  assert.match(readme, /完整提交 SHA/)
  assert.match(readme, /dsh plugin --profile desktop add \$url/)
  assert.match(readme, /dsh plugin --profile web add \$url/)
  assert.match(readme, /两个 profile 互相独立/)
  assert.equal(existsSync(path.join(root, '.github/workflows/release.yml')), true)
  const ignore = read('.gitignore').split(/\r?\n/)
  for (const entry of ['node_modules/', 'dist/', '*.tgz']) assert.ok(ignore.includes(entry), entry)
})
