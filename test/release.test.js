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
  assert.equal((workflow.match(/^[ \t]+permissions:/gm) ?? []).length, 2, 'only the verify and release jobs override top-level permissions')
  assert.match(workflow, /^  verify:\n    name: Verify tagged source\n    uses: \.\/\.github\/workflows\/ci\.yml\n    permissions:\n      contents: read\n/m)
  assert.match(workflow, /^    permissions:\n      contents: write\n      id-token: write\n/m)
  assert.equal((workflow.match(/contents: write/g) ?? []).length, 1)
  assert.equal((workflow.match(/id-token: write/g) ?? []).length, 1)
  assert.equal(workflow.includes('write-all'), false)
  assert.match(workflow, /^concurrency:\n  group: release-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false\n/m)
  assert.match(workflow, /^    runs-on: ubuntu-latest$/m)
  assert.match(workflow, /^    timeout-minutes: 15$/m)
})

test('every third-party Action is an official GitHub Action pinned to a full verified commit SHA', () => {
  const uses = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({ ref: match[1], comment: (match[2] ?? '').trim() }))
  assert.deepEqual(uses.find(use => use.ref.startsWith('actions/')), { ref: 'actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', comment: 'v7.0.1' })
  assert.deepEqual(uses.filter(use => use.ref.startsWith('actions/'))[1], { ref: 'actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce', comment: 'v7.2.0' })
  for (const { ref, comment } of uses.filter(use => use.ref.startsWith('actions/'))) {
    assert.match(ref, /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(comment, /^v\d+\.\d+\.\d+$/)
  }
  assert.equal(uses.filter(use => !use.ref.startsWith('actions/')).every(use => use.ref === './.github/workflows/ci.yml' && use.comment === ''), true, 'only the trusted local reusable workflow may be referenced without a SHA')
  assert.equal(/\buses:\s*actions\/[^\s#]+@(?![0-9a-f]{40}\b)/.test(workflow), false, 'mutable or short Action refs are forbidden')
})

test('workflow uses hardened checkout, fixed Node tooling, and scoped credentials', () => {
  assert.match(workflow, /persist-credentials: false/)
  assert.match(workflow, /node-version: '22\.18\.0'/)
  assert.match(pkg.engines.node, />=22\.18\.0/)
  assert.match(workflow, /package-manager-cache: false/)
  assert.match(workflow, /registry-url: 'https:\/\/registry\.npmjs\.org'/)
  assert.equal(/^[ \t]+cache:/m.test(workflow), false, 'no lockfile-based cache is configured')
  assert.equal((workflow.match(/GH_TOKEN:/g) ?? []).length, 1)
  assert.match(workflow, /GH_TOKEN: \$\{\{ github\.token \}\}/)
  assert.match(workflow, /npm ci --ignore-scripts --no-audit --no-fund/)
  assert.match(workflow, /npm install --global npm@11\.16\.0 --no-audit --no-fund/)
  assert.equal(/NPM_TOKEN|NODE_AUTH_TOKEN|secrets\./.test(workflow), false, 'neither npm tokens nor long-lived repository secrets are referenced')
  assert.equal(/pull_request_target/.test(workflow), false)
})

test('pipeline gates publishing on the reusable CI job and emits DSH-compatible release assets', () => {
  assert.match(workflow, /^  release:\n    name: Validate and publish release\n    needs: verify\n/m)
  assert.equal(/\bnpm run check\b/.test(workflow), false, 'validation is owned by the reusable CI workflow, not duplicated in the publishing job')
  assert.equal(/\bnpm test\b/.test(workflow), false, 'tests are owned by the reusable CI workflow, not duplicated in the publishing job')
  assert.equal(workflow.includes('npm publish') && workflow.includes('gh release create'), true)
  const steps = [
    'Install locked dependencies',
    'Verify tag, version, and release notes',
    'Pack versioned tarball and checksums',
    'Install pinned npm CLI for trusted publishing',
    'Publish GitHub Release',
    'Publish to npm',
  ]
  let previous = -1
  for (const step of steps) {
    const index = workflow.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.match(workflow, /npm pack --pack-destination dist --json/)
  assert.match(workflow, /^[ \t]+'LICENSE',$/m)
  assert.match(workflow, /^[ \t]+'lib\/config\.js',$/m)
  assert.match(workflow, /TGZ="\$\{PACKAGE_NAME\}-\$\{VERSION\}\.tgz"/)
  assert.match(workflow, /sha256sum "\$\{TGZ\}" > SHA256SUMS\.txt/)
  assert.match(workflow, /gh release create "\$TAG"/)
  assert.match(workflow, /gh release view "\$TAG" --repo "\$GITHUB_REPOSITORY" --json assets --jq '\.assets\[\]\.name'/)
  assert.match(workflow, /already exists with the expected assets; verifying instead of recreating/)
  assert.match(workflow, /"dist\/\$\{TGZ\}" \\\n\s+"dist\/SHA256SUMS\.txt"/)
  assert.ok(workflow.indexOf('- name: Publish GitHub Release') < workflow.indexOf('- name: Publish to npm'), 'npm publish runs only after GitHub Release creation/verification')
  assert.match(workflow, /--repo "\$GITHUB_REPOSITORY"/)
  assert.match(workflow, /--verify-tag/)
  assert.match(workflow, /--notes-file "\$NOTES_FILE"/)
  assert.match(workflow, /--prerelease/)
  assert.match(workflow, /--latest/)
  assert.match(workflow, /id-token: write/)
  assert.match(workflow, /flags=\(--access public\)/)
  assert.match(workflow, /flags\+=\(--tag next\)/)
  assert.match(workflow, /npm publish "dist\/\$\{TGZ\}" --registry "\$REGISTRY" "\$\{flags\[@\]\}"/)
  assert.match(workflow, /already published; verifying registry metadata instead of republishing/)
  assert.match(workflow, /npm view "\$\{PACKAGE_NAME\}@\$\{VERSION\}" version dist\.tarball dist\.integrity --registry "\$REGISTRY" --json/)
  assert.equal(/softprops|create-release|action-gh-release/.test(workflow), false, 'publishing uses the runner-provided gh and npm CLIs, not third-party release Actions')
  assert.equal(workflow.includes('set -euo pipefail'), true)
})

test('tag guard requires v-prefixed SemVer matching package.json and an existing notes file', () => {
  assert.equal(pkg.version, '0.1.3')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0')
  assert.match(pkg.version, /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/)
  assert.match(workflow, /\[\[ "\$TAG" != "v\$\{VERSION\}" \]\]/)
  assert.match(workflow, /NOTES_FILE="docs\/releases\/\$\{VERSION\}\.md"/)
  assert.match(workflow, /\[\[ ! -s "\$NOTES_FILE" \]\]/)
  for (const version of ['0.1.0', '0.1.1', '0.1.2']) {
    assert.equal(existsSync(path.join(root, `docs/releases/${version}.md`)), true, `${version} release notes remain available`)
  }
  const notes = read(`docs/releases/${pkg.version}.md`)
  assert.equal(notes.split('\n')[0], `# dsh-model-rollcall v${pkg.version}`)
  assert.match(notes, /2026-12-25/)
  assert.match(notes, new RegExp(`dsh-model-rollcall-${pkg.version.replaceAll('.', '\\.')}\\.tgz`))
  assert.match(notes, /SHA256SUMS\.txt/)
  assert.match(notes, />=0\.4\.0-alpha\.1 <=0\.5\.0/)
  assert.match(notes, /0\.5\.1/)
  assert.match(notes, /dsh-model-rollcall@0\.1\.3/)
  assert.match(notes, /Trusted Publishing/)
  assert.match(notes, /npm publish --dry-run --access public/)
  assert.ok(notes.trimEnd().endsWith('[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)'))
})

test('README documents the tag contract and local build outputs are ignored', () => {
  const readme = read('README.md')
  assert.match(readme, /## 从 npm 安装/)
  assert.match(readme, /## 从 GitHub Release 安装/)
  assert.match(readme, /## 发布/)
  assert.match(readme, /v<version>/)
  assert.match(readme, /SHA256SUMS\.txt/)
  assert.match(readme, /完整提交 SHA/)
  assert.match(readme, /dsh plugin --profile desktop add dsh-model-rollcall@0\.1\.3/)
  assert.match(readme, /dsh plugin --profile web add dsh-model-rollcall@0\.1\.3/)
  assert.match(readme, /dsh plugin --profile desktop add \$url/)
  assert.match(readme, /dsh plugin --profile web add \$url/)
  assert.match(readme, /两个 profile 互相独立/)
  assert.match(readme, /Trusted publishing/)
  assert.match(readme, /npm@11\.16\.0/)
  assert.equal(existsSync(path.join(root, '.github/workflows/release.yml')), true)
  const ignore = read('.gitignore').split(/\r?\n/)
  for (const entry of ['node_modules/', 'dist/', '*.tgz']) assert.ok(ignore.includes(entry), entry)
})
