import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const workflow = read('.github/workflows/publish-npm.yml')

test('npm publishing is a separate workflow callable by release or manual dispatch for a tag', () => {
  assert.match(workflow, /^name: Publish npm$/m)
  assert.match(workflow, /^on:\n  workflow_call:\n    inputs:\n      tag:\n        description: .+\n        required: true\n        type: string\n    secrets:\n      NPM_TOKEN:\n        required: true\n  workflow_dispatch:\n    inputs:\n      tag:\n        description: .+\n        required: true\n        type: string\n/m)
  assert.equal(workflow.includes('pull_request'), false)
  assert.match(workflow, /^permissions:\n  contents: read\n/m)
  assert.equal((workflow.match(/^[ \t]+permissions:/gm) ?? []).length, 1, 'only the publish job declares its read-only permissions')
  assert.equal(/contents: write|id-token: write|write-all|packages: write/.test(workflow), false)
  assert.match(workflow, /^concurrency:\n  group: npm-\$\{\{ inputs\.tag \}\}\n  cancel-in-progress: false\n/m)
  assert.match(workflow, /^  publish:\n    name: Verify release assets and publish to npm\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n    permissions:\n      contents: read\n/m)
})

test('npm workflow Actions are official, immutable, and harden checkout plus Node setup', () => {
  const uses = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({ ref: match[1], comment: (match[2] ?? '').trim() }))
  assert.deepEqual(uses, [
    { ref: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', comment: 'v7.0.1' },
    { ref: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', comment: 'v7.2.0' },
  ])
  assert.match(workflow, /persist-credentials: false/)
  assert.match(workflow, /ref: \$\{\{ inputs\.tag \}\}/)
  assert.match(workflow, /node-version: '22\.18\.0'/)
  assert.match(workflow, /registry-url: 'https:\/\/registry\.npmjs\.org'/)
  assert.match(workflow, /package-manager-cache: false/)
  assert.equal(/^[ \t]+cache:/m.test(workflow), false)
  assert.equal(/pull_request_target/.test(workflow), false)
})

test('npm workflow downloads the tagged GitHub Release and verifies SHA-256 before publishing', () => {
  const steps = [
    'Check out tagged commit',
    'Set up Node.js',
    'Verify release tag and package version',
    'Download and verify GitHub Release assets',
    'Install pinned npm CLI',
    'Publish to npm',
  ]
  let previous = -1
  for (const step of steps) {
    const index = workflow.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.match(workflow, /git rev-parse HEAD/)
  assert.match(workflow, /git rev-parse "\$\{TAG\}\^\{commit\}"/)
  assert.match(workflow, /gh release download "\$TAG" --repo "\$GITHUB_REPOSITORY" --pattern "\$TGZ" --pattern "SHA256SUMS\.txt" --dir dist --clobber/)
  assert.match(workflow, /sha256sum -c SHA256SUMS\.txt/)
  assert.match(workflow, /GH_TOKEN: \$\{\{ github\.token \}\}/)
  assert.equal((workflow.match(/GH_TOKEN:/g) ?? []).length, 1)
  assert.match(workflow, /npm install --global npm@11\.16\.0 --no-audit --no-fund/)
  assert.equal(workflow.includes('npm pack'), false, 'npm workflow consumes the release tarball instead of rebuilding it')
  assert.equal(workflow.includes('npm ci'), false)
})

test('npm workflow publishes the verified tarball with an explicit local path and scoped secret', () => {
  assert.match(workflow, /NODE_AUTH_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}/)
  assert.equal((workflow.match(/secrets\.NPM_TOKEN/g) ?? []).length, 1)
  assert.match(workflow, /npm publish "\.\/dist\/\$\{TGZ\}" --registry "\$REGISTRY" "\$\{flags\[@\]\}"/)
  assert.equal(workflow.includes('npm publish "dist/'), false, 'a leading ./ prevents npm from treating dist/x.tgz as a GitHub shorthand')
  assert.match(workflow, /flags=\(--access public\)/)
  assert.match(workflow, /flags\+=\(--tag next\)/)
  assert.match(workflow, /already published; verifying registry metadata instead of republishing/)
  assert.match(workflow, /for attempt in \$\(seq 1 36\); do\n\s+if npm view "\$\{PACKAGE_NAME\}@\$\{VERSION\}" version dist\.tarball dist\.integrity --registry "\$REGISTRY" --json; then\n\s+exit 0/)
  assert.match(workflow, /sleep 5/)
  assert.match(workflow, /did not become visible within 180 seconds/)
  assert.equal(workflow.includes('set -euo pipefail'), true)
})

test('developer guide documents the standalone npm workflow, artifact verification, and manual recovery trigger', () => {
  const developer = read('CODE_OF_CONDUCT.md')
  assert.match(developer, /\.github\/workflows\/publish-npm\.yml/)
  assert.match(developer, /workflow_dispatch/)
  assert.match(developer, /NPM_TOKEN/)
  assert.match(developer, /sha256sum -c SHA256SUMS\.txt/)
  assert.match(developer, /\.\/dist\/\$\{TGZ\}/)
  assert.match(developer, /180 seconds/)
})
