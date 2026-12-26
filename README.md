<img src="assets/icon.svg" alt="logo" align="right" width="100" height="100">

# dsh-model-rollcall

English | [Simplified Chinese](README-zh-CN.md)

[![](https://img.shields.io/badge/powered_by-dsh-4D6BFE?style=flat-square&logo=deepseek&logoColor=white)](https://github.com/deepseek-ai/deepseek-harness) [![npm](https://img.shields.io/npm/v/dsh-model-rollcall?color=4D6BFE&label=npm&style=flat-square)](https://www.npmjs.com/package/dsh-model-rollcall) [![release](https://img.shields.io/github/v/release/ljxme/dsh-model-rollcall?label=release&color=4D6BFE&style=flat-square)](https://github.com/ljxme/dsh-model-rollcall/releases) [![license: MIT](https://img.shields.io/github/license/ljxme/dsh-model-rollcall?color=2DA44E&style=flat-square)](LICENSE) [![DSH 0.4.0-alpha.1 to 0.5.0](https://img.shields.io/badge/DSH-0.4.0--alpha.1%20to%200.5.0-4D6BFE?style=flat-square)](package.json)

Model Rollcall is a DeepSeek Harness (DSH) plugin that checks whether the saved models of settings-editable providers return usable content. Its own **Settings → Model Rollcall** page chooses between a panel embedded in editable provider cards and a standalone workbench, and edits the plugin's check parameters. It sends each selected model a minimal real conversation, reports availability and latency, refreshes the provider's complete catalog through DSH model discovery, and can save the checked models back to that provider. Providers whose catalogs are managed by their own plugins or accounts, such as WorkBuddy, remain owned and managed by those providers and are outside this plugin's scope.

## Requirements

- DSH `>=0.4.0-alpha.1 <=0.5.0`. The plugin is developed against `0.4.0-alpha.2`; other versions in this range are supported by declaration, not individually tested.
- A saved, routable provider whose model list is editable through DSH settings and whose credentials are already configured in DSH. Read-only or externally managed catalogs, such as WorkBuddy and DeepSeek Account, are not listed by this plugin; use each provider's own plugin or page to manage them.

## Installation

### npm

Install the exact version for each DSH profile you use:

```powershell
# DSH Desktop
dsh plugin --profile desktop add dsh-model-rollcall@0.4.1

# dsh web
dsh plugin --profile web add dsh-model-rollcall@0.4.1
```

The `desktop` and `web` profiles are independent. Reopen the corresponding entry after installation; for a running `dsh web` instance, restart it or refresh the page if the panel does not appear immediately.

### GitHub Release

Each stable [GitHub Release](https://github.com/ljxme/dsh-model-rollcall/releases) provides `dsh-model-rollcall-<version>.tgz` and `SHA256SUMS.txt`. Verify the tarball checksum before installing, then install it through the official DSH plugin command:

```powershell
$version = "0.4.1"
$url = "https://github.com/ljxme/dsh-model-rollcall/releases/download/v$version/dsh-model-rollcall-$version.tgz"

dsh plugin --profile desktop add $url   # DSH Desktop
dsh plugin --profile web add $url       # dsh web
```

Prerelease versions are marked as prereleases on GitHub and are not stable releases.

## Usage

1. Open **Settings → Models**. With the default embedded mode enabled and embedded panels collapsed by default, each saved, currently routable provider whose model list is editable in DSH settings shows a one-line **Model Rollcall** entry inside that provider's card. Click **Expand** to mount the full panel and load its model catalog. Clicking **Collapse** unmounts the panel, cancels any check in progress, and discards unsaved results, so expanding again starts a fresh check session. Turn off **Collapse embedded panels by default** on **Settings → Model Rollcall** and save to keep embedded panels fully expanded. Unsaved add-provider drafts show no entry or panel. To use Model Rollcall independently of provider cards instead, disable integration on **Settings → Model Rollcall**. Manage providers with their own catalog pages, such as WorkBuddy, outside this plugin.
2. In embedded mode the panel is already bound to its card's provider. In standalone mode choose one editable provider in the workbench on the plugin's settings page. Both modes use the same controls: filter by model ID, name, or description; **Select all** and **Clear** apply to the whole provider catalog, while the filter only changes which rows are visible. Models whose IDs or names look non-chat, such as embeddings or image generation, are deselected by default. Each row shows any provider-supplied description, and the toolbar explains the difference between **Reload** and **Refresh models** in visible text.
3. Click **Check available models**. You can cancel while requests are pending. Each finished row shows its status and summary; successful probes show first-token latency when observed, total latency, the attempt count when a retry occurred, and reported positive token usage when available.
4. Whenever a check ends, the selection reflects its actual results: only **Available** models remain checked; **Unavailable**, **Inconclusive**, not-checked, and untested models are unchecked while their result badges remain visible. This applies equally to a normal finish, user cancellation, and a provider-wide stop: completed available models stay checked, while every other model is unchecked instead of preserving the pre-check selection. You can edit the checkboxes after any run without clearing those results. **Save to provider** is independent of checking: it works before a check, after an interrupted check, or after a complete one. Saving replaces the list, so unchecked models are removed. At least one model must be checked to save.
5. After saving, the panel's local list is narrowed to the retained models. Click **Refresh models** in the model toolbar to ask DSH for the provider's complete catalog again; the restored models return unchecked while the retained checked models stay checked.

### Plugin settings and standalone mode

**Settings → Model Rollcall** is the plugin's own settings page. Its controls are saved through DSH's configuration-form service to this plugin's own configuration entry; the plugin does not rewrite profile files, provider models, other plugins, or credentials.

- **Integrate into provider surfaces** is enabled by default for upgrade compatibility. When enabled, editable providers offer the embedded panel. When disabled and saved, the embedded registrations are disposed and no plugin panel is mounted in provider cards; the same settings page shows a **Standalone workbench** instead. The workbench lists only saved, currently routable providers returned by the editable-provider catalog. Choosing another provider starts a separate view and cancels or discards the previous provider's pending page-session work. If discovering additional embedded provider entries fails, the settings page reports the failure with a retry action while the built-in entries remain available. Turning integration back on and saving removes the standalone workbench and restores the embedded entry.
- **Collapse embedded panels by default** is enabled by default. When enabled, Model Rollcall in each supported provider card renders only a one-line title with an **Expand** button; the full panel is not mounted and its model catalog is not requested until you expand it. Expanding mounts the panel and starts a fresh check session. Collapsing unmounts it, cancels any check in progress, and discards unsaved selections and results; expanding again does not bring back the previous run. Turn this off and save to keep embedded panels fully expanded at all times.
- The **Check parameters** section edits the timeout, retry delay, output-token cap, and browser concurrency listed under [Configuration](#configuration). Draft values are validated against the same integer ranges before anything is sent. **Save settings** submits changed fields as one revision-fenced configuration update. **Restore defaults** writes the documented defaults. A read-only, unavailable, refused, or transport-failed save is reported explicitly instead of appearing successful; an invalid draft never reaches DSH.
- Saved parameter changes apply to later checks and refresh the limits shown in the workbench. Saving numeric parameter changes while the standalone workbench is active restarts the workbench with the new values, cancels any check in progress, and discards unsaved selections and results; the settings page warns before such a save. Opening the settings page or editing a draft does not change a saved mode until DSH accepts the update.
- **Current DSH `0.4.0-alpha.2` limitation:** the host's `settings.models.provider-card` extension is rendered on every supported provider directory card whenever embedded mode is enabled, not only after **Edit** opens the provider editor. Its public owner props do not expose the editor's open state. Collapsing by default only shrinks the footprint on each configured card to a one-line title and **Expand** button; that entry still appears on cards that are not being edited, and only the expanded panel's catalog request is deferred (the namespace-discovery request made when embedding is enabled is unaffected by collapsing). Showing the embedded plugin only while editing requires a host editing-state contract and remains tracked separately; this plugin neither guesses from host DOM/CSS nor claims that editing-only gating is already active.

### Refreshing the complete catalog

Each active panel offers two distinct read-only reload actions. **Reload** in the panel header re-reads the model list currently saved in DSH and starts a fresh page-session result set. **Refresh models** in the model toolbar uses DSH model discovery to request the provider's complete advertised catalog, including models that were removed from the saved list.

For an adapter-known provider such as a pi-ai route, DSH returns its full installed catalog without a network call. For a custom endpoint that supports model listing, DSH uses the saved non-secret endpoint and protocol and resolves stored credentials inside the Host; the browser never sends or receives API keys for this action. Adapters without model discovery are reported as unsupported rather than treated as an empty catalog.

Refreshing never saves or mutates settings. On success the full list replaces the local panel list; checked IDs that still exist are preserved and newly restored models start unchecked. When the refreshed model ID list differs from the current list, previous check results and the summary are cleared and the panel returns to idle. On an unsupported, failed, or empty discovery response, the existing list, selection, and results stay in place and a bounded error is shown.

### Saving to a provider

**Save to provider** writes only through the provider's DSH-editable `models` configuration. Only providers with such an editable model list appear in the panel, so providers managed by DSH or by their own plugin are never offered for checking or saving here. The button is available whenever a provider is loaded, no check, refresh, or save is in flight, and at least one model is checked. An interrupted check does not block saving, and you may save any nonempty selection you choose, including models whose verdict is unavailable or inconclusive. The UI states how many checked models will replace the list before you save. After a successful save, the panel shows the saved count and narrows its local catalog to the retained models; use **Refresh models** to retrieve the complete provider catalog again. A settings conflict is reported instead of overwriting a concurrent change. Once a save request has started, collapsing or leaving the panel does not cancel the host-side save; the unmounted panel discards its late result, and reopening shows the saved list.

A truly empty selection cannot be saved. For pi-ai, `models: []` means inheriting the installed built-in catalog rather than disabling every model, and a custom declared route may reject an empty list. The plugin therefore keeps at least one model checked and explains this limit instead of reporting a reset as an empty save.

### Result statuses

| Status | Meaning |
| --- | --- |
| **Available** | The model finished normally within the timeout and its visible assistant reply is exactly `ROLLCALL_OK` after trimming leading and trailing whitespace. A `max-tokens` finish qualifies only when the visible text still matches. |
| **Unavailable** | A definitive model-level failure (missing, retired, inaccessible, refusing the probe, or returning text that does not match the required token) or a provider-wide failure (authentication, quota, adapter or configuration, request-header, or host-upgrade error). |
| **Inconclusive** | Rate limiting, timeout, upstream server failure, interrupted stream, malformed response, or a normal finish with no visible assistant text. The model has not been proven unavailable. |
| **Not checked** | The request was not sent because you cancelled the batch or a provider-wide error stopped it. |

## Behavior and limits

- Model Rollcall handles only saved, currently routable providers whose model lists are editable through DSH settings. Embedded mode renders inside their official provider cards when enabled (collapsed to a one-line entry by default until expanded); standalone mode offers the same operations from the plugin settings page when embedding is disabled. Providers whose catalogs are managed by an account or by their own plugin, such as WorkBuddy, are not listed, checked, or modified by this plugin; their own pages and plugins remain responsible for them.
- Each check sends a real text-generation request through the provider's registered adapter, credentials, and network path. The single user message is `Reply with exactly ROLLCALL_OK and nothing else.`, with no system prompt or tools and a default output cap of 16 tokens.
- A normal finish alone is not enough for **Available**. The plugin evaluates visible assistant text only: streamed text fragments are assembled in order, a completed text block is used when provided, and reasoning or tool-call payloads are ignored. Outer whitespace is trimmed; matching remains exact and case-sensitive. Empty visible text is inconclusive, while non-empty text that does not match `ROLLCALL_OK` is unavailable without retry. The plugin does not echo model output into its result diagnostics.
- Successful probes report two latency measurements. **First-token latency** is the time from the start of the final successful attempt to its first non-whitespace visible assistant text. **Total latency** runs from the start of the first attempt through any failed attempt, retry wait, and final terminal status.
- Each attempt times out after 30 seconds by default. Rate limits, timeouts, upstream 5xx responses, interrupted streams, and other transient or ambiguous failures are retried at most once after 750 ms. Definitive authentication, quota, missing-model, refusal, and wrong-content results are not retried. Reasoning models may need a higher `maxTokens` value before they emit visible text.
- Authentication, quota, adapter/configuration, request-header, and host-upgrade failures stop the batch and mark queued models as not checked. A model-specific permission failure such as HTTP 403 is reported as unavailable without stopping the batch.
- Checking only updates checkboxes and never saves. A normal finish, cancellation, and a provider-wide stop all apply the same rule: only **Available** models remain checked, and every other model is unchecked. Editing the selection afterward keeps result badges visible. Saving is always an explicit separate click and never depends on the run finishing.
- **Refresh models** is read-only and uses DSH model discovery for the complete provider catalog; it never restores built-in defaults or writes settings. Only **Save to provider** writes, and only to that provider's editable model list. Refresh does not change credentials, other providers, or unrelated settings; probe results and refresh notices live only in the current page session.
- Checks make real calls and may incur charges, including failed or retried calls. The UI discloses the required reply token, per-model request behavior, and output cap before sending.
- Checks are read-only. Only clicking **Save to provider** updates that provider's editable model list through DSH settings; other providers, unrelated settings, and credentials are not changed. Retained entries keep their configured fields such as custom names and capacities. The plugin does not read API keys from DSH configuration, store credentials, or write probe results to disk. Upstream error detail is bounded and common credential patterns are redacted before it is shown as a diagnostic. Probe results live only in the current page session.
- Availability here means returning the required visible text for one minimal prompt. It does not certify tool calling, vision, structured output, or general answer quality. The latency figures are per-probe observations, not comparative or SLA benchmarks.
- Non-chat exclusion is a name-based heuristic and may produce false positives or negatives. A provider or proxy that wraps errors as ordinary text will not pass unless its visible reply actually matches the required token.

## Configuration

Use **Settings → Model Rollcall** to edit the options below through DSH's configuration form. They may also be set under the plugin's `config` in your DSH profile. Omitted keys use their defaults; invalid values fail plugin loading with a validation error.

| Key | Default | Allowed range | Description |
| --- | --- | --- | --- |
| `timeoutMs` | `30000` | Integer `1000-600000` | Timeout for each attempt, in milliseconds. |
| `retryDelayMs` | `750` | Integer `0-60000` | Delay before the single allowed retry, in milliseconds. |
| `maxTokens` | `16` | Integer `1-4096` | Output-token cap for each probe request, also shown in the UI cost notice. Increase it for reasoning models that need more room before emitting visible text. |
| `concurrency` | `3` | Integer `1-16` | Number of models probed concurrently in the browser. |
| `embedInProviderCards` | `true` | Boolean | `true` offers the embedded panel in provider cards. `false` disposes the embedded registrations and enables the standalone workbench on the plugin settings page. |
| `collapseInProviderCards` | `true` | Boolean | `true` starts each embedded panel collapsed behind a one-line entry that mounts the panel only when expanded. `false` keeps embedded panels fully expanded. Applies only while embedding is enabled. |

## License

[MIT](LICENSE) © 2026 ljxme
