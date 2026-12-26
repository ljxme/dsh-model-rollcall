# dsh-model-rollcall（模型点名）

[English](README.md) | 简体中文

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

模型点名是 DeepSeek Harness（DSH）的插件，用来检测模型列表可在 DSH 设置中编辑的已保存提供商是否真的返回可用内容。它在 **设置 → 模型** 页面增加一个面板，对每个选中模型发送一段最小的真实对话，按回复报告可用性和延迟，并可将通过检测的模型保存回该提供商。WorkBuddy 等由自己的插件或账号管理目录的提供商仍归各自管理，不在本插件的处理范围内。

## 环境要求

- DSH `>=0.4.0-alpha.1 <=0.5.0`。插件在 `0.4.0-alpha.1` 上开发并验证；该范围内的较新版本属于声明兼容，并未逐一实机验证。
- 一个已保存且当前可路由、模型列表可在 DSH 设置中编辑、并且登录状态或 API Key 已在 DSH 中配置完成的提供商。WorkBuddy、DeepSeek Account 等只读或由外部管理的目录不会出现在本插件中，请使用各提供商自己的插件或页面管理。

## 安装

### 通过 npm

为实际使用的每个 DSH profile 安装精确版本：

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.1.4

# dsh web
dsh plugin --profile web add dsh-model-rollcall@0.1.4
```

`desktop` 与 `web` 两个 profile 互相独立。安装后重新打开对应入口；如果运行中的 `dsh web` 页面没有立即出现面板，请重启 `dsh web` 或刷新页面。

### 通过 GitHub Release

每个稳定版 [GitHub Release](https://github.com/ljxme/dsh-model-rollcall/releases) 都提供 `dsh-model-rollcall-<version>.tgz` 和 `SHA256SUMS.txt`。安装前请先核对 tarball 的校验和，再通过 DSH 官方插件命令安装：

```powershell
$version = "0.1.4"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

带预发布后缀的版本在 GitHub 上标记为 prerelease，不属于稳定版。

## 使用方法

1. 打开 **设置 → 模型**。**模型点名** 面板位于页面底部、提供商卡片和添加提供商区域之后，不在 **获取可用模型** 按钮旁边。
2. 选择一个模型列表可在 DSH 设置中编辑的已保存且当前可路由提供商。面板只列出这类可编辑提供商；新增的提供商草稿请先保存，由提供商自身页面管理目录的提供商不在本面板处理。
3. 可按模型 ID、名称或描述筛选。**全选** 和 **清空** 作用于该提供商的全部模型，筛选框只改变当前可见的行。名称或 ID 明显属于非对话用途的模型（如嵌入、图像生成）默认不勾选。
4. 点击 **检测可用模型**。等待期间可以取消。每个完成的结果行显示状态与摘要；检测成功时还会显示首字延迟、总耗时、尝试次数，以及提供商返回的 token 用量。
5. 整轮检测正常完成后，勾选状态会自动更新：只有 **可用** 模型保持勾选；**不可用**、**无法确认**、未检测和未参与测试的模型会取消勾选，但其结果徽章仍然保留。点击 **保存到提供商** 才会把当前勾选的模型保存为该提供商的模型列表。保存会替换现有列表，未勾选的模型将被移除；至少需要保留一个可用模型。取消或被提供商级错误中断的检测结果不能保存。

### 保存到提供商

**保存到提供商** 只通过该提供商在 DSH 中可编辑的 `models` 配置写入。面板只列出具有这种可编辑模型列表的提供商，因此由 DSH、账号或提供商自身插件管理目录的提供商不会在这里提供检测或保存。按钮在整轮检测完成且至少保留一个可用模型前保持禁用。界面会在保存前说明将用多少个已勾选模型替换现有列表。保存成功后会显示保存数量，并把面板中的本地目录更新为保留下来的模型。若期间有其他设置修改导致版本冲突，界面会报告冲突，不会覆盖并发更改。

### 结果状态

| 状态 | 含义 |
| --- | --- |
| **可用** | 模型在超时内正常结束，并且去掉首尾空白后的可见助手回复严格等于 `ROLLCALL_OK`。因达到输出上限而结束时，只有可见文本仍然匹配才算可用。 |
| **不可用** | 明确的模型级问题（不存在、已下线、无权访问、拒绝测试提示，或返回的文本不符合固定口令），或提供商级问题（认证失败、额度不足等）。 |
| **无法确认** | 限流、超时、上游服务异常、响应流中断、响应格式异常，或正常结束但没有可见助手文本。尚不能据此认定模型不可用。 |
| **未检测** | 因你取消检测，或提供商级错误中止整批，请求没有发送。 |

## 行为与限制

- 模型点名只处理模型列表可在 DSH 设置中编辑的已保存且当前可路由提供商。WorkBuddy 等由账号或自身插件管理目录的提供商不会在本插件中列出、检测或修改，仍由各自的页面和插件负责。
- 每次检测都经该提供商已注册的适配器、凭证和网络路径发送真实文本生成请求。唯一的用户消息是 `Reply with exactly ROLLCALL_OK and nothing else.`，不带系统提示或工具，默认输出上限为 16 token。
- **仅正常结束不算可用**。插件只判断助手可见文本：按顺序拼接流式文本片段，适配器提供完整文本块时采用完整块，忽略推理内容和工具调用参数。去掉首尾空白后仍要求精确匹配且区分大小写。可见文本为空时归为无法确认；非空文本不等于 `ROLLCALL_OK` 时归为不可用且不重试。插件不会把模型原始输出回显到结果诊断中。
- 成功结果提供两项延迟：**首字延迟**从最后一次成功尝试开始，计时到首个非空白可见助手文本；**总耗时**从首次尝试开始，包含失败尝试、重试等待直到最终结束的全部时间。
- 每次尝试默认 30 秒超时。限流、超时、上游 5xx、响应流中断等瞬时或不确定错误，在等待 750 ms 后最多重试一次。认证失败、额度不足、模型不存在、内容拒绝与回复错误均不重试。推理模型可能需要通过 `maxTokens` 提供更多输出空间，才能产生可见文本。
- 认证或额度不足会中止整批，排队中的模型标记为未检测。HTTP 403 这类模型级权限问题显示为不可用，但不会中止整批。
- 检测会产生真实调用，可能计费，失败的调用或重试也可能产生费用。界面会在发送前说明要求的回复口令、每个模型的请求规则和输出上限。
- 检测本身只读。只有点击 **保存到提供商** 才会通过 DSH 设置更新所选提供商的可编辑模型列表；不会改动其他提供商、无关设置或凭证。保留的模型条目会维持原有配置字段，例如自定义名称和容量。插件不接收、不显示也不记录 API Key。检测结果只保留在当前页面会话中，不写入磁盘。
- 这里的“可用”只表示模型针对一条最小提示返回了要求的可见文本，不代表具备工具调用、视觉或结构化输出能力，也不代表整体回答质量。延迟是每次检测的观测值，不是横向排名或服务等级承诺。
- 非对话模型排除仅按名称启发式判断，可能误判。如果提供商或代理把错误包装成普通文本，只有可见回复真正匹配固定口令时才会通过检测。

## 配置

在 DSH profile 中该插件的 `config` 下设置以下选项。省略的键使用默认值；非法值会在加载插件时触发校验错误并导致加载失败。

| 键 | 默认值 | 允许范围 | 说明 |
| --- | --- | --- | --- |
| `timeoutMs` | `30000` | 整数 `1000-600000` | 每次尝试的超时时间（毫秒）。 |
| `retryDelayMs` | `750` | 整数 `0-60000` | 唯一一次允许的重试前的等待时间（毫秒）。 |
| `maxTokens` | `16` | 整数 `1-4096` | 每条探测请求的输出 token 上限，也会显示在界面的费用提示中。推理模型需要更多空间才能输出可见文本时，可适当调高。 |
| `concurrency` | `3` | 整数 `1-16` | 浏览器端同时探测的模型数量。 |

## 许可证

[MIT](LICENSE) © 2026 ljxme
