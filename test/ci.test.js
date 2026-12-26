import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const ci = read('.github/workflows/ci.yml')
const release = read('.github/workflows/release.yml')

test('CI runs on main pushes, pull requests, manual dispatch, and reusable calls without publish permissions', () => {
  assert.match(ci, /^name: CI$/m)
  assert.match(
    ci,
    /^on:\n  push:\n    branches:\n      - main\n  pull_request:\n    branches:\n      - main\n  workflow_dispatch:\n  workflow_call:\n/m,
  )
  assert.equal(/\btags:/.test(ci), false, 'tag publishing stays in the release workflow')
  assert.match(ci, /^permissions:\n  contents: read\n/m)
  assert.equal((ci.match(/^[ \t]+permissions:/gm) ?? []).length, 1)
  assert.equal(
    /contents: write|id-token: write|write-all|packages: write/.test(ci),
    false,
    'CI must not be able to publish',
  )
  assert.equal(
    /npm publish|gh release create|NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./.test(ci),
    false,
    'CI uses no registry credentials or release commands',
  )
  assert.match(
    ci,
    /^concurrency:\n  group: ci-\$\{\{ github\.workflow \}\}-\$\{\{ github\.ref \}\}\n  cancel-in-progress: true\n/m,
  )
  assert.match(
    ci,
    /^  verify:\n    name: Typecheck, build, and test\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n/m,
  )
})

test('CI Actions are official, pinned to full commits, and run on fixed Node without cached dependencies', () => {
  const uses = [...ci.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({
    ref: match[1],
    comment: (match[2] ?? '').trim(),
  }))
  assert.deepEqual(uses, [
    { ref: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', comment: 'v7.0.1' },
    { ref: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', comment: 'v7.2.0' },
  ])
  assert.match(ci, /persist-credentials: false/)
  assert.match(ci, /node-version: '22\.18\.0'/)
  assert.match(ci, /package-manager-cache: false/)
  assert.equal(/^[ \t]+cache:/m.test(ci), false)
  assert.equal(/registry-url/.test(ci), false, 'the check workflow does not configure registry authentication')
  assert.equal(/pull_request_target/.test(ci), false)
})

test('CI installs from the lockfile, runs strict checks and tests, and rejects stale generated artifacts', () => {
  const steps = [
    'Install locked dependencies',
    'Typecheck, build, and run tests',
    'Verify committed build artifacts are current',
  ]
  let previous = -1
  for (const step of steps) {
    const index = ci.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.match(ci, /npm ci --ignore-scripts --no-audit --no-fund/)
  assert.match(ci, /npm run check\n\s+npm test/)
  assert.match(ci, /git diff --exit-code -- client\.js lib index\.js/)
  assert.equal(ci.includes('set -euo pipefail'), true)
})

test('release and npm jobs are gated on successful reusable CI and completed GitHub Release', () => {
  assert.match(
    release,
    /^  verify:\n    name: Verify tagged source\n    uses: \.\/\.github\/workflows\/ci\.yml\n    permissions:\n      contents: read\n/m,
  )
  assert.match(release, /^  release:\n    name: Validate and publish release\n    needs: verify\n/m)
  assert.match(
    release,
    /^  npm:\n    name: Publish npm package\n    needs:\n      - verify\n      - release\n    uses: \.\/\.github\/workflows\/publish-npm\.yml\n/m,
  )
  const verifyIndex = release.indexOf('  verify:\n')
  const releaseIndex = release.indexOf('  release:\n')
  const npmIndex = release.indexOf('  npm:\n')
  assert.ok(verifyIndex >= 0 && releaseIndex > verifyIndex && npmIndex > releaseIndex)
})

test('developer guide explains that CI detects changes early and gates release packaging', () => {
  const developer = read('CODE_OF_CONDUCT.md')
  assert.match(developer, /\.github\/workflows\/ci\.yml/)
  assert.match(developer, /git diff --exit-code -- client\.js lib index\.js/)
  assert.match(developer, /needs: verify/)
  assert.match(developer, /required check/)
  assert.match(read('README.md'), /## Usage/)
})
