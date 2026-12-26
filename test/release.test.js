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
  assert.equal((workflow.match(/^[ \t]+permissions:/gm) ?? []).length, 3, 'the verify, release, and npm jobs each declare bounded permissions')
  assert.match(workflow, /^  verify:\n    name: Verify tagged source\n    uses: \.\/\.github\/workflows\/ci\.yml\n    permissions:\n      contents: read\n/m)
  assert.match(workflow, /^    permissions:\n      contents: write\n    steps:/m)
  assert.equal((workflow.match(/contents: write/g) ?? []).length, 1)
  assert.equal(workflow.includes('id-token: write'), false, 'npm OIDC/token permissions belong only to the separate npm workflow')
  assert.equal(workflow.includes('write-all'), false)
  assert.match(workflow, /^concurrency:\n  group: release-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false\n/m)
  assert.match(workflow, /^    runs-on: ubuntu-latest$/m)
  assert.match(workflow, /^    timeout-minutes: 15$/m)
})

test('every third-party Action in release is official and pinned to a full verified commit SHA', () => {
  const uses = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({ ref: match[1], comment: (match[2] ?? '').trim() }))
  const actions = uses.filter(use => use.ref.startsWith('actions/'))
  assert.equal(actions.length, 2)
  for (const { ref, comment } of actions) {
    assert.match(ref, /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(comment, /^v\d+\.\d+\.\d+$/)
  }
  assert.equal(uses.filter(use => !use.ref.startsWith('actions/')).every(use => ['./.github/workflows/ci.yml', './.github/workflows/publish-npm.yml'].includes(use.ref) && use.comment === ''), true, 'only trusted local reusable workflows may be referenced without a SHA')
  assert.equal(/\buses:\s*actions\/[^\s#]+@(?![0-9a-f]{40}\b)/.test(workflow), false, 'mutable or short Action refs are forbidden')
})

test('release job uses hardened checkout, fixed Node, and bounded GitHub credentials', () => {
  assert.match(workflow, /persist-credentials: false/)
  assert.match(workflow, /node-version: '22\.18\.0'/)
  assert.match(pkg.engines.node, />=22\.18\.0/)
  assert.match(workflow, /package-manager-cache: false/)
  assert.equal(/^[ \t]+cache:/m.test(workflow), false, 'no lockfile-based cache is configured')
  assert.match(workflow, /^[ \t]+GH_TOKEN: \$\{\{ github\.token \}\}$/m)
  assert.equal((workflow.match(/GH_TOKEN:/g) ?? []).length, 1)
  assert.match(workflow, /npm ci --ignore-scripts --no-audit --no-fund/)
  assert.match(workflow, /^[ \t]+NPM_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}$/m)
  assert.equal(/NPM_TOKEN|NODE_AUTH_TOKEN/.test(workflow.split('  npm:\n')[0]), false, 'publishing credentials are not exposed to the release-creation job')
  assert.equal(workflow.includes('registry-url'), false, 'the release-creation job does not configure npm authentication')
  assert.equal(/pull_request_target/.test(workflow), false)
})

test('release job validates, packs, and creates GitHub Release before calling the npm workflow', () => {
  assert.match(workflow, /^  release:\n    name: Validate and publish release\n    needs: verify\n/m)
  assert.match(workflow, /^  npm:\n    name: Publish npm package\n    needs:\n      - verify\n      - release\n    uses: \.\/\.github\/workflows\/publish-npm\.yml\n    with:\n      tag: \$\{\{ github\.ref_name \}\}\n    secrets:\n      NPM_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}\n    permissions:\n      contents: read\n/m)
  assert.equal(/\bnpm run check\b/.test(workflow), false, 'validation is owned by the reusable CI workflow')
  assert.equal(/\bnpm test\b/.test(workflow), false, 'tests are owned by the reusable CI workflow')
  assert.equal(workflow.includes('npm publish'), false, 'npm publishing is delegated to publish-npm.yml')
  const steps = [
    'Install locked dependencies',
    'Verify tag, version, and release notes',
    'Pack versioned tarball and checksums',
    'Publish GitHub Release',
  ]
  let previous = -1
  for (const step of steps) {
    const index = workflow.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.ok(workflow.indexOf('  npm:\n') > workflow.indexOf('- name: Publish GitHub Release'), 'npm job depends on the completed release job')
  assert.match(workflow, /npm pack --pack-destination dist --json/)
  assert.match(workflow, /^[ \t]+'LICENSE',$/m)
  assert.match(workflow, /^[ \t]+'lib\/config\.js',$/m)
  assert.match(workflow, /^[ \t]+'lib\/save\.js',$/m)
  assert.match(workflow, /TGZ="\$\{PACKAGE_NAME\}-\$\{VERSION\}\.tgz"/)
  assert.match(workflow, /sha256sum "\$\{TGZ\}" > SHA256SUMS\.txt/)
  assert.match(workflow, /gh release create "\$TAG"/)
  assert.match(workflow, /gh release view "\$TAG" --repo "\$GITHUB_REPOSITORY" --json assets --jq '\.assets\[\]\.name'/)
  assert.match(workflow, /already exists with the expected assets; verifying instead of recreating/)
  assert.match(workflow, /"dist\/\$\{TGZ\}" \\\n\s+"dist\/SHA256SUMS\.txt"/)
  assert.match(workflow, /--repo "\$GITHUB_REPOSITORY"/)
  assert.match(workflow, /--verify-tag/)
  assert.match(workflow, /--notes-file "\$NOTES_FILE"/)
  assert.match(workflow, /--prerelease/)
  assert.match(workflow, /--latest/)
  assert.equal(/softprops|create-release|action-gh-release/.test(workflow), false, 'release creation uses the runner-provided gh CLI, not third-party Actions')
  assert.equal(workflow.includes('set -euo pipefail'), true)
})

test('tag guard requires v-prefixed SemVer matching package.json and an existing notes file', () => {
  assert.equal(pkg.version, '0.4.0')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0')
  assert.match(pkg.version, /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/)
  assert.match(workflow, /\[\[ "\$TAG" != "v\$\{VERSION\}" \]\]/)
  assert.match(workflow, /NOTES_FILE="docs\/releases\/\$\{VERSION\}\.md"/)
  assert.match(workflow, /\[\[ ! -s "\$NOTES_FILE" \]\]/)
  for (const version of ['0.1.0', '0.1.1', '0.1.2', '0.1.3', '0.1.4', '0.2.0', '0.3.0']) {
    assert.equal(existsSync(path.join(root, `docs/releases/${version}.md`)), true, `${version} release notes remain available`)
  }
  const notes = read(`docs/releases/${pkg.version}.md`)
  assert.equal(notes.split('\n')[0], `# dsh-model-rollcall v${pkg.version}`)
  assert.match(notes, /2026-12-26/)
  assert.match(notes, new RegExp(`dsh-model-rollcall-${pkg.version.replaceAll('.', '\\.')}\\.tgz`))
  assert.match(notes, /SHA256SUMS\.txt/)
  assert.match(notes, />=0\.4\.0-alpha\.1 <=0\.5\.0/)
  assert.match(notes, /0\.5\.1/)
  assert.match(notes, /dsh-model-rollcall@0\.4\.0/)
  assert.match(notes, /120 项测试/)
  assert.match(notes, /从 `0\.3\.0` 升至 `0\.4\.0`/)
  assert.match(notes, /MINOR|向后兼容功能版本|非破坏性/)
  assert.match(notes, /SemVer/)
  assert.equal(notes.includes('0.3.1'), false, 'the unpublished wrong version is not presented as release history')
  assert.match(notes, /settings\.section/)
  assert.match(notes, /configForms/)
  assert.match(notes, /embedInProviderCards/)
  assert.match(notes, /Standalone workbench/)
  assert.match(notes, /仅点击提供商“编辑”后才展示插件的要求尚未包含在本版/)
  assert.match(notes, /issue #14/)
  assert.match(notes, /settings\.models\.provider-card/)
  assert.match(notes, /POST \/dsh-model-rollcall\/refresh/)
  assert.match(notes, /lib\/discover\.js/)
  assert.match(notes, /17 个运行时文件/)
  assert.match(notes, /WorkBuddy/)
  assert.match(notes, /PROVIDER_NOT_EDITABLE/)
  assert.match(notes, /Trusted Publishing/)
  assert.match(notes, /npm publish --dry-run --access public/)
  assert.ok(notes.trimEnd().endsWith('[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)'))
})

test('user READMEs document installation while the developer guide owns release policy', () => {
  const readme = read('README.md')
  const zh = read('README-zh-CN.md')
  const developer = read('CODE_OF_CONDUCT.md')
  assert.match(readme, /## Installation/)
  assert.match(readme, /### npm/)
  assert.match(readme, /### GitHub Release/)
  assert.match(zh, /## 安装/)
  assert.match(zh, /### 通过 npm/)
  assert.match(zh, /### 通过 GitHub Release/)
  for (const content of [readme, zh]) {
    assert.match(content, /SHA256SUMS\.txt/)
    assert.match(content, /dsh plugin --profile desktop add dsh-model-rollcall@0\.4\.0/)
    assert.match(content, /dsh plugin --profile web add dsh-model-rollcall@0\.4\.0/)
    assert.match(content, /\$version = "0\.4\.0"/)
    assert.match(content, /dsh plugin --profile desktop add \$url/)
    assert.match(content, /dsh plugin --profile web add \$url/)
    assert.equal(content.includes('CODE_OF_CONDUCT'), false)
  }
  assert.match(readme, /desktop` and `web` profiles are independent/)
  assert.match(zh, /两个 profile 互相独立/)
  assert.match(developer, /## Release Process/)
  assert.match(developer, /v<version>/)
  assert.match(developer, /full verified commit SHA/)
  assert.match(developer, /Trusted Publishing/)
  assert.match(developer, /npm@11\.16\.0/)
  for (const workflowName of ['ci.yml', 'release.yml', 'publish-npm.yml']) {
    assert.equal(existsSync(path.join(root, '.github/workflows', workflowName)), true, workflowName)
  }
  const ignore = read('.gitignore').split(/\r?\n/)
  for (const entry of ['node_modules/', 'dist/', '*.tgz']) assert.ok(ignore.includes(entry), entry)
})
