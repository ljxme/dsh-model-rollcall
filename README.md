# dsh-model-rollcall <img src="icon.svg" alt="" width="36" height="36">

English | [Simplified Chinese](README-zh-CN.md)

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

Model Rollcall is a DeepSeek Harness (DSH) plugin that shows which models under a saved provider actually respond. It adds a panel to **Settings → Models** and sends one minimal real generation request to each selected model.

## Requirements

- DSH `>=0.4.0-alpha.1 <=0.5.0`. The plugin is developed and verified on `0.4.0-alpha.1`; newer versions in this range are supported by declaration, not individually tested.
- A saved, routable provider whose credentials are already configured in DSH.

## Installation

### npm

Install the exact version for each DSH profile you use:

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.1.3

# dsh web
dsh plugin --profile web add dsh-model-rollcall@0.1.3
```

The `desktop` and `web` profiles are independent. Reopen the corresponding entry after installation; for a running `dsh web` instance, restart it or refresh the page if the panel does not appear immediately.

### GitHub Release

Each stable [GitHub Release](https://github.com/ljxme/dsh-model-rollcall/releases) provides `dsh-model-rollcall-<version>.tgz` and `SHA256SUMS.txt`. Verify the tarball checksum before installing, then install it through the official DSH plugin command:

```powershell
$version = "0.1.3"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

Prerelease versions are marked as prereleases on GitHub and are not stable releases.

## Usage

1. Open **Settings → Models**. The **Model Rollcall** panel is at the bottom of the page, below the provider cards and the add-provider area. It is not placed beside **Get available models**.
2. Select a saved, currently routable provider. The panel reads saved provider and model catalogs only; save a new provider draft first.
3. Filter by model ID, name, or description. **Select all** and **Clear** apply to the whole provider catalog, while the filter only changes which rows are visible. Models whose IDs or names look non-chat, such as embeddings or image generation, are deselected by default.
4. Click **Check available models**. You can cancel while requests are pending, and each row shows its status, summary, latency, attempts, and reported token usage when available.

### Result statuses

| Status | Meaning |
| --- | --- |
| **Available** | The model returned a normal terminal response within the timeout, including a stop caused by the output-token limit. |
| **Unavailable** | A definitive model-level failure (missing, retired, or inaccessible model) or provider-wide failure (authentication or quota). |
| **Inconclusive** | Rate limiting, timeout, upstream server failure, interrupted stream, or empty/malformed response. The model has not been proven unavailable. |
| **Not checked** | The request was not sent because you cancelled the batch or a provider-wide error stopped it. |

## Behavior and limits

- Each check sends a real text-generation request through the provider's registered adapter, credentials, and network path. The prompt is `Reply with OK.`, with no system prompt or tools and a default output cap of 16 tokens.
- Each attempt times out after 30 seconds by default. Rate limits, timeouts, upstream 5xx responses, interrupted streams, and other transient or ambiguous failures are retried at most once after 750 ms. Definitive authentication, quota, and missing-model errors are not retried.
- Authentication and quota failures stop the batch and mark queued models as not checked. A model-specific permission failure such as HTTP 403 is reported as unavailable without stopping the batch.
- Checks make real calls and may incur charges, including failed or retried calls. The UI discloses the per-model request count and output cap before sending.
- The plugin never edits provider configuration, credentials, or model lists. It does not receive, display, or record API keys. Results live only in the current page session and are not written to disk.
- A result measures basic text-generation liveness only. It does not certify tool calling, vision, structured output, quality, or latency rankings.
- Non-chat exclusion is a name-based heuristic and may produce false positives or negatives. Results reflect the terminal states reported by the DSH adapter; a proxy that returns ordinary text for errors may appear available.

## Configuration

Set options under the plugin's `config` in your DSH profile. Omitted keys use their defaults; invalid values fail plugin loading with a validation error.

| Key | Default | Allowed range | Description |
| --- | --- | --- | --- |
| `timeoutMs` | `30000` | Integer `1000-600000` | Timeout for each attempt, in milliseconds. |
| `retryDelayMs` | `750` | Integer `0-60000` | Delay before the single allowed retry, in milliseconds. |
| `maxTokens` | `16` | Integer `1-4096` | Output-token cap for each probe request, also shown in the UI cost notice. |
| `concurrency` | `3` | Integer `1-16` | Number of models probed concurrently in the browser. |

## License

[MIT](LICENSE) © 2026 ljxme
