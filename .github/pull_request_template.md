<!--
感谢贡献！请任选中文或英文填写，无需重复翻译，并保留各节的双语标题。
Thanks for contributing! Answer in either Chinese or English; do not duplicate content or remove the bilingual headings.
请先阅读行为准则与开发指南：CODE_OF_CONDUCT.md
Read the Code of Conduct and Developer Guide first: CODE_OF_CONDUCT.md
-->

## 摘要 / Summary

<!-- 这个 PR 改了什么，为什么需要它？ / What does this PR change, and why is it needed? -->

## 关联 Issue / Related Issues

<!-- 例如 Closes #123；没有关联 issue 请写 N/A。 / For example, Closes #123. Write N/A when there is no related issue. -->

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
- [ ] 变更范围集中，没有无关重构或格式噪声 / The change is focused and contains no unrelated refactors or formatting noise
- [ ] 测试覆盖了新的行为结果及相关错误或边界路径（如适用）/ Tests cover the new outcome and relevant error or boundary paths where applicable
- [ ] 未包含密钥、令牌、私有提供商信息、账号数据或未脱敏日志 / No secrets, tokens, private provider information, account data, or unredacted logs are included
