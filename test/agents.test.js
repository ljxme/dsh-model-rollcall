import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const read = relative => readFileSync(path.join(root, relative), 'utf8')
const agents = read('AGENTS.md')
const developer = read('CODE_OF_CONDUCT.md')

test('AI development workflow is ordered from issue intake through release verification', () => {
  assert.match(agents, /^# AGENTS\.md：项目级 AI 开发与发布规范$/m)
  const stages = [
    '## 1. 先查或先提 Issue',
    '## 2. 查或提 PR 并实现',
    '## 3. 验收 PR 并回查 Issue',
    '## 4. 合并与关联收口',
    '## 5. 合并后验收检查',
    '## 6. 更新检查',
    '## 7. 发包前检查',
    '## 8. 最终发包与发布后核对',
  ]
  let previous = -1
  for (const stage of stages) {
    const index = agents.indexOf(stage)
    assert.ok(index > previous, `${stage} appears in workflow order`)
    previous = index
  }
  assert.match(agents, /查\/提 issue → 查\/提 PR → 验收 PR 并回查 issue → 合并与关联收口/)
  assert.match(agents, /→ 合并后验收检查 → 更新检查 → 发包前检查 → 最终发包与发布后核对/)
})

test('project guide and developer guide link to each other in both directions', () => {
  assert.match(agents, /\[Code of Conduct and Developer Guide\]\(CODE_OF_CONDUCT\.md\)/)
  assert.match(developer, /\[AGENTS\.md\]\(AGENTS\.md\)/)
  assert.match(developer, /AI coding agents and maintainers must also follow \[AGENTS\.md\]\(AGENTS\.md\)/)
  assert.match(developer, /^\| `AGENTS\.md` \| Project-level AI collaboration workflow:/m)
  assert.match(developer, /It links back here for conduct and engineering authority/)
  assert.match(agents, /开发指南定义行为准则、工程标准、运行时边界和发布工作流的实现细节/)
})

test('AI-created issues must follow the repository issue forms instead of free-form submission', () => {
  assert.match(
    agents,
    /AI 自己创建 issue 时同样必须遵循仓库的 issue 模板，不能因为通过 `gh` CLI 或 API 提交就改用自由格式/,
  )
  assert.match(agents, /创建前先读.*`bug_report\.yml`、`feature_request\.yml` 与 `config\.yml`/)
  assert.match(agents, /缺陷报告使用标题前缀 `\[Bug\] ` 和 `bug` 标签/)
  assert.match(agents, /功能建议使用标题前缀 `\[Feature\] ` 和 `enhancement` 标签/)
  for (const field of [
    '提交前确认',
    'AI 使用程度自查',
    'AI 使用说明（可选）',
    '最新仓库自查',
    '关联的 Issue 或 PR',
    '问题区域',
    '本地环境自查',
    '相关提供商上下文（可选）',
    '复现步骤',
    '预期行为',
    '实际行为',
    '补充信息（可选）',
  ]) {
    assert.ok(agents.includes(field), `bug template field ${field} is required in AGENTS.md`)
  }
  for (const field of [
    'AI 使用程度自查',
    '最新仓库自查',
    '关联的 Issue 或 PR',
    '建议区域',
    '本地环境自查',
    '要解决的问题',
    '期望解决方案',
    '替代方案（可选）',
    '补充信息（可选）',
  ]) {
    assert.ok(agents.includes(field), `feature template field ${field} is required in AGENTS.md`)
  }
  for (const field of [
    '摘要',
    '关联的 Issue 或 PR',
    'AI 使用自查',
    '本地环境自查与最新仓库确认',
    '兼容性与风险',
    '文档与生成物状态',
  ]) {
    assert.ok(agents.includes(field), `PR template field ${field} is required in AGENTS.md`)
  }
  assert.match(agents, /保留模板要求的双语字段标签、顺序、必填项和隐私确认/)
  assert.match(agents, /不提交空白自由格式 issue/)
  const bug = read('.github/ISSUE_TEMPLATE/bug_report.yml')
  const feature = read('.github/ISSUE_TEMPLATE/feature_request.yml')
  const config = read('.github/ISSUE_TEMPLATE/config.yml')
  assert.match(bug, /^title: "\[Bug\] "$/m)
  assert.match(bug, /^labels:\n  - bug$/m)
  assert.match(feature, /^title: "\[Feature\] "$/m)
  assert.match(feature, /^labels:\n  - enhancement$/m)
  assert.match(config, /^blank_issues_enabled: false$/m)
})

test('workflow guide preserves authorization, evidence, protected-main, and release recovery rules', () => {
  for (const rule of [
    /每次更新先走分支和 PR，不直接推 `main`/,
    /不得关闭、绕过或规避保护/,
    /合并 PR、推送发布标签、发布 npm 或修改仓库设置属于对外动作，仅在用户明确要求或已授权端到端交付时执行/,
    /不编造测试、CI、发布或实机验证结果/,
    /使用 GitHub 关闭关键字关联 issue/,
    /PR 正文保留对应 `Closes #N`，形成 issue 与 PR 的双向可追踪关系/,
    /PR CI 成功不能替代合并后的检查/,
    /桌面 profile 中已安装的插件与仓库 `main` 是独立状态/,
    /也不改写任何已发布标签或版本/,
    /发布元数据已合并但标签和包都尚未发布时若发现递增选错，必须在打标签前停止/,
    /发包前确认用户已明确授权本次版本发布/,
    /`Publish npm` 的 `workflow_dispatch` 重试并传入完整标签/,
    /验证已发布的精确版本，不重复发布/,
  ]) {
    assert.match(agents, rule)
  }
  for (const command of [
    'git status --short --branch',
    'npm ci --ignore-scripts',
    'npm run check',
    'npm test',
    'npm pack --dry-run --json',
    'npm publish --dry-run --access public',
  ]) {
    assert.ok(agents.includes(command), `pre-release command ${command}`)
  }
  assert.match(agents, /`Release`、`Publish npm` 和 `main` 推送 CI 的实际结论/)
})

test('strict SemVer increments and the ordered 1.0.0 prerelease train are documented for maintainers and AI', () => {
  for (const rule of [
    /严格控制版本号，按实际变更集选择 SemVer，不得为提前发布或沿用旧习惯降级递增/,
    /版本格式为 `MAJOR\.MINOR\.PATCH`/,
    /\*\*MAJOR\*\*：不兼容的公开 API 修改或破坏性行为变更/,
    /`1\.5\.3` 的破坏性变更升级为 `2\.0\.0`/,
    /\*\*MINOR\*\*：向后兼容地新增功能/,
    /`1\.5\.3` 的兼容新功能升级为 `1\.6\.0`，不得作为 PATCH 发布/,
    /\*\*PATCH\*\*：仅用于向后兼容的缺陷修复或安全补丁/,
    /`1\.5\.3` 修 Bug 升级为 `1\.5\.4`/,
    /`1\.0\.0-alpha` → `1\.0\.0-beta` → `1\.0\.0-rc1` → `1\.0\.0-rc2` → `1\.0\.0`/,
    /不跳级、不换序、不重用候选标识/,
    /预发布使用 `next` 与 GitHub prerelease；只有最终 `1\.0\.0` 使用稳定版 `latest`/,
    /用户后来给出的严格版本规则优于先前指定的版本号/,
    /从 `0\.3\.0` 发布设置页这种兼容新功能必须选择 `0\.4\.0`/,
  ]) {
    assert.match(agents, rule)
  }
  for (const rule of [
    /Strict SemVer selection\.\*\* Release versions follow Semantic Versioning `MAJOR\.MINOR\.PATCH`/,
    /\*\*MAJOR\*\* increments for incompatible public API changes or breaking behavior/,
    /`1\.5\.3` → `2\.0\.0`/,
    /\*\*MINOR\*\* increments for backward-compatible new capabilities/,
    /`1\.5\.3` → `1\.6\.0`/,
    /A compatible feature release must not be published as a PATCH release/,
    /\*\*PATCH\*\* increments only for backward-compatible bug fixes or security patches/,
    /`1\.5\.3` → `1\.5\.4`/,
    /The `1\.0\.0` stabilization train follows exactly `1\.0\.0-alpha` → `1\.0\.0-beta` → `1\.0\.0-rc1` → `1\.0\.0-rc2` → `1\.0\.0`/,
    /Do not skip, reorder, or reuse a candidate identifier/,
    /Prereleases use the npm `next` tag and GitHub prerelease flag; only the final `1\.0\.0` is stable `latest`/,
    /any later strict-versioning rule from the user supersedes an earlier version number/,
    /stop before tagging, correct it through a new PR, and never rewrite published versions/,
  ]) {
    assert.match(developer, rule)
  }
})
