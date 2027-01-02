<img src="assets/icon.svg" alt="logo" align="right" width="100" height="100">

# dsh-model-rollcall

English | [Simplified Chinese](README-zh-CN.md)

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

Model Rollcall checks whether your configured models actually respond. It sends one minimal chat request per selected model, shows availability, latency, and token usage, and lets you save the working selection back to the provider.

It works with saved, currently routable providers whose model lists are editable in DSH settings. Managed catalogs such as WorkBuddy stay with their own provider plugins or accounts.

## Requirements

- DSH `>=0.4.0-alpha.1 <=0.5.0`. Developed against `0.4.1-alpha.2`; other versions supported by declaration only. Reviewed `0.4.0-alpha.3`-`0.4.1-alpha.2` upgrade guides statically: no source changes, no live interface check.
- A saved, currently routable provider whose model list is editable in DSH settings and whose credentials are already configured. Read-only or externally managed catalogs, such as WorkBuddy and DeepSeek Account, are not listed by this plugin.

## Installation

### npm

Install the exact version for each DSH profile you use:

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.7.1

# dsh web
dsh plugin --profile web add dsh-model-rollcall@0.7.1
```

The `desktop` and `web` profiles are independent. Reopen the matching entry after installing. If a running `dsh web` page does not show the panel, restart `dsh web` or refresh the page.

### GitHub Release

Each stable [GitHub Release](https://github.com/ljxme/dsh-model-rollcall/releases) provides `dsh-model-rollcall-<version>.tgz` and `SHA256SUMS.txt`. Verify the checksum before installing, then install through DSH:

```powershell
$version = "0.7.1"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

Prerelease versions are marked as prereleases on GitHub and are not stable releases.

## Usage

1. Open **Settings → Models**. Each saved, editable provider gets a one-line **Model Rollcall** entry in its card. Click **Expand** to show the panel and load its catalog; **Collapse** hides it, cancels any check in progress, and discards unsaved results. Unsaved add-provider drafts show no entry.
2. Keep the embedded panel, or turn off **Integrate into provider surfaces** under **Settings → Model Rollcall** to use the standalone workbench there. Both modes work the same way:
   - Filter by model ID, name, or description. **Select all** and **Clear** affect the whole provider catalog; the filter only changes visible rows.
   - Likely non-chat models, such as embeddings or image generators, start unchecked.
   - Each row shows the model's description when the provider supplies one.
   - **Reload** re-reads the saved model list and resets current results. **Refresh models** fetches the full catalog through DSH model discovery. Neither saves settings. Refresh keeps existing checked models checked, restores missing models unchecked, and clears old results if the catalog changed; failures leave the list and results as they were and show an error.
3. Click **Check available models**. You can cancel while requests are pending. Completed rows show a status and summary, including first-token and total latency, retry count when a retry happened, and positive token usage when reported. First-token and total latency are colored independently using the same thresholds and carry a matching text tier: ≤ 1000 ms is green **fast**, 1001–3000 ms is amber **medium**, and > 3000 ms is red **slow**. Exact milliseconds remain visible; color is supplementary.
4. When a check ends, only **Available** models stay checked. **Unavailable**, **Reply mismatch**, **Inconclusive**, and not-checked models are unchecked, but their result badges remain. This applies after completion, cancellation, and provider-wide stops. You can edit checkboxes afterward without clearing results.
5. **Save to provider** is separate from checking; an interrupted check does not block it. At least one model must be checked. If the selection differs from the saved list, a dialog shows additions and removals. **Replace list** writes the checked models, removing unchecked models. When that would remove models, **Append instead, and keep unchecked models** adds only the new checks. An unchanged selection is not written. A model from **Refresh models** can be saved once discovery confirms its id. After saving, the panel shows only the retained models and offers **Undo this save** until you leave or the undo expires. Saving an empty selection is not supported: for pi-ai, `models: []` means inheriting built-in models, and some custom routes reject empty lists.

### Settings

**Settings → Model Rollcall** uses DSH's configuration form to save this plugin's own settings. Its entry in the Settings navigation uses the plugin's `assets/icon.svg` artwork. It does not rewrite profile files, credentials, or other providers' models.

- **Integrate into provider surfaces** (default on): show the embedded panel in supported provider cards. Turn it off and save to remove embedded panels and use the standalone workbench on this settings page instead. Switching providers there discards unsaved work for the previous one. If extra embedded entries fail to load, the page shows an error with retry while built-in entries still work.
- **Collapse embedded panels by default** (default on): show a one-line entry with **Expand** until you open it. Turn this off to keep embedded panels expanded. Applies only while embedding is on.
- **Check parameters**: edit the limits below. Invalid drafts are never saved, and changes apply to later checks. Saving numeric changes while the standalone workbench is active restarts it, cancelling any check and discarding unsaved selections and results; the page warns you first.

**DSH `0.4.0-alpha.2` note:** when embedded mode is on, the host shows an embedded entry on every supported provider card, not only after **Edit** opens a provider editor. Collapsing reduces each to one line. Showing entries only while editing needs DSH support and is not available yet; the plugin does not inspect page internals to guess editor state.

### Result statuses

| Status | Meaning |
| --- | --- |
| **Available** | Finished within the timeout and returned `ROLLCALL_OK` as its visible text (surrounding whitespace is trimmed). A max-tokens finish qualifies only if the visible text still matches. |
| **Unavailable** | A definitive model failure (missing, retired, no access, or refusal) or a provider-wide failure (authentication, quota, adapter/configuration, request headers, or host upgrade). |
| **Reply mismatch** | The model returned visible text, but it was not exactly `ROLLCALL_OK`. That does not by itself mean the model is offline or unauthorized. |
| **Inconclusive** | Rate limit, timeout, upstream server error, interrupted stream, malformed response, or no visible assistant text. The model is not proven unavailable. |
| **Not checked** | Request not sent because you cancelled or a provider-wide failure stopped the batch. |

### Good to know

- **Real requests may cost money.** Each selected model gets one real chat request, with at most one retry. The request asks for exactly `ROLLCALL_OK`, with no system prompt or tools. Defaults are a 30-second timeout per attempt and 16 output tokens; the UI explains the required reply and limits before sending. Timeouts, rate limits, upstream errors, malformed or empty responses, and interrupted streams retry once after 750 ms. A max-tokens finish with an empty or non-matching reply retries once at a higher output cap, up to 4096 tokens.
- **Only the visible reply counts.** The plugin ignores reasoning and tool-call data, trims whitespace, and requires an exact, case-sensitive `ROLLCALL_OK`. Raw output is never echoed in diagnostics. This check does not prove tool calling, vision, structured output, or general answer quality, and non-chat filtering is a name-based heuristic that can be wrong.
- **Latency:** first-token latency runs from the final successful attempt to its first non-whitespace visible text. Total latency covers all attempts, waits, and the final result. These are single-check observations, not benchmarks or SLAs.
- **Provider-wide failures stop the batch.** Authentication, quota, adapter/configuration, request-header, and host-upgrade errors mark queued models as not checked. A model-level permission error such as HTTP 403 reports that model unavailable without stopping the batch.
- **Checks and refresh are read-only; only Save writes.** Save updates that provider's editable `models` list only, preserving retained entries' fields such as custom names and capacities. Other providers, unrelated settings, and credentials are untouched; setting conflicts are reported. A save already in progress still completes if you collapse or leave the panel; the closed panel just stops showing its result, and reopening shows the saved list.
- **Credentials and results stay in DSH and the current page session.** The plugin does not read API keys from DSH config, store credentials, or write check results to disk. Browser refresh requests never send or receive API keys. Upstream error details are length-limited and common credential patterns are redacted before display. **Undo this save** keeps the replaced rows in process memory for 30 minutes, until it is used, or until the plugin unloads. The snapshot is not written to disk, and the browser receives only an opaque token.

## Configuration

Edit these options through **Settings → Model Rollcall**, or set them under this plugin's `config` in your DSH profile. Omitted keys use defaults; invalid values fail plugin loading.

| Key | Default | Allowed range | Description |
| --- | --- | --- | --- |
| `timeoutMs` | `30000` | Integer `1000-600000` | Timeout per attempt, in milliseconds. |
| `retryDelayMs` | `750` | Integer `0-60000` | Wait before the single retry, in milliseconds. |
| `maxTokens` | `16` | Integer `1-4096` | Output-token cap per request. Increase it for reasoning models that need room to reply. |
| `concurrency` | `3` | Integer `1-16` | Number of models checked in parallel in the browser. |
| `embedInProviderCards` | `true` | Boolean | Enable embedded panels; `false` removes them and enables the standalone workbench. |
| `collapseInProviderCards` | `true` | Boolean | Start embedded panels collapsed. Applies only while embedding is enabled. |

## License

[MIT](LICENSE) © 2026 ljxme
