# dsh-model-rollcall · 模型点名

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![Release workflow](https://img.shields.io/github/actions/workflow/status/ljxme/dsh-model-rollcall/release.yml?label=release%20workflow&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/actions/workflows/release.yml) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

给 DeepSeek Harness（DSH）的“设置 → 模型”页面加一个模型可用性检测面板：对已保存提供商下勾选的模型逐个发送一条最小的真实生成请求，看看哪些模型真的能应答。

> 兼容声明：DSH `>=0.4.0-alpha.1 <=0.5.0`（含 `0.5.0`，不含 `0.5.1` 及之后）。功能基于运行中的 `0.4.0-alpha.1` 开发与验证；上界是声明的兼容范围，尚未对每个未来版本逐一实机验证。

## 界面位置

受 DSH 目前开放的客户端槽位限制，面板注册在官方的 `settings.models.footer` 扩展区，位于 **设置 → 模型** 页面的提供商卡片和“添加模型提供商”区域之后。它不在“获取可用模型”按钮旁边，也不读取或改写官方表单的草稿；检测对象是**已保存且当前可路由的提供商及其模型列表**。要检测新提供商，请先保存它，再到页面底部点击 **检测可用模型**。

## 检测语义

- **真实调用**：经宿主 `llm.stream()` 走该提供商已注册的适配器、凭证和网络路径，请求内容只有一条极短的纯文本提示，输出上限 16 token，不附加系统提示或工具。
- **可用**：在超时内拿到了正常的终端完成状态（包括因输出上限而停止）。界面同时显示耗时；重试过或返回了用量时也一并显示。
- **不可用**：明确的模型级问题（模型不存在、已下线、无权限等），或提供商级问题（认证失败、余额/额度不足等）。
- **无法确认**：限流、超时、上游 5xx、传输中断、空响应或格式异常等不足以判定模型不可用的结果。
- **未检测**：用户取消，或同一批次已因提供商级错误中止，排队中的模型不会继续发送请求。取消只影响尚未返回的请求。
- **重试**：仅对限流、超时、5xx、传输中断、空响应等瞬时/不确定错误自动重试一次，间隔 750 ms；认证、额度、模型不存在等确定性错误不重试。
- **超时**：每次尝试 30 秒；默认同时检测 3 个模型。
- **提供商级闸门**：遇到认证失败或额度不足等提供商级错误时，前端立即中止整批并取消在途请求，提示其余模型未继续检测。HTTP 403 按模型级权限问题处理，不会直接中止整批；上游若只返回通用的 403 分类，则显示为不可用。

## 成本与边界

- 每次检测都会产生真实的模型调用，可能计费；即使被限流或超时，提供方也可能已经记录了部分用量。界面会在发送前提示。
- 只探测当前 LLM 注册表中已注册的路由。需要登录、密钥或自定义请求头的已保存提供商由 DSH 原有适配器处理；插件不接收、不显示也不记录 API Key。
- 插件不修改模型提供商配置、凭证或模型列表；结果只在当前页面会话内存在，离开页面即清空，不写入磁盘。
- 默认不勾选名称明显属于嵌入、重排、审核、语音、图像/视频生成等用途的模型；这只是按名称的启发式判断，可能多勾或漏勾。无论是否非对话类，最终都可能调用失败并显示为不可用或无法确认。
- 仅适用于支持正常文本生成的模型；“通过检测”不等于模型具备工具调用、视觉、JSON 等特定能力，也不代表质量或速度排名。
- 某些代理/中转会对未知模型返回 200 但内容异常，或把错误包装成普通文本；这类情况适配器可能视为正常完成。本插件以 DSH 适配器返回的终端状态为准。

## 使用

1. 在 DSH 插件页添加本地插件目录 `dsh-model-rollcall`，确认启用后在新的或已打开的会话中进入 **设置 → 模型**。
2. 滚动到页面底部的 **模型点名** 面板，选择已保存的提供商。
3. 按需勾选模型（“全选 / 清空”作用于该提供商全部模型，筛选框只影响显示）。点击 **检测可用模型**。
4. 查看逐模型状态、耗时与结果汇总；检测中可点击 **取消检测**。

## 从 npm 安装

`0.1.3` 起插件同时发布到 npm registry，可以直接按包名和精确版本安装：

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.1.3

# dsh web（浏览器访问的 Web 入口）
dsh plugin --profile web add dsh-model-rollcall@0.1.3
```

`--profile` 决定安装到哪个运行入口对应的 profile，两个 profile 互相独立：只用 DSH Desktop 就装 `desktop`，只用 `dsh web` 就装 `web`；两边都用则分别安装。版本号固定到 `0.1.3`，避免不同时间安装到不同内容。安装后重新打开对应入口；如果在运行中的 Web 页面没有立即出现，重启 `dsh web` 或刷新页面。

## 从 GitHub Release 安装

[Releases](https://github.com/ljxme/dsh-model-rollcall/releases) 中的稳定版本同时提供带版本号的 `dsh-model-rollcall-<version>.tgz` 和 `SHA256SUMS.txt`，适合离线安装或核对构建来源。下载后先核对 tarball 的 SHA-256，再通过 DSH 的官方插件安装通道添加；带预发布后缀的版本会被工作流标记为 prerelease，不属于稳定版。

```powershell
$version = "0.1.3"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

## 发布

版本标签必须是与 [package.json](package.json) 的 `version` 完全对应的 `v<version>`（例如 `v0.1.3`）。发布说明保存在 `docs/releases/<version>.md`，工作流也会检查该文件存在。

推送标签后，[.github/workflows/release.yml](.github/workflows/release.yml) 会依次：

1. 校验标签与包版本一致、运行语法检查和全部测试。
2. 用 `npm pack` 生成唯一一个带版本号的 `.tgz`，核对包身份与运行时文件清单，排除测试、工作流和文档。
3. 将同一份 `.tgz` 发布到 npm registry：稳定版走默认 `latest` 标签，带 `-` 后缀的预发布版走 `next`；若该精确版本已存在则核验注册表元数据并跳过重复发布。
4. 生成 `SHA256SUMS.txt` 并发布 GitHub Release，附带该 `.tgz` 与校验文件；稳定版标记为 latest，带 `-` 后缀的预发布版本标记为 prerelease。

npm 发布使用 GitHub Actions OIDC Trusted Publishing，不保存 `NPM_TOKEN` 或长期 npm 凭据。工作流只响应 `v*` 标签推送，顶层权限仅为 `contents: read`，发布 job 才申请 `contents: write` 与 `id-token: write`；使用的官方 Action 固定到完整提交 SHA，并显式固定支持 OIDC 的 `npm@11.16.0`。`gh` 使用 job 作用域的短期 `GITHUB_TOKEN`。

首次创建 npm 包时，维护者需要先在本机用有发布权限的 npm 账号手动发布一次，然后在 npmjs.com 的该包 **Settings → Trusted publishing** 添加 GitHub Actions 发布者：Organization or user 填 `ljxme`，Repository 填 `dsh-model-rollcall`，Workflow filename 填 `release.yml`，并在 Allowed actions 中允许 `npm publish`。配置完成后，后续版本标签由工作流自动同步到 npm，并生成 provenance。

## 许可证

本项目采用 [MIT License](LICENSE)，版权声明为 `Copyright (c) 2026 ljxme`。发布的版本化 tarball 随包携带同一份 `LICENSE`，`package.json` 声明 `"license": "MIT"`。

## 开发与验证

无运行时 npm 依赖，不需要构建，直接发布源码形式的 ESM Host 入口和浏览器 Client 文件。

```powershell
npm test    # node --test，覆盖分类、重试、超时、取消、路由与客户端批处理
npm run check   # node --check 语法检查
```

主要文件：

| 路径 | 作用 |
| --- | --- |
| `index.js`、`lib/host.js` | Cordis Host 入口，注册两条本地路由并随插件卸载释放 |
| `lib/probe.js` | 最小真实请求、错误分类、单次重试、超时/取消、诊断脱敏 |
| `lib/catalog.js` | 只读模型目录投影与非对话类启发式标记 |
| `lib/http.js`、`lib/routes.js` | 本机 POST/GET 路由、媒体类型/JSON/长度校验、JSON 错误与 HTTP 响应 |
| `client.js` | 浏览器端 React 面板、双语字典、并发调度、进度和结果展示 |
| `locale/*.json`、`icon.svg` | 插件管理器显示元数据与原创图标 |

本机路由默认为 DSH `webServer` 的受认证路由，只接受 `GET /dsh-model-rollcall/catalog` 与 `POST /dsh-model-rollcall/probe`。请求体最大 16 KiB，仅接受 `application/json`；`provider` 必须是当前已注册路由，`model` 需为 1–256 字符。响应不缓存，错误消息仅在诊断字段中返回，并做常见密钥模式脱敏与长度截断。
