import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const cjk = /[\u3400-\u9fff]/u
const english = /[A-Za-z]{3,}/

function assertBilingual(text, name) {
  assert.match(text, cjk, `${name} contains Simplified Chinese`)
  assert.match(text, english, `${name} contains English`)
}

const issueTemplates = {
  'bug_report.yml': { prefix: 'Bug', chooser: 'Bug report', label: 'bug', required: ['preflight', 'area', 'environment', 'steps', 'expected', 'actual'], optional: ['provider-context', 'diagnostics'] },
  'feature_request.yml': { prefix: 'Feature', chooser: 'Feature request', label: 'enhancement', required: ['preflight', 'area', 'problem', 'proposal'], optional: ['alternatives', 'context'] },
}

test('GitHub issue forms are bilingual, privacy-aware, and mapped to existing labels', () => {
  for (const [name, expected] of Object.entries(issueTemplates)) {
    const relative = `.github/ISSUE_TEMPLATE/${name}`
    const content = read(relative)
    assertBilingual(content, relative)
    assert.equal(content.includes('\t'), false, `${name} uses spaces for YAML indentation`)
    assert.match(content, /^name: "[^"]*[\u3400-\u9fff][^"]* \/ [^"]*[A-Za-z][^"]*"$/m, `${name} has a bilingual chooser name`)
    assert.match(content, /^description: "[^"]* \/ [^"]*"$/m, `${name} has a bilingual chooser description`)
    assert.match(content, new RegExp(`^title: "\\[${expected.prefix}\\] "$`, 'm'))
    assert.match(content, new RegExp(`^labels:\\n  - ${expected.label}$`, 'm'))
    assert.match(content, /^body:\n/m)
    assert.match(content, /^        ## 中文$/m)
    assert.match(content, /^        ## English$/m)
    assert.match(content, /^  - type: markdown$/m)
    assert.match(content, /^  - type: checkboxes$/m)
    assert.match(content, /^  - type: dropdown$/m)
    assert.match(content, /^      multiple: true$/m)
    assert.match(content, /^  - type: textarea$/m)
    assert.match(content, /required: true/)
    assert.match(content, /API keys?/i)
    assert.match(content, /tokens?/i)
    assert.match(content, /cookies?/i)
    for (const id of [...expected.required, ...expected.optional]) {
      assert.match(content, new RegExp(`^    id: ${id}$`, 'm'), `${name} declares ${id}`)
    }
    for (const phrase of [`/ ${expected.chooser}`, '/ Before submitting']) assert.ok(content.includes(phrase), `${name} bilingual label ${phrase}`)
  }
})

test('bug report captures reproducible behavior without requesting private provider data', () => {
  const bug = read('.github/ISSUE_TEMPLATE/bug_report.yml')
  for (const label of ['问题区域 / Affected area', '环境 / Environment', '复现步骤 / Steps to reproduce', '预期行为 / Expected behavior', '实际行为 / Actual behavior', '相关提供商上下文（可选） / Provider context (optional)', '补充信息（可选） / Additional context (optional)']) {
    assert.ok(bug.includes(label), label)
  }
  assert.match(bug, /DSH 版本 \/ DSH version:/)
  assert.match(bug, /dsh-model-rollcall 版本 \/ version:/)
  assert.match(bug, /不要提供 API Key、令牌、账号标识、私有 base URL 或完整配置文件/)
  assert.match(bug, /Never include API keys, tokens, account identifiers, private base URLs, or full configuration files/)
  assert.match(bug, /CODE_OF_CONDUCT\.md/)
  assert.match(bug, /不要提交公开 issue/)
  assert.match(bug, /do not open a public issue/)
  assert.equal((bug.match(/^          required: true$/gm) ?? []).length, 3, 'all preflight acknowledgements are required')
})

test('feature request asks for the problem and proposal and states the current provider scope', () => {
  const feature = read('.github/ISSUE_TEMPLATE/feature_request.yml')
  for (const label of ['建议涉及的区域 / Area of the proposal', '要解决的问题 / Problem or use case', '期望的解决方案 / Proposed solution', '考虑过的替代方案（可选） / Alternatives considered (optional)', '补充信息（可选） / Additional context (optional)']) {
    assert.ok(feature.includes(label), label)
  }
  assert.match(feature, /模型列表可在 DSH 设置中编辑的提供商/)
  assert.match(feature, /WorkBuddy/)
  assert.match(feature, /remain owned by those plugins/)
  assert.match(feature, /If your proposal changes that boundary, explain why/)
  assert.match(feature, /a technical implementation is not required/)
  assert.equal((feature.match(/^          required: true$/gm) ?? []).length, 2, 'both preflight acknowledgements are required')
})

test('issue chooser disables blank issues and links both language READMEs', () => {
  const config = read('.github/ISSUE_TEMPLATE/config.yml')
  assertBilingual(config, 'config.yml')
  assert.match(config, /^blank_issues_enabled: false$/m)
  assert.equal((config.match(/^  - name: /gm) ?? []).length, 2)
  assert.match(config, /^    url: "https:\/\/github\.com\/ljxme\/dsh-model-rollcall\/blob\/main\/README-zh-CN\.md"$/m)
  assert.match(config, /^    url: "https:\/\/github\.com\/ljxme\/dsh-model-rollcall\/blob\/main\/README\.md"$/m)
  assert.equal((config.match(/^    about: ".* \/ .*"$/gm) ?? []).length, 2)
})

test('pull request template has bilingual headings, verification, compatibility, and artifact checks', () => {
  const relative = '.github/pull_request_template.md'
  const pr = read(relative)
  assertBilingual(pr, relative)
  assert.match(pr, /^<!--/m)
  assert.match(pr, /请任选中文或英文填写/)
  assert.match(pr, /Answer in either Chinese or English/)
  const headings = [
    '摘要 / Summary',
    '关联 Issue / Related Issues',
    '改动类型 / Type of Change',
    '改动内容 / What Changed',
    '验证 / Verification',
    '兼容性与风险 / Compatibility and Risk',
    '文档与生成物 / Documentation and Generated Artifacts',
    '提交前检查 / Pre-submission Checklist',
  ]
  let previous = -1
  for (const heading of headings) {
    const index = pr.indexOf(`## ${heading}`)
    assert.ok(index > previous, `${heading} appears in order`)
    previous = index
  }
  assert.match(pr, /CODE_OF_CONDUCT\.md/)
  assert.match(pr, /`npm run check`/)
  assert.match(pr, /`npm test`/)
  assert.match(pr, /Breaking change/)
  assert.match(pr, /README\.md` 与 `README-zh-CN\.md/)
  assert.match(pr, /`client\.js` 与受影响的 `lib\/\*\.js`/)
  assert.match(pr, /还必须给 PR 设置仓库类型标签/)
  assert.match(pr, /bug \/ enhancement \/ documentation \/ accessibility/)
  assert.match(pr, /破坏性变更额外加 breaking-change/)
  assert.match(pr, /skip-release-notes/)
  assert.match(pr, /自动生成的 Release Notes 按这些标签分类/)
  assert.match(pr, /Auto-generated Release Notes use these labels/)
  assert.match(pr, /没有无关重构/)
  assert.match(pr, /No secrets, tokens, private provider information, account data, or unredacted logs/)
})
