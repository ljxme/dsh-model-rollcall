# Code of Conduct and Developer Guide

This document covers project conduct, engineering standards, verification, and release maintenance for `dsh-model-rollcall`. User installation and usage belong in [README.md](README.md). AI coding agents and maintainers must also follow [AGENTS.md](AGENTS.md) for the required issue-to-release workflow, acceptance gates, and pre-release checks.

## Code of Conduct

- Collaborate with respect and focus on technical evidence. Harassment, discrimination, personal attacks, and deliberate disruption are not acceptable.
- Keep discussions actionable: include reproduction steps, expected behavior, observed output, and environment details where relevant.
- Never post credentials, API keys, tokens, or private provider data in issues, pull requests, logs, or commits. Redact secrets from diagnostics before sharing them.
- Report vulnerabilities and credential exposure privately to the maintainer through GitHub rather than in a public issue.
- Respect the [MIT License](LICENSE) and the licenses of dependencies. Contributions are accepted under the project license.

Maintainers may edit or remove content that violates these expectations and may restrict participation when necessary.

## Runtime and Tooling

- Runtime: Node.js `>=22.18.0`, ESM, DSH `>=0.4.0-alpha.1 <=0.5.0`. The current development target is DSH `0.4.1-alpha.2`. The DSH `0.4.0-alpha.3` through `0.4.1-alpha.2` upgrade guides were compared with this source and require no plugin source changes; that review is static, not a live interface check. Other versions in the range are supported by declaration unless separately verified.
- Source language: TypeScript with `strict`, `noUncheckedIndexedAccess`, and `noImplicitOverride` enabled in `tsconfig.json`. Do not bypass type failures with `@ts-nocheck`.
- Build: esbuild transpiles Host modules to `lib/*.js` and bundles the browser client into `client.js` with the DSH module-loader wrapper. Imported CSS is loaded as text, so the standalone stylesheet is inlined into the browser bundle at build time.
- Generated artifacts: `lib/*.js` and `client.js` are committed for direct installation. Do not edit them by hand; change `src/**/*.ts` or `src/client/styles.css` and rebuild.
- Runtime dependency: only `@deepseek-ai/schemastery ~3.20.1` for the exported `Config` schema. TypeScript, esbuild, and type declarations are development dependencies pinned by `package-lock.json`.
- Formatting and lint: Biome `2.6.12` is pinned exactly for TypeScript, Node.js scripts, tests, CSS, and maintained JSON. The formatter uses two spaces, LF line endings, single quotes, as-needed semicolons, trailing commas, and a 120-column target. `.editorconfig` and `.gitattributes` provide the same UTF-8/LF/indentation baseline for other editors. Generated `client.js` and `lib/*.js` are excluded because they must be rebuilt from source, `package-lock.json` stays under npm ownership, and vendored skills under `.agents/**` are out of scope. Import ordering and the recommended lint rules are enforced as failures. `noDescendingSpecificity` is disabled because CSS rules are grouped by component rather than global selector specificity; `noAdjacentSpacesInRegex` and `noTemplateCurlyInString` are disabled only for `test/**` because those tests intentionally assert whitespace-sensitive configuration text or literal template markers.

### Repository layout

| Path | Scope |
| --- | --- |
| `index.js`, `src/host.ts`, `src/config.ts` | Cordis Host entry, Schemastery `Config` with live volatile fields, custom-settings-page policy, route lifetime, dependency boundaries. |
| `src/probe.ts` | Minimal fixed-reply probe (`ROLLCALL_OK`), visible-text verification, first-token/total latency, failure classification, single retry, timeout/cancellation, diagnostic sanitization. |
| `src/catalog.ts` | Read-only provider/model catalog projection and non-chat heuristic. |
| `src/discover.ts` | Read-only full-catalog refresh through DSH `llm.discoverModels`; passes only saved non-secret endpoint facts, lets the Host adapter resolve stored credentials, normalizes and bounds discovered metadata, and never mutates settings. |
| `src/http.ts`, `src/routes.ts` | Local route validation, JSON body/size/media-type checks, bounded errors, non-cached responses. |
| `src/save.ts` | Editable-provider discovery, revision-checked provider model-list updates through DSH `settings.describe({ redactSecrets: true })` and `settings.mutate`; preserves retained rows, folds pi-ai overrides, rejects forged IDs and empty lists. |
| `src/client/index.ts` → `client.js` | Caller layer: React panel registered inside keyed `settings.models.provider-card` slots, plugin-owned `settings.section` page with mode and parameter editing through official `configForms`, standalone workbench, en/zh dictionaries, concurrency scheduler, progress, full-catalog refresh, and results; imports the stylesheet only for the rendered style elements and composes the stateless widgets. |
| `src/client/model-row.ts`, `model-toolbar.ts`, `save-dialog.ts`, `settings-field.ts`, `notice.ts` | Stateless widgets: one model row with its status badge and latency-tier detail, the model toolbar, the save confirmation dialog with ID preview, one numeric settings field, and message or alert notices. They receive computed values and callbacks only and hold no check, save, refresh, or fetch state. |
| `src/client/result-description.ts`, `src/client/types.ts` | Result description, failure-reason mapping and latency tiers, plus the shared client types used by the caller layer and the widgets. |
| `src/client/styles.css` | Standalone plugin stylesheet with DSH theme tokens, status tones, settings and standalone-workbench layout, focus rings, reduced-motion handling, and the narrow-layout breakpoint. `styles.d.ts` types its text import. |
| `scripts/build.mjs`, `tsconfig.json` | Reproducible build and strict type checking. |
| `lib/*.js` | Generated Host modules; never hand edit. |
| `.github/release.yml`, `.github/workflows/release.yml` | Native GitHub release-note categories based on merged-PR labels, and the trusted tag-triggered release workflow that requests generated notes. |
| `test/*.test.js` | Probe classification, configuration, routes, client batching, documentation, and release policy tests. |
| `locale/*.json`, `assets/icon.svg`, `cordis.patch.yml` | Localized display metadata, original icon, bundle patch row. |
| `README.md`, `README-zh-CN.md` | User documentation; keep both languages aligned on behavior, limits, configuration, and installation. |
| `AGENTS.md` | Project-level AI collaboration workflow: search or open issues, PR implementation and acceptance, issue cross-checks, merge closure, post-merge verification, update checks, pre-release checks, and release verification. It links back here for conduct and engineering authority. |

## Local Development

```powershell
npm ci --ignore-scripts       # Install dev tooling from the lockfile without dependency lifecycle scripts.
npm run format                 # Apply Biome formatting, import ordering, and safe fixes.
npm run format:check           # Verify formatting, import ordering, and lint without writes; warnings fail.
npm run lint                   # Run Biome recommended lint rules; warnings fail.
npm run typecheck             # tsc --noEmit in strict mode.
npm run build                 # Regenerate lib/*.js and client.js.
npm test                      # pretest rebuilds, then runs node:test.
npm run check                 # format check + lint + typecheck + build + syntax checks.
```

Changes to runtime behavior require tests that demonstrate both the new outcome and the relevant error or boundary path. A change to user-visible behavior or configuration must update both README languages. Give every release-impacting PR the repository labels used by auto-generated release notes; do not handwrite new release notes files. Keep generated artifacts in sync with source in the same commit.

### Runtime boundaries

The plugin exposes only the authenticated DSH `webServer` routes `GET /dsh-model-rollcall/catalog`, `POST /dsh-model-rollcall/probe`, `POST /dsh-model-rollcall/refresh`, and `POST /dsh-model-rollcall/save`. Request bodies must use `application/json` and are limited to the largest UTF-8 save `validateSaveRequest` can accept: one 128-character provider and 512 model IDs of 256 characters, counting three bytes for each UTF-16 code unit. A larger body is rejected with HTTP 413 before field validation. `provider` must resolve to a currently registered route and `model` must be a trimmed 1-256 character identifier. Responses are never cached. Diagnostic detail is bounded and redacts common secret patterns; credentials and raw headers must never be logged or returned.

The plugin's scope is saved, currently routable providers whose model list is editable through DSH settings. The catalog route reads and returns only that subset plus each provider's adapter namespace for keyed card registration; providers whose catalogs are managed by an account or by their own plugin, such as WorkBuddy, are never listed or read. The probe route rejects registered providers outside that subset with `PROVIDER_NOT_EDITABLE` before creating a stream, so it never sends a rollcall request through a provider it cannot manage.

The refresh route accepts only a bounded `provider` identifier. It requires a currently registered, settings-editable provider and invokes DSH `llm.discoverModels` with that provider and, when present in the redacted saved profile, only its non-secret `baseURL` and `api` fields. Stored credentials are resolved inside the provider adapter; the plugin never passes or returns `apiKey`. The result is deduplicated, name/description metadata is bounded and sanitized, non-chat flags reuse the catalog heuristic, and empty or unsupported discovery is reported as an error. Closing the HTTP response aborts the upstream discovery signal. Refresh never calls `settings.mutate` or writes any file.

The save route accepts at most 512 unique, currently catalog-listed model IDs and at least one selection. It is offered only for configurable providers with a DSH-editable `models` array. It never rewrites profile files directly: it reads descriptors with `redactSecrets: true`, sends a path-scoped `set` for the selected provider's model list, and passes the observed revision to `settings.mutate`. Existing retained rows are cloned intact; missing catalog entries use minimal `{ id }` rows (or inherit fields from kept pi-ai `modelOverrides`, which are folded and removed). Empty saves are rejected because pi-ai treats an empty list as the inherited built-in catalog and custom declared routes may resolve no models. Conflicts and refusals are returned as bounded errors and never reported as success. Once `settings.mutate` is invoked, unmounting the panel does not cancel the host-side save; the panel ignores late results through its save-run token, and reopening reads the saved list.

The client injects the official `configForms` service and registers a plugin-owned `settings.section` entry with id `dsh-model-rollcall`. Its settings page edits only this plugin's entry: `embedInProviderCards`, `collapseInProviderCards`, plus the existing timeout, retry, token-cap, and concurrency fields. Drafts are checked on the client against the same integer ranges as `Config`; accepted writes are submitted as one atomic path-scoped `set` mutation carrying the observed revision when available. DSH validates and persists the update, and refusal, conflict, read-only, unavailable, and transport-failure outcomes are surfaced instead of reported as success. The plugin adds no custom configuration route and never rewrites profile files or credentials.

All six Host config fields are declared `.volatile()` so DSH `0.4.0-alpha.2` projects them through `volatileForm` in `settings.describe()`. DSH supplies stable live references in the plugin config; `readConfig()` snapshots every field through `.get()` for each catalog or probe operation, so accepted edits affect later requests without restarting the plugin or rebuilding route handlers. Plain config objects remain accepted for direct callers and older compatible runtimes. When the optional `settings` service is available, the Host entry calls `configure({ auto: false }, ctx.fiber)` and disposes that policy with the scope, because the plugin's own `settings.section` page owns its UI and a second generic auto-generated page is unnecessary.

While `configForms` reports `ready` with `embedInProviderCards === true`, the client registers keyed `settings.models.provider-card` entries per adapter namespace (`llm-pi-ai` and `llm-deepseek-api-key` are known immediately; additional editable namespaces come from the catalog) and never registers `settings.models.footer`. A loading, unavailable, or saved-disabled snapshot registers no provider-card occupant and fetches no provider catalog for namespace discovery. Disabling embedding disposes all embedded registrants and aborts any pending namespace-discovery request; re-enabling installs fresh registrants. Namespace-discovery failures publish a bounded error state shown as an inline settings notice with a retry action; known built-in namespaces remain registered. With a ready saved-disabled configuration, the settings page shows the standalone workbench, which reads only `/catalog`, lets the user choose one saved editable provider, and reuses the same panel operations under a provider-keyed component so switching unmounts and cancels the previous provider's requests. Owner props map only configured directory rows to an embedded panel's fixed provider id; unsaved add drafts render nothing. The embedded component subscribes to the saved `configForms` snapshot: while `collapseInProviderCards` is `true` (the default), it renders only a one-line bar with an `aria-expanded` toggle and does not create the panel component, so no `/catalog` request, probe, or page-session state exists until the user expands it. Collapsing unmounts the panel, whose existing cleanup cancels the in-flight batch and refresh request and discards results; re-expanding mounts a fresh instance keyed by provider id. Turning the saved setting off renders the panel directly with no bar, and turning it back on resets the card to collapsed.

The installed DSH `0.4.0-alpha.2` renders `settings.models.provider-card` on ordinary saved rows, first-run setup posture, and catalog add drafts. Its public owner props expose only `provider`, `configured`, and `keyConfigured`; the editor-open state is private local state in the official Models section. Therefore embedded panels currently appear on configured directory cards whenever embedding is enabled, not only after the user opens **Edit**; with the default collapsed setting each such card shows only the one-line expandable entry. Editing-only mounting is tracked separately as issue #14 and requires an official host editing-state contract or an editing-only slot. Do not infer editor state by reading hashed host DOM classes, monkey-patching the official Models package, or replacing the whole settings section.

The client reads deployment limits from `/catalog` (`concurrency`, `maxTokens`, `timeoutMs`) and must not invent or override saved configuration. Embedded panels use the Host-supplied limits, and the standalone panel instance is keyed by the selected provider and saved parameters so accepted numeric changes remount it with fresh limits while preserving the workbench's selected provider; before such a save, the settings page warns that the active check is cancelled and unsaved results are discarded. Probe results are page-session only. Every terminal check outcome — normal completion, user cancellation, or provider-wide stop — sets the selection to exactly the models whose final status is `available`; all other verdicts are unchecked. Editing checkboxes afterward never clears result badges. Saving is an independent explicit action available whenever an editable provider is loaded, no probe, refresh, or save is in flight, and at least one model is checked. Interrupted or partial runs, and manually checked models regardless of verdict, are therefore saveable; the Host still rejects empty selections at the trust boundary. Full-catalog refresh replaces the local list only on success, keeps checked IDs still present, leaves restored models unchecked, clears previous check results and the summary and returns to idle when the refreshed model ID list differs from the current list, and keeps the previous list, selection, and results on failure or empty discovery.

## Continuous Integration

[.github/workflows/ci.yml](.github/workflows/ci.yml) runs on pushes to `main`, pull requests targeting `main`, manual `workflow_dispatch`, and reusable `workflow_call`. Its permissions are limited to `contents: read`; it has no npm credentials and contains no publish commands.

The job performs three checks:

1. `npm ci --ignore-scripts --no-audit --no-fund` installs locked dependencies.
2. `npm run check` and `npm test` run Biome formatting and lint checks (with warnings treated as failures), strict type checks, esbuild, syntax checks, and the full suite.
3. `git diff --exit-code -- client.js lib index.js` rejects commits whose generated artifacts are stale.

The release workflow calls this same reusable CI on the tagged commit. To make the check mandatory before merging into `main`, a maintainer must configure it as a required check in GitHub Rules or Branch protection; workflow files cannot enforce remote protection rules.

## Release Process

### Contract

**Strict SemVer selection.** Release versions follow Semantic Versioning `MAJOR.MINOR.PATCH`. Choose the increment from the actual change set, never from convenience or the desired release date:

- **MAJOR** increments for incompatible public API changes or breaking behavior, such as removing a public interface or changing a function signature (`1.5.3` → `2.0.0`).
- **MINOR** increments for backward-compatible new capabilities, such as a new optional parameter or method (`1.5.3` → `1.6.0`). A compatible feature release must not be published as a PATCH release.
- **PATCH** increments only for backward-compatible bug fixes or security patches (`1.5.3` → `1.5.4`).
- The `1.0.0` stabilization train follows exactly `1.0.0-alpha` → `1.0.0-beta` → `1.0.0-rc1` → `1.0.0-rc2` → `1.0.0`. Do not skip, reorder, or reuse a candidate identifier. Prereleases use the npm `next` tag and GitHub prerelease flag; only the final `1.0.0` is stable `latest`.
- An explicit user instruction for a particular version still governs, but any later strict-versioning rule from the user supersedes an earlier version number. If release metadata was merged but not yet tagged or published and the rule exposes a wrong increment, stop before tagging, correct it through a new PR, and never rewrite published versions.

A release tag must be `v<version>` and match `package.json` `version` exactly. Stable versions omit a prerelease suffix; versions with `-` use the npm `next` tag and GitHub prerelease flag. Never rewrite published tags or overwrite published versions; ship corrections in a new version.

### Auto-generated release notes

New GitHub Releases use GitHub's native release-note generation, not a hand-maintained changelog. The release job creates a new release with `gh release create --generate-notes`, so GitHub summarizes merged pull requests and contributors since the previous release. Do not replace that flag with `--notes-file` or require a new versioned Markdown note in CI.

[.github/release.yml](.github/release.yml) configures the native generator. Category order matters because GitHub places a merged PR in the first matching category: breaking changes (`breaking-change`), features (`enhancement`), bug fixes (`bug`), accessibility (`accessibility`), documentation (`documentation`), then everything else through `"*"`. PRs labeled `skip-release-notes`, `duplicate`, `invalid`, or `wontfix` are excluded. Maintainers and AI agents must label each release-impacting PR with its actual type plus `breaking-change` when migration is required; label release-preparation and other excluded housekeeping PRs with `skip-release-notes` before merge. The generated body is still checked after publication for expected categories, merged PRs, and contributors, but it is not edited into a handwritten file.

### `release.yml`

[.github/workflows/release.yml](.github/workflows/release.yml) runs only for pushed `v*` tags and is serialized per tag. It has three jobs:

1. `verify` calls the reusable CI workflow with `contents: read`.
2. `release`, gated by `needs: verify`, holds only `contents: write`. It installs locked dependencies, validates the tag and package version, runs `npm pack --pack-destination dist --json`, verifies package identity plus the runtime file allowlist, and writes `SHA256SUMS.txt`. It creates a GitHub Release with the versioned `.tgz`, checksum file, and notes generated by GitHub from merged-PR labels and contributors, or verifies an existing release instead of recreating it. Existing-release verification requires a published, non-draft release with the expected prerelease flag and a non-empty body, requires stable releases to be the repository's latest release, downloads both existing assets, and compares the tarball and `SHA256SUMS.txt` byte-for-byte with the rebuilt artifacts. The release-creation job has no npm credentials.
3. `npm` needs both `verify` and `release`, receives `NPM_TOKEN`, and has only `contents: read`. It delegates to the standalone npm workflow only after GitHub Release creation/verification succeeds.

### `publish-npm.yml`

[.github/workflows/publish-npm.yml](.github/workflows/publish-npm.yml) is a separate workflow supporting reusable `workflow_call` from release and manual `workflow_dispatch` with a `tag` input. To retry only the npm stage, run **Actions → Publish npm → Run workflow** and provide the full tag, such as `v0.4.0`. Concurrency is grouped by tag and never cancels an active publish.

The job checks out the tag, proves HEAD matches the tag commit and package version, downloads the `.tgz` and `SHA256SUMS.txt` from that GitHub Release, and runs `sha256sum -c SHA256SUMS.txt`. It never rebuilds the package.

Publishing uses the pinned `npm@11.16.0` CLI and explicitly targets the local path `./dist/${TGZ}`. The leading `./` is required so npm does not interpret `dist/...tgz` as a GitHub repository shorthand. Stable versions publish with `--access public` and `latest`; prerelease versions use `--tag next`. Published verification compares the registry `version`, `dist.tarball`, and `dist.integrity` with the downloaded release tarball's computed SHA-512 integrity and expected registry URL, and requires the expected dist-tag to point at the exact version. `scripts/verify-npm-publish.mjs` performs those comparisons. An existing exact version with mismatching metadata fails immediately instead of being accepted; newly published versions can take time to propagate, so verification retries every 5 seconds for at most 36 attempts (180 seconds) before reporting failure.

The publish step receives the encrypted repository secret `NPM_TOKEN` as `NODE_AUTH_TOKEN`; no token is stored in repository files or command arguments. Use a granular npm token limited to this package, with publish permission and a defined expiry. The bootstrap release used this secret because Trusted Publishing requires an existing package. After configuring the package on npmjs.com under **Settings → Trusted publishing** for GitHub user `ljxme`, repository `dsh-model-rollcall`, workflow filename `publish-npm.yml`, and allowed action `npm publish`, the job can be migrated to OIDC `id-token: write` and the long-lived secret revoked.

All third-party Actions must be official GitHub Actions pinned to a full verified commit SHA. `GH_TOKEN` is scoped to the job that needs it; `NPM_TOKEN` is exposed only to the publish step.
