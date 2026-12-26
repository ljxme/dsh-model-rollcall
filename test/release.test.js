import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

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
  assert.equal(
    (workflow.match(/^[ \t]+permissions:/gm) ?? []).length,
    3,
    'the verify, release, and npm jobs each declare bounded permissions',
  )
  assert.match(
    workflow,
    /^  verify:\n    name: Verify tagged source\n    uses: \.\/\.github\/workflows\/ci\.yml\n    permissions:\n      contents: read\n/m,
  )
  assert.match(workflow, /^    permissions:\n      contents: write\n    steps:/m)
  assert.equal((workflow.match(/contents: write/g) ?? []).length, 1)
  assert.equal(
    workflow.includes('id-token: write'),
    false,
    'npm OIDC/token permissions belong only to the separate npm workflow',
  )
  assert.equal(workflow.includes('write-all'), false)
  assert.match(workflow, /^concurrency:\n  group: release-\$\{\{ github\.ref \}\}\n  cancel-in-progress: false\n/m)
  assert.match(workflow, /^    runs-on: ubuntu-latest$/m)
  assert.match(workflow, /^    timeout-minutes: 15$/m)
})

test('every third-party Action in release is official and pinned to a full verified commit SHA', () => {
  const uses = [...workflow.matchAll(/^\s*uses:\s*([^\s#]+)\s*(?:#\s*(.+))?$/gm)].map(match => ({
    ref: match[1],
    comment: (match[2] ?? '').trim(),
  }))
  const actions = uses.filter(use => use.ref.startsWith('actions/'))
  assert.equal(actions.length, 2)
  for (const { ref, comment } of actions) {
    assert.match(ref, /^actions\/(?:checkout|setup-node)@[0-9a-f]{40}$/)
    assert.match(comment, /^v\d+\.\d+\.\d+$/)
  }
  assert.equal(
    uses
      .filter(use => !use.ref.startsWith('actions/'))
      .every(
        use =>
          ['./.github/workflows/ci.yml', './.github/workflows/publish-npm.yml'].includes(use.ref) && use.comment === '',
      ),
    true,
    'only trusted local reusable workflows may be referenced without a SHA',
  )
  assert.equal(
    /\buses:\s*actions\/[^\s#]+@(?![0-9a-f]{40}\b)/.test(workflow),
    false,
    'mutable or short Action refs are forbidden',
  )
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
  assert.equal(
    /NPM_TOKEN|NODE_AUTH_TOKEN/.test(workflow.split('  npm:\n')[0]),
    false,
    'publishing credentials are not exposed to the release-creation job',
  )
  assert.equal(
    workflow.includes('registry-url'),
    false,
    'the release-creation job does not configure npm authentication',
  )
  assert.equal(/pull_request_target/.test(workflow), false)
})

test('release job validates, packs, and creates GitHub Release before calling the npm workflow', () => {
  assert.match(workflow, /^  release:\n    name: Validate and publish release\n    needs: verify\n/m)
  assert.match(
    workflow,
    /^  npm:\n    name: Publish npm package\n    needs:\n      - verify\n      - release\n    uses: \.\/\.github\/workflows\/publish-npm\.yml\n    with:\n      tag: \$\{\{ github\.ref_name \}\}\n    secrets:\n      NPM_TOKEN: \$\{\{ secrets\.NPM_TOKEN \}\}\n    permissions:\n      contents: read\n/m,
  )
  assert.equal(/\bnpm run check\b/.test(workflow), false, 'validation is owned by the reusable CI workflow')
  assert.equal(/\bnpm test\b/.test(workflow), false, 'tests are owned by the reusable CI workflow')
  assert.equal(workflow.includes('npm publish'), false, 'npm publishing is delegated to publish-npm.yml')
  const steps = [
    'Install locked dependencies',
    'Verify tag and version',
    'Pack versioned tarball and checksums',
    'Publish GitHub Release',
  ]
  let previous = -1
  for (const step of steps) {
    const index = workflow.indexOf(`- name: ${step}`)
    assert.ok(index > previous, `${step} should exist after the previous step`)
    previous = index
  }
  assert.ok(
    workflow.indexOf('  npm:\n') > workflow.indexOf('- name: Publish GitHub Release'),
    'npm job depends on the completed release job',
  )
  assert.match(workflow, /npm pack --pack-destination dist --json/)
  assert.match(workflow, /^[ \t]+'LICENSE',$/m)
  assert.match(workflow, /^[ \t]+'lib\/config\.js',$/m)
  assert.match(workflow, /^[ \t]+'lib\/save\.js',$/m)
  assert.match(workflow, /TGZ="\$\{PACKAGE_NAME\}-\$\{VERSION\}\.tgz"/)
  assert.match(workflow, /sha256sum "\$\{TGZ\}" > SHA256SUMS\.txt/)
  assert.match(workflow, /gh release create "\$TAG"/)
  assert.match(
    workflow,
    /gh release view "\$TAG" --repo "\$GITHUB_REPOSITORY" --json isDraft,isPrerelease,body,assets > dist\/release\.json/,
  )
  assert.match(workflow, /jq -e --argjson prerelease "\$expected_prerelease" --arg tgz "\$TGZ"/)
  assert.match(workflow, /\.isDraft == false/)
  assert.match(workflow, /\.isPrerelease == \$prerelease/)
  assert.match(workflow, /\(\(\.body \/\/ ""\) \| length > 0\)/)
  assert.match(workflow, /releases\/latest/)
  assert.match(
    workflow,
    /gh release download "\$TAG" --repo "\$GITHUB_REPOSITORY" --pattern "\$TGZ" --pattern "SHA256SUMS\.txt" --dir dist\/existing-release --clobber/,
  )
  assert.match(workflow, /cmp -s "dist\/\$\{TGZ\}" "dist\/existing-release\/\$\{TGZ\}"/)
  assert.match(workflow, /cmp -s "dist\/SHA256SUMS\.txt" "dist\/existing-release\/SHA256SUMS\.txt"/)
  assert.match(workflow, /already exists with matching state and rebuilt assets; verifying instead of recreating/)
  assert.match(workflow, /"dist\/\$\{TGZ\}" \\\n\s+"dist\/SHA256SUMS\.txt"/)
  assert.match(workflow, /--repo "\$GITHUB_REPOSITORY"/)
  assert.match(workflow, /--verify-tag/)
  assert.match(workflow, /--title "\$TAG" \\\n\s+--generate-notes \\\n\s+"\$\{flags\[@\]\}"/)
  assert.equal(
    workflow.includes('--notes-file'),
    false,
    'release notes are generated natively instead of read from a handwritten file',
  )
  assert.equal(workflow.includes('NOTES_FILE'), false)
  assert.match(workflow, /--prerelease/)
  assert.match(workflow, /--latest/)
  assert.equal(
    /softprops|create-release|action-gh-release/.test(workflow),
    false,
    'release creation uses the runner-provided gh CLI, not third-party Actions',
  )
  assert.equal(workflow.includes('set -euo pipefail'), true)
})

test('tag guard requires v-prefixed SemVer matching package.json without handwritten release notes', () => {
  assert.equal(pkg.version, '0.6.2')
  assert.equal(pkg.license, 'MIT')
  assert.equal(pkg.engines.dsh, '>=0.4.0-alpha.1 <=0.5.0')
  assert.match(pkg.version, /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.-]+)?$/)
  assert.match(workflow, /\[\[ "\$TAG" != "v\$\{VERSION\}" \]\]/)
  assert.equal(
    workflow.includes('NOTES_FILE="docs/releases/${VERSION}.md"'),
    false,
    'the workflow does not require a handwritten notes file',
  )
  assert.equal(workflow.includes('Missing release notes'), false)
  assert.equal(workflow.includes('notes_file='), false)
  assert.equal(existsSync(path.join(root, 'docs/releases')), false, 'no handwritten release-note archive is kept')
})

test('GitHub native release-note generation is configured by merged-PR labels in priority order', () => {
  const configPath = '.github/release.yml'
  assert.equal(existsSync(path.join(root, configPath)), true)
  const config = read(configPath)
  assert.equal(config.includes('\t'), false, 'release.yml uses spaces for YAML indentation')
  assert.match(config, /^changelog:\n/m)
  const excludeMatch = config.match(/^  exclude:\n    labels:\n((?:      - .+\n)+)  categories:\n/m)
  assert.ok(excludeMatch, 'excluded maintenance labels are declared before categories')
  const excluded = [...excludeMatch[1].matchAll(/^      - (.+)$/gm)].map(match => match[1])
  assert.deepEqual(excluded, ['skip-release-notes', 'duplicate', 'invalid', 'wontfix'])
  const categories = [...config.matchAll(/^    - title: "([^"]+)"\n      labels:\n((?:        - .+\n)+)/gm)].map(
    match => ({
      title: match[1],
      labels: [...match[2].matchAll(/^        - (.+)$/gm)].map(label => label[1]),
    }),
  )
  assert.deepEqual(categories, [
    { title: '破坏性变更 / Breaking Changes', labels: ['breaking-change'] },
    { title: '新功能 / Features', labels: ['enhancement'] },
    { title: '错误修复 / Bug Fixes', labels: ['bug'] },
    { title: '无障碍 / Accessibility', labels: ['accessibility'] },
    { title: '文档 / Documentation', labels: ['documentation'] },
    { title: '其他变更 / Other Changes', labels: ['"*"'] },
  ])
  assert.equal(categories.at(-1).labels[0], '"*"', 'the wildcard catch-all must be last')
  assert.match(workflow, /--generate-notes/)
  assert.equal(workflow.includes('--notes-file'), false)
  const developer = read('CODE_OF_CONDUCT.md')
  assert.match(developer, /### Auto-generated release notes/)
  assert.match(developer, /gh release create --generate-notes/)
  assert.match(developer, /summarizes merged pull requests and contributors since the previous release/)
  assert.match(developer, /Category order matters/)
  assert.match(
    developer,
    /breaking changes \(`breaking-change`\), features \(`enhancement`\), bug fixes \(`bug`\), accessibility \(`accessibility`\), documentation \(`documentation`\), then everything else through `"\*"`/,
  )
  assert.match(developer, /PRs labeled `skip-release-notes`, `duplicate`, `invalid`, or `wontfix` are excluded/)
  assert.equal(
    developer.includes('docs/releases/'),
    false,
    'developer guide references no handwritten release-note archive',
  )
  assert.equal(developer.includes('Release notes must exist at `docs/releases/'), false)
  const agents = read('AGENTS.md')
  assert.match(agents, /同时给 PR 设置实际类型标签/)
  assert.match(agents, /纯发布准备或其他不应进入用户变更列表的 PR 在合并前加 `skip-release-notes`/)
  assert.match(agents, /不要为新版本手写 `docs\/releases\/<version>\.md`/)
  assert.match(agents, /仓库也不保留这类手写档案/)
  assert.match(agents, /gh release create --generate-notes/)
  assert.match(agents, /发布后核对正文非空、分类正确、预期合并 PR 与贡献者齐全/)
  const prTemplate = read('.github/pull_request_template.md')
  assert.match(prTemplate, /bug \/ enhancement \/ documentation \/ accessibility/)
  assert.match(prTemplate, /破坏性变更额外加 breaking-change/)
  assert.match(prTemplate, /skip-release-notes/)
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
    assert.match(content, /dsh plugin --profile desktop add dsh-model-rollcall@0\.6\.2/)
    assert.match(content, /dsh plugin --profile web add dsh-model-rollcall@0\.6\.2/)
    assert.match(content, /\$version = "0\.6\.2"/)
    assert.match(content, /dsh plugin --profile desktop add \$url/)
    assert.match(content, /dsh plugin --profile web add \$url/)
    assert.equal(content.includes('CODE_OF_CONDUCT'), false)
  }
  assert.match(readme, /desktop` and `web` profiles are independent/)
  assert.match(zh, /`desktop` 与 `web` 是两个独立的 profile/)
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
