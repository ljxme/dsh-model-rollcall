<!--
感谢贡献！请任选中文或英文填写，无需重复翻译，并保留各节的双语标题。
Thanks for contributing! Answer in either Chinese or English; do not duplicate content or remove the bilingual headings.
请先阅读行为准则与开发指南：CODE_OF_CONDUCT.md
Read the Code of Conduct and Developer Guide first: CODE_OF_CONDUCT.md
-->

## 摘要 / Summary

<!-- 这个 PR 改了什么，为什么需要它？ / What does this PR change, and why is it needed? -->

## 关联的 Issue 或 PR / Related Issue or PR

<!--
是否关联某个 issue 或 PR？请填写关闭关键字（例如 Closes #123）、引用（例如 Refs #123）或其他相关 issue/PR 的编号或链接；没有关联请写 N/A。
Is this linked to an issue or PR? Write closing keywords (for example Closes #123), references (for example Refs #123), or numbers or links for other related issues/PRs. Write N/A when there is no related issue or PR.
-->

## 改动类型 / Type of Change

<!--
在适用项前填 x；破坏性变更请同时说明迁移方式。
除了勾选，还必须给 PR 设置仓库类型标签：bug / enhancement / documentation / accessibility；破坏性变更额外加 breaking-change；纯发布准备或其他不应进入变更列表的改动加 skip-release-notes。自动生成的 Release Notes 按这些标签分类。
Mark applicable items with x. For breaking changes, also describe migration.
Check the boxes AND apply repository labels: bug / enhancement / documentation / accessibility; add breaking-change for incompatible changes; add skip-release-notes for release preparation or other changes that should not appear in the generated changelog. Auto-generated Release Notes use these labels.
-->

- [ ] 缺陷修复 / Bug fix
- [ ] 新功能或改进 / Feature or enhancement
- [ ] 破坏性变更 / Breaking change
- [ ] 文档、模板或工程维护 / Documentation, templates, or maintenance

## 改动内容 / What Changed

<!--
请简要列出实现、文档、测试或生成物的关键变化，不要只写文件列表。
Briefly list the key implementation, documentation, test, or generated-artifact changes. Do not paste only a file list.
-->

## 验证 / Verification

<!-- 勾选已执行的项目，并在下方补充实际结果；仅文档或模板改动可勾选最后一项。 / Check what you ran and add the actual results below. Documentation- or template-only changes may check the last item instead. -->

- [ ] `npm run check` 通过 / passed
- [ ] `npm test` 通过 / passed
- [ ] 行为变更已新增或更新测试 / Added or updated tests for behavior or boundary changes
- [ ] 已在真实 DSH 中验证界面或交互变更（如适用）/ Verified UI or interaction changes in real DSH (if applicable)
- [ ] 仅文档、模板或工程元数据改动，不适用上述运行检查 / Documentation, template, or metadata-only change; runtime checks are not applicable

<!-- 实际测试数量、额外验证、截图或未覆盖的限制 / Actual test counts, extra checks, screenshots, or remaining limits -->

## AI 使用自查 / AI Usage Self-check

<!--
请勾选最符合实际的一项，并补充 AI 工具与参与范围；未使用 AI 也请勾选第一项。使用 AI 时，请人工复核事实、代码、测试结果和脱敏结果。
Check the one item that best matches reality and add the AI tools and scope. Check the first item when no AI was used. When AI was used, review facts, code, test results, and redaction yourself.
-->

- [ ] 未使用 AI / No AI used
- [ ] AI 辅助：翻译、润色、排查思路或局部代码 / AI-assisted: translation, wording, troubleshooting, or partial code
- [ ] AI 生成了主要内容，我已人工复核并运行验证 / AI drafted the main content; I reviewed it and ran the verification
- [ ] AI 代理自动提交 / Submitted automatically by an AI agent

AI 工具与参与范围 / AI tools and scope:

## 本地环境自查 / Local environment self-check

<!-- 请填写实际用于开发和验证的环境，包括 DSH 版本与操作系统；未在真实 DSH 中运行时也请如实注明。 / Fill in the environment used for development and verification, including DSH version and OS. State honestly when real DSH was not used. -->

- DSH 版本 / DSH version:
- 操作系统与版本 / OS and version:
- Node.js 版本 / Node.js version:
- DSH profile（如适用）/ DSH profile (if applicable):

## 兼容性与风险 / Compatibility and Risk

<!--
说明对支持的 DSH 版本、提供商范围、检测语义、保存写回、设置边界或凭据处理的影响。
Describe any impact on supported DSH versions, provider scope, checking semantics, save write-back, settings boundaries, or credential handling.
没有影响请写 N/A。 / Write N/A when there is no impact.
-->

## 文档与生成物 / Documentation and Generated Artifacts

- [ ] 用户可见行为或配置已同步更新 `README.md` 与 `README-zh-CN.md` / User-visible behavior or configuration is documented in both READMEs
- [ ] 已从 TypeScript 源码重新生成 `client.js` 与受影响的 `lib/*.js`，未手工编辑产物 / Regenerated `client.js` and affected `lib/*.js` from TypeScript sources without hand edits
- [ ] 不涉及用户文档或运行时产物 / Not applicable to user documentation or runtime artifacts

## 提交前检查 / Pre-submission Checklist

- [ ] 我已阅读并遵守行为准则与开发指南 / I have read and follow the Code of Conduct and Developer Guide
- [ ] 我已拉取最新仓库，PR 基于最新 `main`，或已说明分叉原因 / I pulled the latest repository and this PR is based on the latest `main`, or I explained the divergence
- [ ] 我已填写关联的 Issue 或 PR（没有则写 N/A）/ I filled in the related issue or PR (or wrote N/A)
- [ ] 我已如实填写 AI 使用自查与本地环境自查 / I filled in the AI usage self-check and local environment self-check honestly
- [ ] 变更范围集中，没有无关重构或格式噪声 / The change is focused and contains no unrelated refactors or formatting noise
- [ ] 测试覆盖了新的行为结果及相关错误或边界路径（如适用）/ Tests cover the new outcome and relevant error or boundary paths where applicable
- [ ] 未包含密钥、令牌、私有提供商信息、账号数据或未脱敏日志 / No secrets, tokens, private provider information, account data, or unredacted logs are included

<!-- 请保留下方 DSH attribution badge。 / Keep the DSH attribution badge below. -->

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness)
