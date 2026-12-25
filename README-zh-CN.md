# dsh-model-rollcall（模型点名）

[English](README.md) | 简体中文

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

模型点名是 DeepSeek Harness（DSH）的插件，用来检测已保存提供商下的模型是否真的能够应答。它在 **设置 → 模型** 页面增加一个面板，对每个选中的模型发送一条最小的真实生成请求。

## 环境要求

- DSH `>=0.4.0-alpha.1 <=0.5.0`。插件在 `0.4.0-alpha.1` 上开发并验证；该范围内的较新版本属于声明兼容，并未逐一实机验证。
- 一个已保存且当前可路由的提供商，其登录状态或 API Key 已在 DSH 中配置完成。

## 安装

### 通过 npm

为实际使用的每个 DSH profile 安装精确版本：

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.1.3

# dsh web
dsh plugin --profile web add dsh-model-rollcall@0.1.3
```

`desktop` 与 `web` 两个 profile 互相独立。安装后重新打开对应入口；如果运行中的 `dsh web` 页面没有立即出现面板，请重启 `dsh web` 或刷新页面。

### 通过 GitHub Release

每个稳定版 [GitHub Release](https://github.com/ljxme/dsh-model-rollcall/releases) 都提供 `dsh-model-rollcall-<version>.tgz` 和 `SHA256SUMS.txt`。安装前请先核对 tarball 的校验和，再通过 DSH 官方插件命令安装：

```powershell
$version = "0.1.3"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

带预发布后缀的版本在 GitHub 上标记为 prerelease，不属于稳定版。

## 使用方法

1. 打开 **设置 → 模型**。**模型点名** 面板位于页面底部、提供商卡片和添加提供商区域之后，不在 **获取可用模型** 按钮旁边。
2. 选择一个已保存且当前可路由的提供商。面板只读取已保存的提供商和模型目录；新增的提供商草稿请先保存。
3. 可按模型 ID、名称或描述筛选。**全选** 和 **清空** 作用于该提供商的全部模型，筛选框只改变当前可见的行。名称或 ID 明显属于非对话用途的模型（如嵌入、图像生成）默认不勾选。
4. 点击 **检测可用模型**。等待期间可以取消；结果行会在有相应数据时显示状态、摘要、耗时、尝试次数和返回的 token 用量。

### 结果状态

| 状态 | 含义 |
| --- | --- |
| **可用** | 模型在超时内返回了正常的终端完成状态，包括因达到输出 token 上限而停止。 |
| **不可用** | 明确的模型级问题（模型不存在、已下线或无权访问），或提供商级问题（认证失败、额度不足等）。 |
| **无法确认** | 限流、超时、上游服务异常、响应流中断，或空响应/格式异常。尚不能据此认定模型不可用。 |
| **未检测** | 因你取消检测，或提供商级错误中止整批，请求没有发送。 |

## 行为与限制

- 每次检测都经该提供商已注册的适配器、凭证和网络路径发送真实文本生成请求。提示只有 `Reply with OK.`，不带系统提示或工具，默认输出上限为 16 token。
- 每次尝试默认 30 秒超时。限流、超时、上游 5xx、响应流中断等瞬时或不确定错误，在等待 750 ms 后最多重试一次。认证失败、额度不足、模型不存在等确定性错误不重试。
- 认证或额度不足会中止整批，排队中的模型标记为未检测。HTTP 403 这类模型级权限问题显示为不可用，但不会中止整批。
- 检测会产生真实调用，可能计费，失败的调用或重试也可能产生费用。界面会在发送前说明每个模型的请求次数和输出上限。
- 插件不会修改提供商配置、凭证或模型列表，不接收、不显示也不记录 API Key。结果只保留在当前页面会话中，不写入磁盘。
- 检测结果只说明基础文本生成是否可用，不代表模型具备工具调用、视觉或结构化输出能力，也不是质量或速度排名。
- 非对话模型排除仅按名称启发式判断，可能误判。结果以 DSH 适配器返回的终端状态为准；如果代理对错误返回普通文本，该模型可能显示为可用。

## 配置

在 DSH profile 中该插件的 `config` 下设置以下选项。省略的键使用默认值；非法值会在加载插件时触发校验错误并导致加载失败。

| 键 | 默认值 | 允许范围 | 说明 |
| --- | --- | --- | --- |
| `timeoutMs` | `30000` | 整数 `1000-600000` | 每次尝试的超时时间（毫秒）。 |
| `retryDelayMs` | `750` | 整数 `0-60000` | 唯一一次允许的重试前的等待时间（毫秒）。 |
| `maxTokens` | `16` | 整数 `1-4096` | 每条探测请求的输出 token 上限，也会显示在界面的费用提示中。 |
| `concurrency` | `3` | 整数 `1-16` | 浏览器端同时探测的模型数量。 |

## 许可证

[MIT](LICENSE) © 2026 ljxme
