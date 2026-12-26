import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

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
  assert.match(agents, /AI 自己创建 issue 时同样必须遵循仓库的 issue 模板，不能因为通过 `gh` CLI 或 API 提交就改用自由格式/)
  assert.match(agents, /创建前先读.*`bug_report\.yml`、`feature_request\.yml` 与 `config\.yml`/)
  assert.match(agents, /缺陷报告使用标题前缀 `\[Bug\] ` 和 `bug` 标签/)
  assert.match(agents, /功能建议使用标题前缀 `\[Feature\] ` 和 `enhancement` 标签/)
  for (const field of ['提交前确认', '问题区域', '环境', '相关提供商上下文（可选）', '复现步骤', '预期行为', '实际行为', '补充信息（可选）']) {
    assert.ok(agents.includes(field), `bug template field ${field} is required in AGENTS.md`)
  }
  for (const field of ['建议区域', '要解决的问题', '期望解决方案', '替代方案（可选）', '补充信息（可选）']) {
    assert.ok(agents.includes(field), `feature template field ${field} is required in AGENTS.md`)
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
    /破坏性变更提升 minor（例如 `0\.2\.0` 到 `0\.3\.0`）/,
    /已发布版本和标签不可改写/,
    /发包前确认用户已明确授权本次版本发布/,
    /`Publish npm` 的 `workflow_dispatch` 重试并传入完整标签/,
    /验证已发布的精确版本，不重复发布/,
  ]) {
    assert.match(agents, rule)
  }
  for (const command of ['git status --short --branch', 'npm ci --ignore-scripts', 'npm run check', 'npm test', 'npm pack --dry-run --json', 'npm publish --dry-run --access public']) {
    assert.ok(agents.includes(command), `pre-release command ${command}`)
  }
  assert.match(agents, /`Release`、`Publish npm` 和 `main` 推送 CI 的实际结论/)
})
