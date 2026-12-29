import * as React from 'react'
import PLUGIN_ICON_SVG from '../../assets/icon.svg'
import PANEL_STYLES from './styles.css'

const { useCallback, useEffect, useId, useRef, useState } = React
const h = React.createElement

const NS = 'dsh-model-rollcall'
const API_ROOT = '/dsh-model-rollcall'
const DEFAULT_CONCURRENCY = 3
const DEFAULT_MAX_TOKENS = 16
const DEFAULT_RETRY_DELAY_MS = 750
const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_EMBED_IN_PROVIDER_CARDS = true
const DEFAULT_COLLAPSE_IN_PROVIDER_CARDS = true

type Translate = (key: string, params?: Record<string, string | number>) => string
type ProbeStatus = 'available' | 'unavailable' | 'inconclusive' | 'mismatch'
type UiStatus = ProbeStatus | 'queued' | 'running' | 'skipped' | 'unselected'
type StopKind = 'provider' | 'user' | null

interface ProbeUsage {
  [field: string]: number | undefined
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

interface ProbeResult {
  status: UiStatus
  code?: string
  providerWide?: boolean
  attempts?: number
  latencyMs?: number
  firstTokenMs?: number
  detail?: string
  reason?: 'stopped' | 'cancelled'
  usage?: ProbeUsage
}

type LatencyTier = 'fast' | 'medium' | 'slow'

interface ResultPart {
  key: string
  text: string
  tier?: LatencyTier
}

interface ModelInfo {
  id: string
  name: string
  description?: string
  nonChat: boolean
}

interface ProviderInfo {
  id: string
  name: string
  models: ModelInfo[]
  error?: string
  namespace?: string
}

interface SaveState {
  status: 'idle' | 'saving' | 'saved' | 'restored' | 'unchanged' | 'error'
  count?: number
  message?: string
  intent?: 'save' | 'restore'
}

interface SaveListDiff {
  added: string[]
  removed: string[]
  unchanged: boolean
}

interface RefreshState {
  status: 'idle' | 'refreshing' | 'success' | 'error'
  count?: number
  message?: string
}

interface CatalogState {
  status: 'loading' | 'ready' | 'error'
  providers: ProviderInfo[]
  error: string | null
}

interface ProbeNotice {
  kind: 'stopped'
  code: string
  detail: string
  providerWide: boolean
}

interface ResultCounts {
  total: number
  done: number
  available: number
  unavailable: number
  inconclusive: number
  mismatch: number
  skipped: number
}

interface BatchHandle {
  promise: Promise<Map<string, ProbeResult>>
  cancel(): void
  readonly stopKind: StopKind
}

interface ProbeBatchOptions {
  providerId: string
  models: readonly Pick<ModelInfo, 'id'>[]
  fetchImpl?: typeof globalThis.fetch
  concurrency?: number
  onUpdate?: (id: string, result: ProbeResult) => void
}

interface SlotRegistrationOptions {
  name: string
  key?: string
  id?: string
  order?: number
  label?: string | (() => string)
  locale?: string
}

interface SettingsPathOperation {
  op: 'set'
  path: readonly string[]
  value: unknown
}

interface PluginSettings {
  timeoutMs: number
  retryDelayMs: number
  maxTokens: number
  concurrency: number
  embedInProviderCards: boolean
  collapseInProviderCards: boolean
}

interface SettingsDraft {
  timeoutMs: string
  retryDelayMs: string
  maxTokens: string
  concurrency: string
  embedInProviderCards: boolean
  collapseInProviderCards: boolean
}

type NumericSettingKey = 'timeoutMs' | 'retryDelayMs' | 'maxTokens' | 'concurrency'

interface ConfigFormSnapshot<T> {
  status: 'loading' | 'ready' | 'unavailable'
  value: T | undefined
  revision?: number | undefined
  writable: boolean
}

interface ConfigForm<T> {
  getSnapshot(): ConfigFormSnapshot<T>
  subscribe(listener: () => void): () => void
  mutate(operations: readonly SettingsPathOperation[], expectedRevision?: number): Promise<boolean>
}

interface ClientContext {
  effect(factory: () => (() => void) | undefined, label?: string): void
  locale: {
    register(namespace: string, dictionaries: Record<string, unknown>): () => void
    bind(namespace: string): Translate
    subscribe(listener: () => void): () => void
  }
  slots: {
    inject(name: string, callback: () => (() => void) | undefined): void
    register<P>(options: SlotRegistrationOptions, component: (props: P) => unknown): () => void
  }
  configForms: {
    get<T = unknown>(entryId: string): ConfigForm<T>
  }
}

type NamespaceDiscoveryStatus = 'idle' | 'loading' | 'ready' | 'error'

interface NamespaceDiscoverySnapshot {
  status: NamespaceDiscoveryStatus
  message?: string
}

interface NamespaceDiscoveryController {
  getSnapshot(): NamespaceDiscoverySnapshot
  subscribe(listener: () => void): () => void
  retry(): void
  publish(next: NamespaceDiscoverySnapshot): void
  setRetry(callback: () => void): void
}

function createNamespaceDiscoveryController(): NamespaceDiscoveryController {
  let snapshot: NamespaceDiscoverySnapshot = { status: 'idle' }
  let retry = (): void => {}
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    retry: () => {
      retry()
    },
    publish(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
    setRetry(callback) {
      retry = callback
    },
  }
}

interface ProviderCardOwnerProps {
  provider?: {
    provider?: unknown
    displayName?: unknown
    active?: unknown
  }
  configured?: unknown
  keyConfigured?: unknown
}

const PROVIDER_CARD_SLOT = 'settings.models.provider-card'
const SETTINGS_SECTION_SLOT = 'settings.section'
const SETTINGS_SECTION_ICON_SLOT = 'settings.section.icon'
const SETTINGS_SECTION_ID = NS
const PLUGIN_ICON_SRC = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(PLUGIN_ICON_SVG)}`
const KNOWN_PROVIDER_NAMESPACES = ['llm-pi-ai', 'llm-deepseek-api-key'] as const
const SETTING_LIMITS: Readonly<Record<NumericSettingKey, { min: number; max: number; fallback: number }>> = {
  timeoutMs: { min: 1_000, max: 600_000, fallback: DEFAULT_TIMEOUT_MS },
  retryDelayMs: { min: 0, max: 60_000, fallback: DEFAULT_RETRY_DELAY_MS },
  maxTokens: { min: 1, max: 4_096, fallback: DEFAULT_MAX_TOKENS },
  concurrency: { min: 1, max: 16, fallback: DEFAULT_CONCURRENCY },
}
const NUMERIC_SETTING_KEYS: readonly NumericSettingKey[] = ['timeoutMs', 'retryDelayMs', 'maxTokens', 'concurrency']
const NUMERIC_SETTING_FIELDS: readonly { key: NumericSettingKey; label: string; hint: string }[] = [
  { key: 'timeoutMs', label: 'timeoutLabel', hint: 'timeoutHint' },
  { key: 'retryDelayMs', label: 'retryDelayLabel', hint: 'retryDelayHint' },
  { key: 'maxTokens', label: 'maxTokensLabel', hint: 'maxTokensHint' },
  { key: 'concurrency', label: 'concurrencyLabel', hint: 'concurrencyHint' },
]
const LATENCY_TIER_LIMITS = { fastMaxMs: 1_000, mediumMaxMs: 3_000 } as const
const LATENCY_TIER_KEYS: Readonly<Record<LatencyTier, string>> = {
  fast: 'latencyFast',
  medium: 'latencyMedium',
  slow: 'latencySlow',
}
const DEFAULT_PLUGIN_SETTINGS: Readonly<PluginSettings> = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS,
  collapseInProviderCards: DEFAULT_COLLAPSE_IN_PROVIDER_CARDS,
})

const ZH = {
  title: '模型点名',
  intro: '检测当前提供商的模型，并可将通过检测的可用模型保存为该提供商的模型列表。',
  settingsNav: '模型点名',
  settingsTitle: '模型点名设置',
  settingsIntro:
    '选择模型点名的使用方式并调整检测参数。设置只保存到 DSH 中本插件自己的配置，不会改写其他插件、提供商模型或凭证。',
  settingsModeLegend: '使用方式',
  embedLabel: '嵌入提供商界面',
  embedHint: '开启时在各可编辑提供商界面提供模型点名；关闭并保存后隐藏内嵌入口，改用本页的独立工作台。',
  embedOnNote: '内嵌模式已启用。可在支持的提供商界面使用模型点名；需要脱离提供商界面时，关闭此选项并保存。',
  embedOffNote: '独立模式已启用。提供商界面不显示模型点名，请在下方选择提供商使用检测、刷新与保存。',
  collapseLabel: '内嵌面板默认折叠',
  collapseHint:
    '开启时，提供商卡片中的模型点名只显示一行入口，展开后才读取模型目录并开始新的检测会话；收起会中止进行中的检测并清除未保存的结果。关闭并保存后，内嵌面板始终完整显示。',
  expandPanel: '展开',
  collapsePanel: '收起',
  collapseWarning: '收起会中止进行中的检测并清除未保存结果。',
  collapseExpandHint: '展开后读取模型目录并开始新的检测会话。',
  embedToggleAria: '{action}模型点名',
  settingsParamsLegend: '检测参数',
  settingsParamsHint:
    '保存后的参数用于后续检测；在独立工作台进行检测时保存数值参数会重启工作台、取消当前检测并丢弃未保存结果。每次请求在浏览器与 DSH 宿主中均使用这里保存的值。',
  settingsRestartWarning: '保存检测参数会重启下方的独立工作台，取消正在进行的检测并丢弃未保存结果。',
  timeoutLabel: '单次尝试超时（毫秒）',
  retryDelayLabel: '重试等待时间（毫秒）',
  maxTokensLabel: '每次请求输出上限（token）',
  concurrencyLabel: '并发检测数量',
  timeoutHint: '1000–600000，默认 30000。每次上游尝试的超时。',
  retryDelayHint: '0–60000，默认 750。不确定错误最多重试一次前的等待。',
  maxTokensHint: '1–4096，默认 16。推理模型可能需要更高上限才能输出可见口令。',
  concurrencyHint: '1–16，默认 3。浏览器同时发送的检测请求数量。',
  settingsRangeError: '请输入 {min} 到 {max} 之间的整数。',
  settingsSave: '保存设置',
  settingsSaving: '正在保存…',
  settingsReset: '恢复默认值',
  settingsLoading: '正在读取插件设置…',
  settingsUnavailable: '当前 DSH 无法提供本插件的配置，暂时不能读取或保存设置。',
  settingsReadOnly: '当前 DSH 配置为只读，无法保存设置。',
  settingsSaved: '设置已保存。',
  settingsNoChanges: '设置没有变化，无需保存。',
  settingsRejected: 'DSH 拒绝了设置更改；请检查配置或并发修改后重试。',
  settingsSaveFailed: '保存设置失败：{message}',
  settingsDefaultsRestored: '已恢复默认设置。',
  settingsInvalid: '请先修正标出的参数。',
  standaloneHeading: '独立工作台',
  standaloneHint: '选择一个已保存、当前可路由且模型列表可在 DSH 设置中编辑的提供商。',
  standaloneProvider: '提供商',
  standaloneLoading: '正在读取可编辑提供商…',
  standaloneLoadFailed: '无法读取可编辑提供商：{message}',
  standaloneEmpty: '当前没有可选的已保存且可编辑提供商。',
  standaloneRetry: '重试',
  namespaceDiscoveryFailed: '未能加载全部嵌入式提供商入口：{message}。内置入口仍可使用，可重试刷新',
  scopeNote:
    '只处理当前提供商中模型列表可在 DSH 设置中编辑、已保存且当前可路由的模型；检测本身只读；只有点击“保存到提供商”才会更新该提供商的模型列表，不会改动其他设置。',
  refresh: '重新载入',
  refreshHint: '重新读取 DSH 当前已保存的模型列表，不会恢复已移除的模型。',
  modelToolbarHint: '“重新载入”只读取 DSH 已保存列表；“刷新模型”获取提供商完整目录。两者都不会修改已保存设置。',
  refreshModels: '刷新模型',
  refreshingModels: '正在刷新…',
  refreshModelsHint: '从提供商重新获取完整模型目录；不会修改已保存设置。',
  refreshSuccess: '已刷新完整模型目录，共 {count} 个模型。',
  refreshFailed: '刷新完整模型列表失败：{message}',
  refreshErrorUnavailable: '当前 DSH 适配器不支持完整模型发现，或没有可读取的模型列表端点。',
  refreshErrorEmpty: '提供商没有返回任何模型，已保留原列表。',
  refreshErrorSettings: '当前无法读取 DSH 设置，请稍后重试。',
  refreshErrorFailed: '无法读取提供商的完整模型列表：{detail}',
  loading: '正在读取模型列表…',
  loadFailed: '无法读取模型列表：{message}',
  invalidCatalog: '模型目录响应格式不正确。',
  providerUnavailable: '当前卡片对应的提供商尚未就绪，或模型列表不可编辑。请先保存提供商并确认它已在 DSH 中配置。',
  providerLoadError: '模型目录读取失败：{message}',
  providerEmpty: '这个提供商没有列出可检测的模型。',
  filterPlaceholder: '筛选模型…',
  filterAria: '按模型 ID、名称或描述筛选',
  selectAll: '全选',
  clearAll: '清空',
  selectedCount: '{selected} / {total} 已选择',
  nonChatBadge: '非对话类',
  nonChatHint: '按名称推测不是对话模型，默认不勾选。',
  noMatches: '没有匹配的模型。',
  start: '检测可用模型',
  restart: '重新检测',
  running: '检测中…',
  cancel: '取消检测',
  save: '保存到提供商',
  saving: '正在保存…',
  saveSuccess: '已保存 {count} 个模型到该提供商。',
  saveFailed: '保存失败：{message}',
  saveHint: '可随时将当前勾选的模型保存为该提供商的模型列表；检测只用于辅助筛选，不会自动保存。',
  saveSummary: '将把已勾选的 {count} 个模型保存到该提供商；未勾选的模型会从此列表移除。',
  saveNeedOne:
    '当前没有勾选模型。DSH 不支持保存真正的空模型列表：pi-ai 会将空列表恢复为内置目录，自定义路由也可能拒绝；至少勾选一个模型才能保存。',
  saveConfirmTitle: '确认保存到提供商',
  saveConfirmIntro: '保存会替换该提供商的可编辑模型列表。仍保留的模型会留下原有的自定义名称和容量。',
  saveConfirmAdded: '将新增 {count} 个：{ids}',
  saveConfirmAddedMore: '将新增 {count} 个：{ids}，另有 {extra} 个',
  saveConfirmRemoved: '将移除 {count} 个：{ids}',
  saveConfirmRemovedMore: '将移除 {count} 个：{ids}，另有 {extra} 个',
  saveConfirmReplace: '确认替换',
  saveConfirmAppend: '改为追加，不移除未勾选模型',
  saveConfirmCancel: '取消',
  saveNoChanges: '勾选与当前已保存列表一致，没有需要写入的更改。',
  saveUndo: '撤销本次保存',
  saveUndoWorking: '正在撤销…',
  saveRestored: '已恢复保存前的模型列表。',
  undoExpired: '撤销已失效。请重新载入列表后再核对。',
  saveErrorNotInCatalog: '所选模型不在当前目录中，刷新也未能确认它属于该提供商。',
  saveErrorConflict: '提供商设置在读取之后变过。请重新载入后再保存。',
  saveErrorSettings: '当前无法读取 DSH 设置，这次没有保存。',
  saveErrorUnsupported: '该提供商没有可通过 DSH 设置编辑的模型列表。',
  saveErrorCatalog: '无法读取当前模型目录，这次没有保存。',
  saveErrorRejected: 'DSH 拒绝了模型列表更新：{detail}',
  progressLabel: '模型检测进度',
  progressText: '已完成 {done} / {total}',
  costNote:
    '每个模型会发送一条真实生成请求，只有可见回复严格匹配指定口令 ROLLCALL_OK 才算可用（输出上限 {tokens} token；限流、超时或上游异常最多重试一次），可能产生少量费用。',
  statusQueued: '等待中',
  statusRunning: '检测中',
  statusAvailable: '可用',
  statusUnavailable: '不可用',
  statusInconclusive: '无法确认',
  statusMismatch: '回复不符',
  statusSkipped: '未检测',
  statusUnselected: '未选择',
  summaryTitle: '本次结果',
  summaryAvailable: '可用 {count}',
  summaryUnavailable: '不可用 {count}',
  summaryInconclusive: '无法确认 {count}',
  summaryMismatch: '回复不符 {count}',
  summarySkipped: '未检测 {count}',
  skippedCancelled: '已取消检测。',
  skippedStopped: '受提供商级错误影响，未继续检测。',
  stoppedNotice: '检测已中止：{reason} 其余模型未继续检测。',
  latencyMs: '总耗时 {ms} ms',
  firstTokenMs: '首字延迟 {ms} ms',
  latencyFast: '快',
  latencyMedium: '一般',
  latencySlow: '偏慢',
  latencyTierText: '{latency}（{tier}）',
  attemptsUsed: '经过 {attempts} 次尝试',
  tokensUsed: '{tokens} tokens',
  reasonAuth: '认证失败，请检查该提供商的 API Key 或登录状态。',
  reasonForbidden: '当前账号或密钥没有访问这个模型的权限。',
  reasonQuota: '额度不足或账户配额受限。',
  reasonRateLimit: '触发了限流，暂时无法确认。',
  reasonTimeout: '响应超时，未能在限定时间内完成。',
  reasonServer: '上游服务返回了异常状态。',
  reasonTransport: '无法连接到上游服务。',
  reasonStreamClosed: '响应流提前中断，没有收到完成状态。',
  reasonMalformed: '模型返回了空响应或格式异常的响应。',
  reasonModelMissing: '模型不存在、已下线或当前账号不可用。',
  reasonContentRefused: '模型拒绝了测试提示，未返回指定口令。',
  reasonUnexpectedContent: '模型返回了文本，但内容不是要求的固定口令 ROLLCALL_OK。',
  reasonRejected: '上游拒绝了探测请求（{code}）。',
  reasonRejectedDetail: '上游拒绝了探测请求：{detail}',
  reasonRequestFailed: '插件接口请求失败：{detail}',
  reasonCancelled: '请求已取消。',
  reasonUnknown: '未能判定（{code}）。',
}

const EN = {
  title: 'Model rollcall',
  intro: "Check this provider's models and save the available ones as its model list.",
  settingsNav: 'Model Rollcall',
  settingsTitle: 'Model Rollcall settings',
  settingsIntro:
    "Choose how Model Rollcall is surfaced and tune its check parameters. Settings are saved only to this plugin's own DSH configuration; other plugins, provider models, and credentials are never rewritten.",
  settingsModeLegend: 'Usage mode',
  embedLabel: 'Integrate into provider surfaces',
  embedHint:
    'When enabled, Model Rollcall is offered inside editable provider surfaces. Turn it off and save to hide the embedded entry and use the standalone workbench on this page instead.',
  embedOnNote:
    'Embedded mode is enabled. Model Rollcall is available inside supported provider surfaces; turn this option off and save to use it independently.',
  embedOffNote:
    'Standalone mode is enabled. Model Rollcall is not shown in provider surfaces; choose a provider below to check, refresh, and save.',
  collapseLabel: 'Collapse embedded panels by default',
  collapseHint:
    'When enabled, Model Rollcall in provider cards shows only a one-line entry; expanding it loads the model catalog and starts a fresh check session, while collapsing cancels any check in progress and discards unsaved results. Turn this off and save to keep embedded panels fully expanded.',
  expandPanel: 'Expand',
  collapsePanel: 'Collapse',
  collapseWarning: 'Collapsing cancels any check in progress and discards unsaved results.',
  collapseExpandHint: 'Expanding loads the model catalog and starts a fresh check session.',
  embedToggleAria: '{action} Model Rollcall',
  settingsParamsLegend: 'Check parameters',
  settingsParamsHint:
    'Saved values apply to later checks. Saving numeric parameters while the standalone workbench is running restarts it, cancels the active check, and discards unsaved results. Each request uses the saved values in both the browser and the DSH Host.',
  settingsRestartWarning:
    'Saving check parameters restarts the standalone workbench below, cancels any check in progress, and discards unsaved results.',
  timeoutLabel: 'Timeout per attempt (ms)',
  retryDelayLabel: 'Retry delay (ms)',
  maxTokensLabel: 'Output cap per request (tokens)',
  concurrencyLabel: 'Concurrent checks',
  timeoutHint: '1000–600000, default 30000. Timeout for each upstream attempt.',
  retryDelayHint: '0–60000, default 750. Wait before the single retry of an inconclusive request.',
  maxTokensHint: '1–4096, default 16. Reasoning models may need a higher cap before emitting the visible token.',
  concurrencyHint: '1–16, default 3. Number of check requests the browser runs at once.',
  settingsRangeError: 'Enter a whole number from {min} to {max}.',
  settingsSave: 'Save settings',
  settingsSaving: 'Saving…',
  settingsReset: 'Restore defaults',
  settingsLoading: 'Loading plugin settings…',
  settingsUnavailable:
    "This DSH installation cannot provide the plugin's configuration right now, so settings cannot be read or saved.",
  settingsReadOnly: 'DSH configuration is read-only; settings cannot be saved.',
  settingsSaved: 'Settings saved.',
  settingsNoChanges: 'No settings changed; there is nothing to save.',
  settingsRejected: 'DSH rejected the settings change. Check the configuration or concurrent edits and try again.',
  settingsSaveFailed: 'Could not save settings: {message}',
  settingsDefaultsRestored: 'Default settings restored.',
  settingsInvalid: 'Fix the highlighted parameters first.',
  standaloneHeading: 'Standalone workbench',
  standaloneHint: 'Choose a saved, currently routable provider whose model list is editable in DSH settings.',
  standaloneProvider: 'Provider',
  standaloneLoading: 'Loading editable providers…',
  standaloneLoadFailed: 'Could not load editable providers: {message}',
  standaloneEmpty: 'No saved, editable provider is available right now.',
  standaloneRetry: 'Retry',
  namespaceDiscoveryFailed:
    'Could not load every embedded provider entry: {message}. Built-in entries remain available; you can retry',
  scopeNote:
    "Only this provider's saved, currently routable models whose list is editable in DSH settings are handled here. Checks are read-only. Only Save to provider updates this provider's model list; other settings are left unchanged.",
  refresh: 'Reload',
  refreshHint: 'Reload the model list currently saved in DSH; this does not restore removed models.',
  modelToolbarHint:
    "Reload reads the model list saved in DSH; Refresh models fetches the provider's complete catalog. Neither changes saved settings.",
  refreshModels: 'Refresh models',
  refreshingModels: 'Refreshing…',
  refreshModelsHint: "Fetch the provider's complete model catalog through DSH without changing saved settings.",
  refreshSuccess: 'Full model catalog refreshed: {count} models.',
  refreshFailed: 'Could not refresh the full model list: {message}',
  refreshErrorUnavailable:
    'This DSH adapter does not support full model discovery or has no readable model-list endpoint.',
  refreshErrorEmpty: 'The provider returned no models; the existing list was kept.',
  refreshErrorSettings: 'DSH settings cannot be read right now. Try again shortly.',
  refreshErrorFailed: "Could not read the provider's complete model list: {detail}",
  loading: 'Loading models…',
  loadFailed: 'Could not load models: {message}',
  invalidCatalog: 'The model catalog response was not valid.',
  providerUnavailable:
    "This card's provider is not ready or its model list is not editable. Save the provider first and confirm it is configured in DSH.",
  providerLoadError: 'Could not read this model catalog: {message}',
  providerEmpty: 'This provider lists no models to check.',
  filterPlaceholder: 'Filter models…',
  filterAria: 'Filter models by ID, name, or description',
  selectAll: 'Select all',
  clearAll: 'Clear',
  selectedCount: '{selected} / {total} selected',
  nonChatBadge: 'Non-chat',
  nonChatHint: 'The name suggests a non-chat model; it starts unchecked.',
  noMatches: 'No models match this filter.',
  start: 'Check available models',
  restart: 'Check again',
  running: 'Checking…',
  cancel: 'Cancel',
  save: 'Save to provider',
  saving: 'Saving…',
  saveSuccess: 'Saved {count} models to this provider.',
  saveFailed: 'Could not save: {message}',
  saveHint:
    "You can save the currently checked models as this provider's model list at any time. Checks only help you choose and never save automatically.",
  saveSummary:
    "{count} checked models will replace this provider's model list; unchecked models will be removed from it.",
  saveNeedOne:
    'No models are checked. DSH cannot save a truly empty model list: pi-ai treats an empty list as restoring its built-in catalog, and custom routes may reject it. Check at least one model to save.',
  saveConfirmTitle: 'Confirm save to provider',
  saveConfirmIntro:
    "Saving replaces this provider's editable model list. Models that stay keep their custom names and capacities.",
  saveConfirmAdded: 'Adding {count}: {ids}',
  saveConfirmAddedMore: 'Adding {count}: {ids}, plus {extra} more',
  saveConfirmRemoved: 'Removing {count}: {ids}',
  saveConfirmRemovedMore: 'Removing {count}: {ids}, plus {extra} more',
  saveConfirmReplace: 'Replace list',
  saveConfirmAppend: 'Append instead, and keep unchecked models',
  saveConfirmCancel: 'Cancel',
  saveNoChanges: 'The selection matches the saved list, so there is nothing to write.',
  saveUndo: 'Undo this save',
  saveUndoWorking: 'Undoing…',
  saveRestored: 'Restored the model list from before this save.',
  undoExpired: 'Undo is no longer available. Reload the list and check it again.',
  saveErrorNotInCatalog:
    'A selected model is not in the current catalog, and refresh could not confirm that it belongs to this provider.',
  saveErrorConflict: 'The provider settings changed after they were read. Reload the list and save again.',
  saveErrorSettings: 'DSH settings cannot be read right now, so nothing was saved.',
  saveErrorUnsupported: 'This provider has no model list that DSH settings can edit.',
  saveErrorCatalog: 'The current model catalog could not be read, so nothing was saved.',
  saveErrorRejected: 'DSH rejected the model list update: {detail}',
  progressLabel: 'Model check progress',
  progressText: '{done} / {total} finished',
  costNote:
    'Each model receives one real generation request and is available only when its visible reply matches ROLLCALL_OK exactly (output cap {tokens} tokens; rate limits, timeouts, or upstream errors are retried at most once). Small usage charges may apply.',
  statusQueued: 'Queued',
  statusRunning: 'Checking',
  statusAvailable: 'Available',
  statusUnavailable: 'Unavailable',
  statusInconclusive: 'Inconclusive',
  statusMismatch: 'Reply mismatch',
  statusSkipped: 'Not checked',
  statusUnselected: 'Not selected',
  summaryTitle: 'Results',
  summaryAvailable: 'Available {count}',
  summaryUnavailable: 'Unavailable {count}',
  summaryInconclusive: 'Inconclusive {count}',
  summaryMismatch: 'Reply mismatch {count}',
  summarySkipped: 'Not checked {count}',
  skippedCancelled: 'Check cancelled.',
  skippedStopped: 'Not checked because of a provider-wide error.',
  stoppedNotice: 'Check stopped: {reason} The remaining models were not checked.',
  latencyMs: 'Total {ms} ms',
  firstTokenMs: 'First token {ms} ms',
  latencyFast: 'fast',
  latencyMedium: 'medium',
  latencySlow: 'slow',
  latencyTierText: '{latency} ({tier})',
  attemptsUsed: '{attempts} attempts',
  tokensUsed: '{tokens} tokens',
  reasonAuth: 'Authentication failed. Check the API key or sign-in state for this provider.',
  reasonForbidden: 'This account or key is not allowed to access this model.',
  reasonQuota: 'Insufficient balance or account quota.',
  reasonRateLimit: 'Rate limited; availability could not be confirmed.',
  reasonTimeout: 'The response timed out before a terminal status arrived.',
  reasonServer: 'The upstream service returned an error status.',
  reasonTransport: 'Could not connect to the upstream service.',
  reasonStreamClosed: 'The response stream ended before a terminal status arrived.',
  reasonMalformed: 'The model returned an empty or malformed response.',
  reasonModelMissing: 'The model is missing, retired, or unavailable to this account.',
  reasonContentRefused: 'The model refused the probe prompt and did not return the expected token.',
  reasonUnexpectedContent: 'The model returned text, but it did not match the required probe token ROLLCALL_OK.',
  reasonRejected: 'The upstream rejected the probe request ({code}).',
  reasonRejectedDetail: 'The upstream rejected the probe request: {detail}',
  reasonRequestFailed: 'The plugin request failed: {detail}',
  reasonCancelled: 'The request was cancelled.',
  reasonUnknown: 'Inconclusive ({code}).',
}

const STATUS_VALUES = new Set<string>(['available', 'unavailable', 'inconclusive', 'mismatch'])
const AUTH_CODES = new Set([
  'AUTH',
  'INVALID_CREDENTIAL',
  'MISSING_CREDENTIAL',
  'NO_CREDENTIAL_STORE',
  'ACCOUNT_TOKEN_INVALID',
  'ACCOUNT_SIGN_IN_REQUIRED',
  'HTTP_401',
])
const QUOTA_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'])
const RATE_CODES = new Set(['RATE_LIMIT', 'HTTP_429', 'HTTP_425'])
const MISSING_MODEL_CODES = new Set([
  'UNKNOWN_MODEL',
  'MODEL_UNSUPPORTED',
  'INVALID_MODEL_INFO',
  'INVALID_MODEL_CONTEXT',
  'INVALID_MODEL_MAX_TOKENS',
  'INVALID_MODEL_REASONING',
  'HTTP_404',
  'HTTP_410',
])
const REJECTED_CODES = new Set([
  'INVALID_REQUEST',
  'UNSUPPORTED_CONTENT',
  'UNSUPPORTED_OPTION',
  'UNSUPPORTED_REASONING_EFFORT',
  'HTTP_400',
  'HTTP_405',
  'HTTP_406',
  'HTTP_409',
  'HTTP_412',
  'HTTP_413',
  'HTTP_415',
  'HTTP_422',
])
const SUMMARY_ITEMS = [
  ['available', 'summaryAvailable'],
  ['unavailable', 'summaryUnavailable'],
  ['inconclusive', 'summaryInconclusive'],
  ['mismatch', 'summaryMismatch'],
  ['skipped', 'summarySkipped'],
] as const
const STATUS_LABEL_KEYS: Record<UiStatus, string> = {
  queued: 'statusQueued',
  running: 'statusRunning',
  available: 'statusAvailable',
  unavailable: 'statusUnavailable',
  inconclusive: 'statusInconclusive',
  mismatch: 'statusMismatch',
  skipped: 'statusSkipped',
  unselected: 'statusUnselected',
}
const SAVE_PREVIEW_LIMIT = 8

function sanitizeControlCharacters(value: string): string {
  let sanitized = ''
  for (const character of value) {
    const code = character.charCodeAt(0)
    sanitized += code <= 0x1f || code === 0x7f ? ' ' : character
  }
  return sanitized
}

function safeDetail(value: unknown, max = 400): string {
  if (typeof value !== 'string') return ''
  const text = sanitizeControlCharacters(value).replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

function normalizeUsage(value: unknown): ProbeUsage | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const source = value as Record<string, unknown>
  const usage: ProbeUsage = {}
  for (const field of [
    'inputTokens',
    'outputTokens',
    'totalTokens',
    'cacheReadTokens',
    'cacheWriteTokens',
    'reasoningTokens',
  ]) {
    const number = source[field]
    if (typeof number === 'number' && Number.isFinite(number) && number >= 0) usage[field] = Math.round(number)
  }
  return Object.keys(usage).length === 0 ? undefined : usage
}

function normalizeProbePayload(payload: unknown): ProbeResult {
  const source = asRecord(payload)
  const payloadStatus = source?.status
  if (!STATUS_VALUES.has(payloadStatus as UiStatus)) {
    return {
      status: 'inconclusive',
      code: 'INVALID_RESPONSE',
      detail: 'The probe endpoint returned an unexpected result.',
      providerWide: false,
      attempts: 1,
      latencyMs: 0,
    }
  }
  const detail = safeDetail(source?.detail)
  const usage = normalizeUsage(source?.usage)
  const status = payloadStatus as ProbeStatus
  const reportedLatency = source?.latencyMs
  const latencyMs =
    typeof reportedLatency === 'number' && Number.isFinite(reportedLatency) && reportedLatency >= 0
      ? Math.round(reportedLatency)
      : undefined
  const reportedFirstToken = source?.firstTokenMs
  const firstTokenMs =
    typeof reportedFirstToken === 'number' &&
    Number.isFinite(reportedFirstToken) &&
    (status !== 'available' || reportedFirstToken >= 0)
      ? Math.max(0, Math.round(reportedFirstToken))
      : undefined
  const reportedCode = source?.code
  const reportedAttempts = source?.attempts
  return {
    status,
    code: typeof reportedCode === 'string' && reportedCode.length > 0 ? reportedCode.slice(0, 80) : 'UNKNOWN',
    providerWide: status === 'unavailable' && source?.providerWide === true,
    attempts:
      typeof reportedAttempts === 'number' && Number.isInteger(reportedAttempts) && reportedAttempts > 0
        ? reportedAttempts
        : 1,
    ...(status === 'available' ? (latencyMs === undefined ? {} : { latencyMs }) : { latencyMs: latencyMs ?? 0 }),
    ...(firstTokenMs === undefined ? {} : { firstTokenMs }),
    ...(detail.length === 0 ? {} : { detail }),
    ...(usage === undefined ? {} : { usage }),
  }
}

function normalizeProviders(value: unknown): ProviderInfo[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const providers: ProviderInfo[] = []
  for (const raw of value as unknown[]) {
    const provider = asRecord(raw)
    const id = provider?.id
    if (
      provider === undefined ||
      typeof id !== 'string' ||
      id.length === 0 ||
      provider.savable !== true ||
      seen.has(id)
    )
      continue
    seen.add(id)
    const models: ModelInfo[] = []
    const modelIds = new Set<string>()
    if (Array.isArray(provider.models)) {
      for (const rawModel of provider.models as unknown[]) {
        const model = asRecord(rawModel)
        const modelId = model?.id
        if (model === undefined || typeof modelId !== 'string' || modelId.length === 0 || modelIds.has(modelId))
          continue
        modelIds.add(modelId)
        const modelName = model.name
        const modelDescription = model.description
        models.push({
          id: modelId,
          name: typeof modelName === 'string' && modelName.length > 0 ? modelName : modelId,
          ...(typeof modelDescription === 'string' && modelDescription.length > 0
            ? { description: safeDetail(modelDescription, 240) }
            : {}),
          nonChat: model.nonChat === true,
        })
      }
    }
    const name = provider.name
    const error = provider.error
    const namespace = provider.namespace
    providers.push({
      id,
      name: typeof name === 'string' && name.length > 0 ? name : id,
      models,
      ...(typeof error === 'string' && error.length > 0 ? { error: safeDetail(error) } : {}),
      ...(typeof namespace === 'string' && namespace.length > 0 ? { namespace: safeDetail(namespace, 128) } : {}),
    })
  }
  return providers
}

function mergeRefreshedModels(
  providerId: string,
  providerName: string,
  existing: readonly ModelInfo[],
  raw: unknown,
): ModelInfo[] {
  const refreshed = normalizeProviders([{ id: providerId, name: providerName, models: raw, savable: true }])[0]
  if (refreshed === undefined) return []
  const previous = new Map(existing.map(model => [model.id, model]))
  return refreshed.models.map(model => {
    const prior = previous.get(model.id)
    if (prior === undefined) return model
    const description = prior.description ?? model.description
    return {
      id: model.id,
      name: prior.name !== prior.id ? prior.name : model.name,
      ...(description === undefined ? {} : { description }),
      nonChat: model.nonChat,
    }
  })
}

function retainedSelection(current: ReadonlySet<string>, models: readonly Pick<ModelInfo, 'id'>[]): Set<string> {
  const present = new Set(models.map(model => model.id))
  return new Set([...current].filter(id => present.has(id)))
}

function catalogMembershipChanged(
  existing: readonly Pick<ModelInfo, 'id'>[],
  merged: readonly Pick<ModelInfo, 'id'>[],
): boolean {
  return existing.length !== merged.length || existing.some((model, index) => model.id !== merged[index]?.id)
}

function providerCardTarget(owner: ProviderCardOwnerProps | null | undefined): string | null {
  if (owner === null || owner === undefined || owner.configured !== true) return null
  const id = owner.provider?.provider
  return typeof id === 'string' && id.length > 0 ? id : null
}

function normalizeClientSettings(value: unknown): PluginSettings {
  const raw = value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  const settings: PluginSettings = { ...DEFAULT_PLUGIN_SETTINGS }
  for (const key of NUMERIC_SETTING_KEYS) {
    const candidate = raw[key]
    const limits = SETTING_LIMITS[key]
    if (
      typeof candidate === 'number' &&
      Number.isInteger(candidate) &&
      candidate >= limits.min &&
      candidate <= limits.max
    )
      settings[key] = candidate
  }
  if (typeof raw.embedInProviderCards === 'boolean') settings.embedInProviderCards = raw.embedInProviderCards
  if (typeof raw.collapseInProviderCards === 'boolean') settings.collapseInProviderCards = raw.collapseInProviderCards
  return settings
}

function settingsDraftFrom(settings: Readonly<PluginSettings>): SettingsDraft {
  return {
    timeoutMs: String(settings.timeoutMs),
    retryDelayMs: String(settings.retryDelayMs),
    maxTokens: String(settings.maxTokens),
    concurrency: String(settings.concurrency),
    embedInProviderCards: settings.embedInProviderCards,
    collapseInProviderCards: settings.collapseInProviderCards,
  }
}

function validateSettingsDraft(
  draft: SettingsDraft,
): { ok: true; settings: PluginSettings } | { ok: false; errors: Partial<Record<NumericSettingKey, true>> } {
  const errors: Partial<Record<NumericSettingKey, true>> = {}
  const settings: PluginSettings = {
    embedInProviderCards: draft.embedInProviderCards === true,
    collapseInProviderCards: draft.collapseInProviderCards === true,
    timeoutMs: DEFAULT_TIMEOUT_MS,
    retryDelayMs: DEFAULT_RETRY_DELAY_MS,
    maxTokens: DEFAULT_MAX_TOKENS,
    concurrency: DEFAULT_CONCURRENCY,
  }
  for (const key of NUMERIC_SETTING_KEYS) {
    const raw = draft[key]
    const limits = SETTING_LIMITS[key]
    const parsed = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw.trim()) : Number.NaN
    if (!Number.isSafeInteger(parsed) || parsed < limits.min || parsed > limits.max) errors[key] = true
    else settings[key] = parsed
  }
  return Object.keys(errors).length === 0 ? { ok: true, settings } : { ok: false, errors }
}

function settingsOperations(
  current: Readonly<PluginSettings>,
  next: Readonly<PluginSettings>,
): SettingsPathOperation[] {
  const operations: SettingsPathOperation[] = []
  if (current.embedInProviderCards !== next.embedInProviderCards)
    operations.push({ op: 'set', path: ['embedInProviderCards'], value: next.embedInProviderCards })
  if (current.collapseInProviderCards !== next.collapseInProviderCards)
    operations.push({ op: 'set', path: ['collapseInProviderCards'], value: next.collapseInProviderCards })
  for (const key of NUMERIC_SETTING_KEYS) {
    if (current[key] !== next[key]) operations.push({ op: 'set', path: [key], value: next[key] })
  }
  return operations
}

function settingsSaveRestartsWorkbench(snapshot: ConfigFormSnapshot<unknown>, draft: SettingsDraft): boolean {
  if (snapshot.status !== 'ready') return false
  const current = normalizeClientSettings(snapshot.value)
  if (current.embedInProviderCards || draft.embedInProviderCards !== false) return false
  const validated = validateSettingsDraft(draft)
  return validated.ok && NUMERIC_SETTING_KEYS.some(key => current[key] !== validated.settings[key])
}

function providerCardsEnabled(snapshot: ConfigFormSnapshot<unknown> | null | undefined): boolean {
  return snapshot?.status === 'ready' && normalizeClientSettings(snapshot.value).embedInProviderCards
}

type SettingsWriteResult =
  | { kind: 'unchanged' }
  | { kind: 'accepted' }
  | { kind: 'rejected'; snapshot: ConfigFormSnapshot<unknown> }
  | { kind: 'failed'; detail: string }

async function writePluginSettings(
  form: ConfigForm<unknown>,
  snapshot: ConfigFormSnapshot<unknown>,
  current: Readonly<PluginSettings>,
  next: Readonly<PluginSettings>,
): Promise<SettingsWriteResult> {
  const operations = settingsOperations(current, next)
  if (operations.length === 0) return { kind: 'unchanged' }
  try {
    const accepted =
      snapshot.revision === undefined ? await form.mutate(operations) : await form.mutate(operations, snapshot.revision)
    return accepted ? { kind: 'accepted' } : { kind: 'rejected', snapshot: form.getSnapshot() }
  } catch (error: unknown) {
    return {
      kind: 'failed',
      detail: safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error',
    }
  }
}

function defaultSelection(
  models: readonly (Partial<ModelInfo> & { chat?: boolean })[] | null | undefined,
): Set<string> {
  const selected = new Set<string>()
  for (const model of Array.isArray(models) ? models : []) {
    if (model && typeof model.id === 'string' && model.nonChat !== true && model.chat !== false) selected.add(model.id)
  }
  return selected
}

function filterModels<T extends Pick<ModelInfo, 'id' | 'name'> & { description?: string }>(
  models: readonly T[],
  query: string,
): T[] {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle.length === 0) return [...models]
  return models.filter(model => {
    const haystack = `${model.id}\n${model.name}\n${model.description ?? ''}`.toLowerCase()
    return haystack.includes(needle)
  })
}

function countResults(results: ReadonlyMap<string, ProbeResult>): ResultCounts {
  const counts: ResultCounts = {
    total: 0,
    done: 0,
    available: 0,
    unavailable: 0,
    inconclusive: 0,
    mismatch: 0,
    skipped: 0,
  }
  for (const result of results.values()) {
    counts.total += 1
    if (
      result.status === 'available' ||
      result.status === 'unavailable' ||
      result.status === 'inconclusive' ||
      result.status === 'mismatch' ||
      result.status === 'skipped'
    ) {
      counts[result.status] += 1
    }
    if (result.status !== 'queued' && result.status !== 'running') counts.done += 1
  }
  return counts
}

function availableModelIds(results: ReadonlyMap<string, Pick<ProbeResult, 'status'>>): Set<string> {
  const available = new Set<string>()
  for (const [id, result] of results) {
    if (result.status === 'available') available.add(id)
  }
  return available
}

function canSaveModels(providerReady: boolean, busy: boolean, loading: boolean, selectedCount: number): boolean {
  return providerReady && !busy && !loading && selectedCount > 0
}

function diffSavedSelection(persistedIds: Iterable<string>, selectedIds: readonly string[]): SaveListDiff {
  const persisted = new Set(persistedIds)
  const selected = new Set(selectedIds)
  const added = selectedIds.filter(id => !persisted.has(id))
  const removed = [...persisted].filter(id => !selected.has(id))
  return { added, removed, unchanged: added.length === 0 && removed.length === 0 }
}

function idsForSaveMode(
  mode: 'replace' | 'append',
  persistedIds: Iterable<string>,
  selectedIds: readonly string[],
): string[] {
  if (mode === 'replace') return [...selectedIds]
  const ids: string[] = []
  const seen = new Set<string>()
  for (const id of persistedIds) {
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  for (const id of selectedIds) {
    if (seen.has(id)) continue
    seen.add(id)
    ids.push(id)
  }
  return ids
}

function previewIdList(ids: readonly string[], limit = SAVE_PREVIEW_LIMIT): { text: string; extra: number } {
  return { text: ids.slice(0, limit).join(', '), extra: Math.max(0, ids.length - limit) }
}

function saveFailureText(code: string, detail: string, t: Translate): string {
  if (code === 'MODEL_NOT_AVAILABLE') return t('saveErrorNotInCatalog')
  if (code === 'SETTINGS_CONFLICT') return t('saveErrorConflict')
  if (code === 'EMPTY_SELECTION') return t('saveNeedOne')
  if (code === 'SETTINGS_UNAVAILABLE') return t('saveErrorSettings')
  if (code === 'MODEL_LIST_UNSUPPORTED') return t('saveErrorUnsupported')
  if (code === 'CATALOG_UNAVAILABLE') return t('saveErrorCatalog')
  if (code === 'SAVE_REJECTED') return t('saveErrorRejected', { detail: detail || code })
  if (code === 'UNDO_NOT_FOUND' || code === 'UNDO_EXPIRED') return t('undoExpired')
  return detail || t('reasonUnknown', { code: code || 'UNKNOWN' })
}

function createProbeBatch({
  providerId,
  models,
  fetchImpl,
  concurrency = DEFAULT_CONCURRENCY,
  onUpdate,
}: ProbeBatchOptions): BatchHandle {
  const request = fetchImpl ?? globalThis.fetch
  const controller = new AbortController()
  const queue = models.map(model => model.id)
  const results = new Map<string, ProbeResult>(models.map(model => [model.id, { status: 'queued' }]))
  let stopKind: StopKind = null

  function update(id: string, next: Partial<ProbeResult> & Pick<ProbeResult, 'status'>): void {
    const value: ProbeResult = { ...(results.get(id) ?? { status: 'queued' }), ...next }
    results.set(id, value)
    onUpdate?.(id, value)
  }

  async function runOne(id: string): Promise<void> {
    update(id, { status: 'running' })
    try {
      const response = await request(`${API_ROOT}/probe`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ provider: providerId, model: id }),
        signal: controller.signal,
      })
      let payload: unknown
      try {
        payload = await response.json()
      } catch {
        throw Object.assign(new Error(`The plugin endpoint returned HTTP ${response.status}.`), {
          code: `HTTP_${response.status}`,
        })
      }
      const body = asRecord(payload)
      const error = asRecord(body?.error)
      if (!response.ok || body?.ok !== true) {
        const code = typeof error?.code === 'string' ? error.code : `HTTP_${response.status}`
        const message =
          typeof error?.message === 'string' ? error.message : `The plugin endpoint returned HTTP ${response.status}.`
        throw Object.assign(new Error(message), { code })
      }
      const next = normalizeProbePayload(payload)
      update(id, next)
      if (next.providerWide && stopKind === null) {
        stopKind = 'provider'
        controller.abort()
      }
    } catch (error: unknown) {
      const failure = (error ?? {}) as { name?: string; code?: unknown; message?: unknown }
      if (failure.name === 'AbortError' || controller.signal.aborted) {
        update(id, { status: 'skipped', reason: stopKind === 'provider' ? 'stopped' : 'cancelled' })
      } else {
        update(id, {
          status: 'inconclusive',
          code: typeof failure.code === 'string' ? failure.code : 'REQUEST_FAILED',
          detail: safeDetail(failure.message ?? String(error)),
          providerWide: false,
          attempts: 1,
          latencyMs: 0,
        })
      }
    }
  }

  async function worker(): Promise<void> {
    for (;;) {
      if (controller.signal.aborted || stopKind !== null) return
      const id = queue.shift()
      if (id === undefined) return
      await runOne(id)
    }
  }

  const requestedConcurrency = Number.isInteger(concurrency) && concurrency > 0 ? concurrency : DEFAULT_CONCURRENCY
  const workerCount = Math.max(1, Math.min(requestedConcurrency, Math.max(1, models.length)))
  const promise = (async (): Promise<Map<string, ProbeResult>> => {
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
    for (const [id, result] of [...results]) {
      if (result.status === 'queued' || result.status === 'running') {
        update(id, { status: 'skipped', reason: stopKind === 'provider' ? 'stopped' : 'cancelled' })
      }
    }
    return new Map(results)
  })()

  return {
    promise,
    cancel() {
      if (stopKind !== null) return
      stopKind = 'user'
      controller.abort()
    },
    get stopKind(): StopKind {
      return stopKind
    },
  }
}

function reasonForCode(
  result: Pick<ProbeResult, 'code' | 'detail' | 'providerWide'> & { status?: UiStatus },
  t: Translate,
): string {
  const code = typeof result.code === 'string' && result.code.length > 0 ? result.code.toUpperCase() : 'UNKNOWN'
  const detail = typeof result.detail === 'string' ? result.detail : ''
  if (code === 'CONTENT_REFUSED') return t('reasonContentRefused')
  if (code === 'UNEXPECTED_CONTENT') return t('reasonUnexpectedContent')
  if (code === 'HTTP_403' || (code === 'AUTH' && result.providerWide === false)) return t('reasonForbidden')
  if (AUTH_CODES.has(code)) return t('reasonAuth')
  if (QUOTA_CODES.has(code)) return t('reasonQuota')
  if (RATE_CODES.has(code)) return t('reasonRateLimit')
  if (code === 'TIMEOUT' || code === 'HTTP_408') return t('reasonTimeout')
  if (code === 'SERVER' || /^HTTP_5\d\d$/.test(code)) return t('reasonServer')
  if (code === 'TRANSPORT') return t('reasonTransport')
  if (code === 'STREAM_CLOSED') return t('reasonStreamClosed')
  if (code === 'EMPTY_RESPONSE' || code === 'MALFORMED_RESPONSE' || code === 'INVALID_RESPONSE')
    return t('reasonMalformed')
  if (MISSING_MODEL_CODES.has(code)) return t('reasonModelMissing')
  if (REJECTED_CODES.has(code))
    return detail.length > 0 ? t('reasonRejectedDetail', { detail }) : t('reasonRejected', { code })
  if (code === 'REQUEST_FAILED') return t('reasonRequestFailed', { detail: detail || code })
  if (code === 'ABORTED') return t('reasonCancelled')
  if (detail.length > 0) return detail
  if (result.status === 'unavailable' && result.providerWide !== true) return t('reasonModelMissing')
  return t('reasonUnknown', { code })
}

function latencyTier(ms: number | undefined): LatencyTier | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null
  if (ms <= LATENCY_TIER_LIMITS.fastMaxMs) return 'fast'
  if (ms <= LATENCY_TIER_LIMITS.mediumMaxMs) return 'medium'
  return 'slow'
}

function latencyResultPart(key: 'firstTokenMs' | 'latencyMs', ms: number, t: Translate): ResultPart {
  const text = t(key, { ms })
  const tier = latencyTier(ms)
  if (tier === null) return { key, text }
  return { key, text: t('latencyTierText', { latency: text, tier: t(LATENCY_TIER_KEYS[tier]) }), tier }
}

function describeResultParts(result: ProbeResult, t: Translate): ResultPart[] {
  if (result.status === 'available') {
    const parts: ResultPart[] = []
    if (typeof result.firstTokenMs === 'number') parts.push(latencyResultPart('firstTokenMs', result.firstTokenMs, t))
    if (result.latencyMs !== undefined) parts.push(latencyResultPart('latencyMs', result.latencyMs, t))
    if ((result.attempts ?? 1) > 1)
      parts.push({ key: 'attempts', text: t('attemptsUsed', { attempts: result.attempts ?? 1 }) })
    const usage = result.usage
    if (usage !== undefined) {
      let tokens = usage.totalTokens
      if (tokens === undefined && (usage.inputTokens !== undefined || usage.outputTokens !== undefined)) {
        tokens = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      }
      if (tokens !== undefined && tokens > 0) parts.push({ key: 'tokens', text: t('tokensUsed', { tokens }) })
    }
    return parts
  }
  if (result.status === 'skipped')
    return [{ key: 'skipped', text: t(result.reason === 'stopped' ? 'skippedStopped' : 'skippedCancelled') }]
  if (result.status === 'unavailable' || result.status === 'inconclusive' || result.status === 'mismatch')
    return [{ key: 'reason', text: reasonForCode(result, t) }]
  return []
}

function describeResult(result: ProbeResult, t: Translate): string {
  return describeResultParts(result, t)
    .map(part => part.text)
    .join(' · ')
}

function StatusBadge({ status, t }: { status: UiStatus; t: Translate }) {
  return h(
    'span',
    { className: `dmr-badge dmr-tone--${status}` },
    h('span', { className: 'dmr-dot', 'aria-hidden': true }),
    t(STATUS_LABEL_KEYS[status] ?? 'statusQueued'),
  )
}

function PanelStyle() {
  return h('style', null, PANEL_STYLES)
}

function RollcallPanel({ ctx, t, targetProviderId }: { ctx: ClientContext; t: Translate; targetProviderId: string }) {
  const [, bumpLocale] = useState<number>(0)
  const [catalogState, setCatalogState] = useState<CatalogState>({ status: 'loading', providers: [], error: null })
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle')
  const [results, setResults] = useState<Map<string, ProbeResult>>(() => new Map())
  const [notice, setNotice] = useState<ProbeNotice | null>(null)
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' })
  const [persistedIds, setPersistedIds] = useState<Set<string>>(() => new Set())
  const [savePrompt, setSavePrompt] = useState<SaveListDiff | null>(null)
  const [undoToken, setUndoToken] = useState<string | null>(null)
  const [refreshState, setRefreshState] = useState<RefreshState>({ status: 'idle' })
  const [loadTick, setLoadTick] = useState<number>(0)
  const [limits, setLimits] = useState({ concurrency: DEFAULT_CONCURRENCY, maxTokens: DEFAULT_MAX_TOKENS })
  const runTokenRef = useRef<number>(0)
  const saveRunRef = useRef<number>(0)
  const batchRef = useRef<BatchHandle | null>(null)
  const refreshControllerRef = useRef<AbortController | null>(null)
  const saveDialogRef = useRef<HTMLDialogElement | null>(null)
  const undoNoticeRef = useRef<string | null>(null)
  const reloadButtonRef = useRef<HTMLButtonElement | null>(null)
  const startButtonRef = useRef<HTMLButtonElement | null>(null)
  const focusAfterCancelRef = useRef<boolean>(false)

  useEffect(
    () =>
      ctx.locale.subscribe(() => {
        bumpLocale(value => value + 1)
      }),
    [ctx],
  )

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setCatalogState(previous => ({ ...previous, status: 'loading', error: null }))
    fetch(`${API_ROOT}/catalog`, { signal: controller.signal })
      .then(async response => {
        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        const body = asRecord(payload)
        const error = asRecord(body?.error)
        const message = error?.message
        if (body === undefined || !response.ok || body.ok !== true || !Array.isArray(body.providers)) {
          throw new Error(typeof message === 'string' ? message : `HTTP ${response.status}`)
        }
        return body
      })
      .then(body => {
        if (!alive) return
        const providers = normalizeProviders(body.providers)
        const limits = asRecord(body.limits)
        const concurrencyLimit = limits?.concurrency
        const concurrency =
          typeof concurrencyLimit === 'number' && Number.isInteger(concurrencyLimit) && concurrencyLimit > 0
            ? concurrencyLimit
            : DEFAULT_CONCURRENCY
        const maxTokensLimit = limits?.maxTokens
        const maxTokens =
          typeof maxTokensLimit === 'number' && Number.isInteger(maxTokensLimit) && maxTokensLimit > 0
            ? maxTokensLimit
            : DEFAULT_MAX_TOKENS
        setLimits({ concurrency, maxTokens })
        const chosen = providers.find(provider => provider.id === targetProviderId) ?? null
        setCatalogState({ status: 'ready', providers, error: null })
        setPersistedIds(new Set((chosen?.models ?? []).map(model => model.id)))
        setSelectedIds(defaultSelection(chosen?.models ?? []))
        setQuery('')
        setResults(new Map())
        setNotice(null)
        setUndoToken(null)
        setSavePrompt(null)
        if (undoNoticeRef.current !== null) {
          setSaveState({ status: 'restored', message: undoNoticeRef.current })
          undoNoticeRef.current = null
        } else {
          setSaveState({ status: 'idle' })
        }
        setRefreshState({ status: 'idle' })
        setPhase('idle')
      })
      .catch((error: unknown) => {
        const failure = (error ?? {}) as { name?: string; message?: unknown }
        if (!alive || failure.name === 'AbortError') return
        setCatalogState({
          status: 'error',
          providers: [],
          error: safeDetail(failure.message ?? String(error)) || 'Unknown error',
        })
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [loadTick, targetProviderId])

  useEffect(
    () => () => {
      runTokenRef.current += 1
      saveRunRef.current += 1
      focusAfterCancelRef.current = false
      refreshControllerRef.current?.abort()
      refreshControllerRef.current = null
      batchRef.current?.cancel()
      batchRef.current = null
    },
    [],
  )

  const providers = catalogState.providers
  const provider = providers.find(item => item.id === targetProviderId) ?? null
  const models = provider?.models ?? []
  const visibleModels = filterModels(models, query)
  const selectedCount = models.filter(model => selectedIds.has(model.id)).length
  const selectedTargets = models.filter(model => selectedIds.has(model.id))
  const summary = countResults(results)
  const checking = phase === 'running'
  const saving = saveState.status === 'saving'
  const refreshing = refreshState.status === 'refreshing'
  const busy = checking || saving || refreshing
  const loading = catalogState.status === 'loading'
  const hasNonChatModels = models.some(model => model.nonChat)

  useEffect(() => {
    if (checking || !focusAfterCancelRef.current) return
    focusAfterCancelRef.current = false
    const primary = startButtonRef.current
    const target = primary !== null && !primary.disabled ? primary : reloadButtonRef.current
    target?.focus()
  }, [checking])

  const toggleModel = useCallback(
    (id: string) => {
      if (busy) return
      setSelectedIds(current => {
        const next = new Set(current)
        if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
      setSaveState({ status: 'idle' })
    },
    [busy],
  )

  const selectAll = useCallback(() => {
    if (busy) return
    setSelectedIds(new Set(models.map(model => model.id)))
    setSaveState({ status: 'idle' })
  }, [busy, models])

  const clearAll = useCallback(() => {
    if (busy) return
    setSelectedIds(new Set())
    setSaveState({ status: 'idle' })
  }, [busy])

  const startBatch = useCallback(() => {
    if (busy || provider === null || selectedTargets.length === 0) return
    focusAfterCancelRef.current = false
    const token = runTokenRef.current + 1
    runTokenRef.current = token
    const targets = selectedTargets.map(model => ({ id: model.id }))
    setResults(new Map<string, ProbeResult>(targets.map(model => [model.id, { status: 'queued' }])))
    setPhase('running')
    setNotice(null)
    setSaveState({ status: 'idle' })
    setRefreshState({ status: 'idle' })
    const batch = createProbeBatch({
      providerId: provider.id,
      models: targets,
      concurrency: limits.concurrency,
      onUpdate(id: string, result: ProbeResult) {
        if (runTokenRef.current !== token) return
        setResults(current => {
          const next = new Map(current)
          next.set(id, result)
          return next
        })
        if (result.providerWide && result.status === 'unavailable') {
          setNotice(
            current =>
              current ?? {
                kind: 'stopped',
                code: result.code ?? 'UNKNOWN',
                detail: result.detail ?? '',
                providerWide: true,
              },
          )
        }
      },
    })
    batchRef.current = batch
    batch.promise.then(finalResults => {
      if (runTokenRef.current !== token) return
      setResults(finalResults)
      setSelectedIds(availableModelIds(finalResults))
      setPhase('done')
      if (batchRef.current === batch) batchRef.current = null
    })
  }, [busy, limits.concurrency, provider, selectedTargets])

  const performSave = useCallback(
    (mode: 'replace' | 'append') => {
      if (provider === null || !canSaveModels(true, busy, loading, selectedTargets.length)) return
      const providerKey = provider.id
      const selected = selectedTargets.map(model => model.id)
      const ids = idsForSaveMode(mode, persistedIds, selected)
      if (diffSavedSelection(persistedIds, ids).unchanged) {
        setSaveState({ status: 'unchanged' })
        return
      }
      const saveRun = saveRunRef.current + 1
      saveRunRef.current = saveRun
      setSaveState({ status: 'saving', intent: 'save' })
      setRefreshState({ status: 'idle' })
      void (async () => {
        try {
          let response: Response
          try {
            response = await fetch(`${API_ROOT}/save`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ provider: providerKey, models: ids }),
            })
          } catch (error: unknown) {
            if (saveRunRef.current !== saveRun) return
            const message =
              safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) ||
              t('reasonUnknown', { code: 'NETWORK' })
            throw new Error(message)
          }
          let payload: unknown
          try {
            payload = await response.json()
          } catch {
            throw new Error(`HTTP ${response.status}`)
          }
          if (saveRunRef.current !== saveRun) return
          const body = asRecord(payload) ?? {}
          const error = asRecord(body.error)
          if (!response.ok || body.ok !== true) {
            const code = typeof error?.code === 'string' ? error.code : ''
            const detail =
              typeof error?.message === 'string' && error.message.length > 0
                ? safeDetail(error.message)
                : `HTTP ${response.status}`
            throw new Error(saveFailureText(code, detail, t))
          }
          const savedIds = Array.isArray(body.models)
            ? body.models.filter((id: unknown): id is string => typeof id === 'string')
            : ids
          const savedSet = new Set(savedIds)
          const reportedCount = body.count
          const count =
            typeof reportedCount === 'number' && Number.isInteger(reportedCount) && reportedCount >= 0
              ? reportedCount
              : savedIds.length
          const token =
            typeof body.undoToken === 'string' && /^[a-f0-9]{32}$/.test(body.undoToken) ? body.undoToken : null
          setCatalogState(previous => ({
            ...previous,
            providers: previous.providers.map(item =>
              item.id === providerKey ? { ...item, models: item.models.filter(model => savedSet.has(model.id)) } : item,
            ),
          }))
          setPersistedIds(savedSet)
          setSelectedIds(new Set(savedIds))
          setUndoToken(token)
          setResults(new Map())
          setNotice(null)
          setQuery('')
          setPhase('idle')
          setSaveState({ status: 'saved', count, intent: 'save' })
        } catch (error: unknown) {
          if (saveRunRef.current !== saveRun) return
          const message =
            safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
          setSaveState({ status: 'error', message, intent: 'save' })
        }
      })()
    },
    [busy, loading, persistedIds, provider, selectedTargets, t],
  )

  const requestSave = useCallback(() => {
    if (provider === null || !canSaveModels(true, busy, loading, selectedTargets.length)) return
    const diff = diffSavedSelection(
      persistedIds,
      selectedTargets.map(model => model.id),
    )
    if (diff.unchanged) {
      setSaveState({ status: 'unchanged' })
      return
    }
    setSavePrompt(diff)
  }, [busy, loading, persistedIds, provider, selectedTargets])

  useEffect(() => {
    const dialog = saveDialogRef.current
    if (savePrompt === null || dialog === null || dialog.open) return
    dialog.showModal()
  }, [savePrompt])

  const restoreModels = useCallback(() => {
    if (provider === null || undoToken === null || busy || loading) return
    const providerKey = provider.id
    const token = undoToken
    const saveRun = saveRunRef.current + 1
    saveRunRef.current = saveRun
    setSaveState({ status: 'saving', intent: 'restore' })
    void (async () => {
      try {
        let response: Response
        try {
          response = await fetch(`${API_ROOT}/restore`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ provider: providerKey, undoToken: token }),
          })
        } catch (error: unknown) {
          if (saveRunRef.current !== saveRun) return
          const message =
            safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) ||
            t('reasonUnknown', { code: 'NETWORK' })
          throw new Error(message)
        }
        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        if (saveRunRef.current !== saveRun) return
        const body = asRecord(payload) ?? {}
        const error = asRecord(body.error)
        if (!response.ok || body.ok !== true) {
          const code = typeof error?.code === 'string' ? error.code : ''
          const detail =
            typeof error?.message === 'string' && error.message.length > 0
              ? safeDetail(error.message)
              : `HTTP ${response.status}`
          throw new Error(saveFailureText(code, detail, t))
        }
        setUndoToken(null)
        undoNoticeRef.current = t('saveRestored')
        setLoadTick(value => value + 1)
      } catch (error: unknown) {
        if (saveRunRef.current !== saveRun) return
        const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
        setSaveState({ status: 'error', message, intent: 'restore' })
      }
    })()
  }, [busy, loading, provider, t, undoToken])

  const refreshModels = useCallback(() => {
    if (provider === null || busy || loading || refreshControllerRef.current !== null) return
    const providerKey = provider.id
    const providerName = provider.name
    const existing = provider.models
    const controller = new AbortController()
    refreshControllerRef.current = controller
    setRefreshState({ status: 'refreshing' })
    void (async () => {
      try {
        let response: Response
        try {
          response = await fetch(`${API_ROOT}/refresh`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ provider: providerKey }),
            signal: controller.signal,
          })
        } catch (error: unknown) {
          if (controller.signal.aborted) return
          const message =
            safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) ||
            t('reasonUnknown', { code: 'NETWORK' })
          throw new Error(message)
        }
        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        const body = asRecord(payload) ?? {}
        const error = asRecord(body.error)
        if (!response.ok || body.ok !== true) {
          const code = typeof error?.code === 'string' ? error.code : 'UNKNOWN'
          const detail =
            typeof error?.message === 'string' && error.message.length > 0
              ? safeDetail(error.message)
              : `HTTP ${response.status}`
          if (code === 'DISCOVERY_UNAVAILABLE' || code === 'MODEL_LIST_UNSUPPORTED')
            throw new Error(t('refreshErrorUnavailable'))
          if (code === 'DISCOVERY_EMPTY') throw new Error(t('refreshErrorEmpty'))
          if (code === 'SETTINGS_UNAVAILABLE') throw new Error(t('refreshErrorSettings'))
          if (code === 'DISCOVERY_FAILED') throw new Error(t('refreshErrorFailed', { detail }))
          throw new Error(detail)
        }
        if (!Array.isArray(body.models)) throw new Error(t('invalidCatalog'))
        const merged = mergeRefreshedModels(providerKey, providerName, existing, body.models)
        if (merged.length === 0) throw new Error(t('refreshErrorEmpty'))
        if (controller.signal.aborted || refreshControllerRef.current !== controller) return
        setCatalogState(previous => ({
          ...previous,
          providers: previous.providers.map(item => (item.id === providerKey ? { ...item, models: merged } : item)),
        }))
        setSelectedIds(current => retainedSelection(current, merged))
        if (catalogMembershipChanged(existing, merged)) {
          setResults(new Map())
          setPhase('idle')
          setNotice(null)
        }
        setRefreshState({ status: 'success', count: merged.length })
      } catch (error: unknown) {
        if (controller.signal.aborted || refreshControllerRef.current !== controller) return
        const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
        setRefreshState({ status: 'error', message })
      } finally {
        if (refreshControllerRef.current === controller) refreshControllerRef.current = null
      }
    })()
  }, [busy, loading, provider, t])

  const cancelBatch = useCallback(() => {
    if (batchRef.current === null) return
    focusAfterCancelRef.current = true
    batchRef.current.cancel()
  }, [])

  const rawTitleId = useId()
  const titleId = `dmr-title-${rawTitleId.replace(/[^a-zA-Z0-9_-]/g, '')}`
  const saveDialogTitleId = `${titleId}-save`
  const toolbarHintId = `${titleId}-actions-hint`
  const noticeText = notice?.kind === 'stopped' ? t('stoppedNotice', { reason: reasonForCode(notice, t) }) : ''
  const providerUnavailable = catalogState.status === 'ready' && provider === null
  const canSave = canSaveModels(provider !== null, busy, loading, selectedTargets.length)
  const refreshMessageText =
    refreshState.status === 'success'
      ? t('refreshSuccess', { count: refreshState.count ?? 0 })
      : refreshState.status === 'error'
        ? t('refreshFailed', { message: refreshState.message ?? '' })
        : ''
  const saveMessageText =
    saveState.status === 'saved'
      ? t('saveSuccess', { count: saveState.count ?? 0 })
      : saveState.status === 'restored'
        ? (saveState.message ?? t('saveRestored'))
        : saveState.status === 'unchanged'
          ? t('saveNoChanges')
          : saveState.status === 'error'
            ? t('saveFailed', { message: saveState.message ?? '' })
            : ''
  const saveGuidance =
    saveState.status === 'saved'
      ? ''
      : selectedTargets.length === 0
        ? t('saveNeedOne')
        : phase === 'idle' && saveState.status === 'idle'
          ? t('saveHint')
          : t('saveSummary', { count: selectedTargets.length })

  return h(
    React.Fragment,
    null,
    h(PanelStyle, null),
    h(
      'section',
      { className: 'dmr-card', 'aria-labelledby': titleId },
      h(
        'header',
        { className: 'dmr-header' },
        h(
          'div',
          { className: 'dmr-heading' },
          h('h2', { id: titleId, className: 'dmr-title' }, t('title')),
          h('p', { className: 'dmr-intro' }, t('intro')),
        ),
        h(
          'button',
          {
            ref: reloadButtonRef,
            type: 'button',
            className: 'dmr-btn',
            'aria-describedby': toolbarHintId,
            disabled: loading || busy,
            onClick: () => {
              setLoadTick(value => value + 1)
            },
          },
          t('refresh'),
        ),
      ),
      h('p', { className: 'dmr-scope' }, t('scopeNote')),
      loading ? h('p', { className: 'dmr-message', role: 'status' }, t('loading')) : null,
      catalogState.status === 'error'
        ? h(
            'p',
            { className: 'dmr-message dmr-message--error', role: 'alert' },
            t('loadFailed', { message: catalogState.error || t('invalidCatalog') }),
          )
        : null,
      providerUnavailable ? h('p', { className: 'dmr-message' }, t('providerUnavailable')) : null,
      provider !== null && !loading
        ? provider.error !== undefined
          ? h(
              'p',
              { className: 'dmr-message dmr-message--error', role: 'alert' },
              t('providerLoadError', { message: provider.error }),
            )
          : models.length === 0
            ? h('p', { className: 'dmr-message' }, t('providerEmpty'))
            : h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'dmr-modelToolbar' },
                  h('input', {
                    className: 'dmr-input',
                    type: 'search',
                    value: query,
                    placeholder: t('filterPlaceholder'),
                    'aria-label': t('filterAria'),
                    disabled: busy,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                      setQuery(event.target.value)
                    },
                  }),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmr-btn dmr-btn--small',
                      'aria-describedby': toolbarHintId,
                      disabled: busy || loading,
                      onClick: refreshModels,
                    },
                    refreshing ? t('refreshingModels') : t('refreshModels'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: selectAll },
                    t('selectAll'),
                  ),
                  h(
                    'button',
                    { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: clearAll },
                    t('clearAll'),
                  ),
                  h(
                    'span',
                    { className: 'dmr-count' },
                    t('selectedCount', { selected: selectedCount, total: models.length }),
                  ),
                ),
                h('p', { id: toolbarHintId, className: 'dmr-help' }, t('modelToolbarHint')),
                hasNonChatModels ? h('p', { className: 'dmr-help' }, t('nonChatHint')) : null,
                refreshMessageText.length > 0
                  ? h(
                      'p',
                      {
                        className: `dmr-message ${refreshState.status === 'error' ? 'dmr-message--error' : 'dmr-message--success'}`,
                        role: refreshState.status === 'error' ? 'alert' : 'status',
                        'aria-live': 'polite',
                      },
                      refreshMessageText,
                    )
                  : null,
                h(
                  'ul',
                  { className: 'dmr-modelList', 'aria-label': t('title') },
                  visibleModels.length === 0
                    ? h('li', { className: 'dmr-noMatches', role: 'status' }, t('noMatches'))
                    : visibleModels.map(model => {
                        const checked = selectedIds.has(model.id)
                        const tested = results.get(model.id)
                        const outcome: ProbeResult | null =
                          phase === 'idle' ? null : (tested ?? { status: 'unselected' })
                        const detailParts = outcome === null ? [] : describeResultParts(outcome, t)
                        const detail = detailParts.map(part => part.text).join(' · ')
                        const diagnostic =
                          outcome !== null &&
                          outcome.status !== 'available' &&
                          typeof outcome.code === 'string' &&
                          outcome.code.length > 0 &&
                          !detail.includes(outcome.code)
                            ? outcome.code
                            : ''
                        return h(
                          'li',
                          { key: model.id, className: 'dmr-modelRow' },
                          h(
                            'label',
                            { className: 'dmr-modelLabel' },
                            h('input', {
                              className: 'dmr-check',
                              type: 'checkbox',
                              checked,
                              disabled: busy,
                              onChange: () => {
                                toggleModel(model.id)
                              },
                            }),
                            h(
                              'span',
                              { className: 'dmr-modelText' },
                              h(
                                'span',
                                { className: 'dmr-modelIdentity' },
                                h('span', { className: 'dmr-modelId' }, model.id),
                                model.name !== model.id ? h('span', { className: 'dmr-modelName' }, model.name) : null,
                                model.nonChat ? h('span', { className: 'dmr-tag' }, t('nonChatBadge')) : null,
                              ),
                              model.description
                                ? h('span', { className: 'dmr-modelDescription' }, model.description)
                                : null,
                              detailParts.length > 0 || diagnostic.length > 0
                                ? h(
                                    'span',
                                    { className: 'dmr-resultDetail' },
                                    detailParts.map((part, index) =>
                                      h(
                                        React.Fragment,
                                        { key: part.key },
                                        index > 0 ? ' · ' : null,
                                        part.tier === undefined
                                          ? part.text
                                          : h(
                                              'span',
                                              { className: `dmr-latency dmr-latency--${part.tier}` },
                                              part.text,
                                            ),
                                      ),
                                    ),
                                    diagnostic.length > 0
                                      ? h(
                                          'span',
                                          { className: 'dmr-resultCode' },
                                          `${detail.length > 0 ? ' · ' : ''}${diagnostic}`,
                                        )
                                      : null,
                                  )
                                : null,
                            ),
                          ),
                          outcome === null
                            ? null
                            : h('span', { className: 'dmr-rowStatus' }, h(StatusBadge, { status: outcome.status, t })),
                        )
                      }),
                ),
                noticeText.length > 0 ? h('p', { className: 'dmr-notice', role: 'alert' }, noticeText) : null,
                h(
                  'div',
                  { className: 'dmr-actions' },
                  h(
                    'button',
                    {
                      ref: startButtonRef,
                      type: 'button',
                      className: 'dmr-btn dmr-btn--primary',
                      disabled: busy || loading || selectedTargets.length === 0,
                      onClick: startBatch,
                    },
                    checking ? t('running') : t(phase === 'done' ? 'restart' : 'start'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dmr-btn',
                      disabled: !canSave,
                      onClick: requestSave,
                    },
                    saving ? t(saveState.intent === 'restore' ? 'saveUndoWorking' : 'saving') : t('save'),
                  ),
                  undoToken !== null && !busy
                    ? h('button', { type: 'button', className: 'dmr-btn', onClick: restoreModels }, t('saveUndo'))
                    : null,
                  checking
                    ? h('button', { type: 'button', className: 'dmr-btn', onClick: cancelBatch }, t('cancel'))
                    : null,
                  checking
                    ? h(
                        'div',
                        { className: 'dmr-progressWrap' },
                        h('progress', {
                          className: 'dmr-progress',
                          max: Math.max(1, summary.total),
                          value: summary.done,
                          'aria-label': t('progressLabel'),
                          'aria-valuetext': t('progressText', { done: summary.done, total: summary.total }),
                        }),
                        h(
                          'span',
                          { className: 'dmr-progressText', 'aria-live': 'polite' },
                          t('progressText', { done: summary.done, total: summary.total }),
                        ),
                      )
                    : null,
                ),
                saveMessageText.length > 0
                  ? h(
                      'p',
                      {
                        className: `dmr-message ${saveState.status === 'error' ? 'dmr-message--error' : saveState.status === 'unchanged' ? '' : 'dmr-message--success'}`,
                        role: saveState.status === 'error' ? 'alert' : 'status',
                        'aria-live': 'polite',
                      },
                      saveMessageText,
                    )
                  : null,
                saveGuidance.length > 0 ? h('p', { className: 'dmr-saveHint' }, saveGuidance) : null,
                phase === 'done'
                  ? h(
                      'div',
                      { className: 'dmr-summary', role: 'status', 'aria-live': 'polite' },
                      h('span', { className: 'dmr-summaryTitle' }, t('summaryTitle')),
                      SUMMARY_ITEMS.map(([status, key]) =>
                        h(
                          'span',
                          { key: status, className: `dmr-summaryItem dmr-tone--${status}` },
                          t(key, { count: summary[status] }),
                        ),
                      ),
                    )
                  : null,
              )
        : null,
      h('p', { className: 'dmr-cost' }, t('costNote', { tokens: limits.maxTokens })),
      savePrompt === null
        ? null
        : h(
            'dialog',
            {
              ref: saveDialogRef,
              className: 'dmr-dialog',
              'aria-labelledby': saveDialogTitleId,
              onClose: (event: React.SyntheticEvent<HTMLDialogElement>) => {
                const value = event.currentTarget.returnValue
                setSavePrompt(null)
                if (value === 'replace' || value === 'append') performSave(value)
              },
            },
            h(
              'form',
              { method: 'dialog', className: 'dmr-dialogForm' },
              h('h3', { id: saveDialogTitleId, className: 'dmr-dialogTitle' }, t('saveConfirmTitle')),
              h('p', { className: 'dmr-dialogText' }, t('saveConfirmIntro')),
              savePrompt.added.length === 0
                ? null
                : h(
                    'p',
                    { className: 'dmr-dialogText' },
                    t(previewIdList(savePrompt.added).extra > 0 ? 'saveConfirmAddedMore' : 'saveConfirmAdded', {
                      count: savePrompt.added.length,
                      ids: previewIdList(savePrompt.added).text,
                      extra: previewIdList(savePrompt.added).extra,
                    }),
                  ),
              savePrompt.removed.length === 0
                ? null
                : h(
                    'p',
                    { className: 'dmr-dialogText' },
                    t(previewIdList(savePrompt.removed).extra > 0 ? 'saveConfirmRemovedMore' : 'saveConfirmRemoved', {
                      count: savePrompt.removed.length,
                      ids: previewIdList(savePrompt.removed).text,
                      extra: previewIdList(savePrompt.removed).extra,
                    }),
                  ),
              h(
                'div',
                { className: 'dmr-dialogActions' },
                h(
                  'button',
                  { type: 'submit', className: 'dmr-btn', value: 'cancel', autoFocus: true },
                  t('saveConfirmCancel'),
                ),
                savePrompt.removed.length > 0
                  ? h('button', { type: 'submit', className: 'dmr-btn', value: 'append' }, t('saveConfirmAppend'))
                  : null,
                h(
                  'button',
                  { type: 'submit', className: 'dmr-btn dmr-btn--primary', value: 'replace' },
                  t('saveConfirmReplace'),
                ),
              ),
            ),
          ),
    ),
  )
}

interface SettingsNotice {
  kind: 'saved' | 'defaults' | 'noChanges' | 'rejected' | 'invalid' | 'failed'
  detail?: string
}

function StandaloneWorkbench({ ctx, t, settingsKey }: { ctx: ClientContext; t: Translate; settingsKey: string }) {
  const [, bumpLocale] = useState<number>(0)
  const [catalogState, setCatalogState] = useState<CatalogState>({ status: 'loading', providers: [], error: null })
  const [selectedProviderId, setSelectedProviderId] = useState<string>('')
  const [loadTick, setLoadTick] = useState<number>(0)

  useEffect(
    () =>
      ctx.locale.subscribe(() => {
        bumpLocale(value => value + 1)
      }),
    [ctx],
  )

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setCatalogState(previous => ({ ...previous, status: 'loading', error: null }))
    fetch(`${API_ROOT}/catalog`, { signal: controller.signal })
      .then(async response => {
        let payload: unknown
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        const body = asRecord(payload)
        const error = asRecord(body?.error)
        const message = error?.message
        if (body === undefined || !response.ok || body.ok !== true || !Array.isArray(body.providers)) {
          throw new Error(typeof message === 'string' ? message : `HTTP ${response.status}`)
        }
        return body
      })
      .then(body => {
        if (!alive) return
        const providers = normalizeProviders(body.providers)
        setCatalogState({ status: 'ready', providers, error: null })
        setSelectedProviderId(previous =>
          providers.some(provider => provider.id === previous) ? previous : (providers[0]?.id ?? ''),
        )
      })
      .catch((error: unknown) => {
        if (!alive || (error as { name?: string } | null)?.name === 'AbortError') return
        setSelectedProviderId('')
        setCatalogState({
          status: 'error',
          providers: [],
          error: safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error',
        })
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [loadTick])

  const providers = catalogState.providers
  return h(
    React.Fragment,
    null,
    h(
      'section',
      { className: 'dmr-card', 'aria-labelledby': 'dmr-standalone-title' },
      h(
        'header',
        { className: 'dmr-heading' },
        h('h2', { id: 'dmr-standalone-title', className: 'dmr-title' }, t('standaloneHeading')),
        h('p', { className: 'dmr-intro' }, t('standaloneHint')),
      ),
      catalogState.status === 'loading'
        ? h('p', { className: 'dmr-message', role: 'status' }, t('standaloneLoading'))
        : null,
      catalogState.status === 'error'
        ? h(
            'div',
            { className: 'dmr-inlineError' },
            h(
              'p',
              { className: 'dmr-message dmr-message--error', role: 'alert' },
              t('standaloneLoadFailed', { message: catalogState.error || t('invalidCatalog') }),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dmr-btn',
                onClick: () => {
                  setLoadTick(value => value + 1)
                },
              },
              t('standaloneRetry'),
            ),
          )
        : null,
      catalogState.status === 'ready' && providers.length === 0
        ? h('p', { className: 'dmr-message' }, t('standaloneEmpty'))
        : null,
      catalogState.status === 'ready' && providers.length > 0
        ? h(
            'div',
            { className: 'dmr-settingField' },
            h('label', { htmlFor: 'dmr-standalone-provider', className: 'dmr-settingLabel' }, t('standaloneProvider')),
            h(
              'select',
              {
                id: 'dmr-standalone-provider',
                className: 'dmr-input dmr-standaloneSelect',
                value: selectedProviderId,
                onChange: (event: React.ChangeEvent<HTMLSelectElement>) => {
                  setSelectedProviderId(event.target.value)
                },
              },
              providers.map(provider =>
                h(
                  'option',
                  { key: provider.id, value: provider.id },
                  provider.name !== provider.id ? `${provider.name} (${provider.id})` : provider.id,
                ),
              ),
            ),
          )
        : null,
    ),
    selectedProviderId.length > 0
      ? h(RollcallPanel, { key: `${selectedProviderId}:${settingsKey}`, ctx, t, targetProviderId: selectedProviderId })
      : null,
  )
}

function RollcallSettingsPage({
  ctx,
  t,
  form,
  namespaceDiscovery,
}: {
  ctx: ClientContext
  t: Translate
  form: ConfigForm<unknown>
  namespaceDiscovery: NamespaceDiscoveryController
}) {
  const [, bumpLocale] = useState<number>(0)
  const [snapshot, setSnapshot] = useState<ConfigFormSnapshot<unknown>>(() => form.getSnapshot())
  const [draft, setDraft] = useState<SettingsDraft>(() =>
    settingsDraftFrom(normalizeClientSettings(form.getSnapshot().value)),
  )
  const [errors, setErrors] = useState<Partial<Record<NumericSettingKey, true>>>({})
  const [saving, setSaving] = useState<boolean>(false)
  const [notice, setNotice] = useState<SettingsNotice | null>(null)
  const [discovery, setDiscovery] = useState<NamespaceDiscoverySnapshot>(() => namespaceDiscovery.getSnapshot())

  useEffect(
    () =>
      ctx.locale.subscribe(() => {
        bumpLocale(value => value + 1)
      }),
    [ctx],
  )
  useEffect(
    () =>
      namespaceDiscovery.subscribe(() => {
        setDiscovery(namespaceDiscovery.getSnapshot())
      }),
    [namespaceDiscovery],
  )

  useEffect(() => {
    const sync = (): void => {
      const next = form.getSnapshot()
      setSnapshot(next)
      setDraft(settingsDraftFrom(normalizeClientSettings(next.value)))
    }
    const unsubscribe = form.subscribe(sync)
    sync()
    return unsubscribe
  }, [form])

  const ready = snapshot.status === 'ready'
  const writable = ready && snapshot.writable
  const saved = normalizeClientSettings(snapshot.value)
  const restartWarning = settingsSaveRestartsWorkbench(snapshot, draft)

  const commit = useCallback(
    (candidate: PluginSettings, success: SettingsNotice): void => {
      if (!writable || saving) return
      setSaving(true)
      setErrors({})
      setNotice(null)
      void writePluginSettings(form, snapshot, saved, candidate)
        .then(result => {
          if (result.kind === 'unchanged') {
            setDraft(settingsDraftFrom(candidate))
            setNotice(success.kind === 'defaults' ? success : { kind: 'noChanges' })
          } else if (result.kind === 'accepted') {
            setNotice(success)
          } else if (result.kind === 'rejected') {
            setSnapshot(result.snapshot)
            setDraft(settingsDraftFrom(normalizeClientSettings(result.snapshot.value)))
            setNotice({ kind: 'rejected' })
          } else {
            setNotice({ kind: 'failed', detail: result.detail })
          }
        })
        .finally(() => {
          setSaving(false)
        })
    },
    [form, saved, saving, snapshot, writable],
  )

  const updateDraft = (changes: Partial<SettingsDraft>): void => {
    setDraft(previous => ({ ...previous, ...changes }))
    setNotice(null)
    for (const key of NUMERIC_SETTING_KEYS) {
      if (changes[key] !== undefined && errors[key] !== undefined) {
        setErrors(previousErrors => {
          const next = { ...previousErrors }
          delete next[key]
          return next
        })
      }
    }
  }

  const saveDraft = (): void => {
    if (!writable || saving) return
    const validated = validateSettingsDraft(draft)
    if (!validated.ok) {
      setErrors(validated.errors)
      setNotice({ kind: 'invalid' })
      return
    }
    commit(validated.settings, { kind: 'saved' })
  }

  const noticeText =
    notice === null
      ? ''
      : notice.kind === 'saved'
        ? t('settingsSaved')
        : notice.kind === 'defaults'
          ? t('settingsDefaultsRestored')
          : notice.kind === 'noChanges'
            ? t('settingsNoChanges')
            : notice.kind === 'rejected'
              ? t('settingsRejected')
              : notice.kind === 'invalid'
                ? t('settingsInvalid')
                : t('settingsSaveFailed', { message: notice.detail ?? '' })
  const noticeError =
    notice !== null && (notice.kind === 'invalid' || notice.kind === 'rejected' || notice.kind === 'failed')
  const noticeClass =
    notice === null
      ? 'dmr-message'
      : noticeError
        ? 'dmr-message dmr-message--error'
        : notice.kind === 'saved' || notice.kind === 'defaults'
          ? 'dmr-message dmr-message--success'
          : 'dmr-message'
  const controlsDisabled = !writable || saving

  return h(
    React.Fragment,
    null,
    h(PanelStyle, null),
    h(
      'div',
      { className: 'dmr-settingsPage' },
      h(
        'section',
        { className: 'dmr-card', 'aria-labelledby': 'dmr-settings-title' },
        h(
          'header',
          { className: 'dmr-heading' },
          h('h2', { id: 'dmr-settings-title', className: 'dmr-title' }, t('settingsTitle')),
          h('p', { className: 'dmr-intro' }, t('settingsIntro')),
        ),
        snapshot.status === 'loading'
          ? h('p', { className: 'dmr-message', role: 'status' }, t('settingsLoading'))
          : null,
        snapshot.status === 'unavailable'
          ? h('p', { className: 'dmr-message dmr-message--error', role: 'alert' }, t('settingsUnavailable'))
          : null,
        ready
          ? h(
              'form',
              {
                className: 'dmr-settingsForm',
                noValidate: true,
                onSubmit: (event: React.FormEvent<HTMLFormElement>) => {
                  event.preventDefault()
                  saveDraft()
                },
              },
              ready && !snapshot.writable
                ? h('p', { className: 'dmr-message', role: 'status' }, t('settingsReadOnly'))
                : null,
              h(
                'fieldset',
                { className: 'dmr-fieldset', disabled: controlsDisabled },
                h('legend', { className: 'dmr-legend' }, t('settingsModeLegend')),
                h(
                  'label',
                  { className: 'dmr-toggleRow', htmlFor: 'dmr-setting-embed' },
                  h('input', {
                    id: 'dmr-setting-embed',
                    className: 'dmr-check',
                    type: 'checkbox',
                    checked: draft.embedInProviderCards,
                    disabled: controlsDisabled,
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                      updateDraft({ embedInProviderCards: event.target.checked })
                    },
                  }),
                  h('span', { className: 'dmr-toggleLabel' }, t('embedLabel')),
                ),
                h('p', { className: 'dmr-help' }, t('embedHint')),
                h(
                  'label',
                  { className: 'dmr-toggleRow', htmlFor: 'dmr-setting-collapse' },
                  h('input', {
                    id: 'dmr-setting-collapse',
                    className: 'dmr-check',
                    type: 'checkbox',
                    checked: draft.collapseInProviderCards,
                    disabled: controlsDisabled,
                    'aria-describedby': 'dmr-setting-collapse-hint',
                    onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                      updateDraft({ collapseInProviderCards: event.target.checked })
                    },
                  }),
                  h('span', { className: 'dmr-toggleLabel' }, t('collapseLabel')),
                ),
                h('p', { id: 'dmr-setting-collapse-hint', className: 'dmr-help' }, t('collapseHint')),
                h('p', { className: 'dmr-modeNote' }, t(saved.embedInProviderCards ? 'embedOnNote' : 'embedOffNote')),
                saved.embedInProviderCards && discovery.status === 'error'
                  ? h(
                      'div',
                      { className: 'dmr-inlineError' },
                      h(
                        'p',
                        { className: 'dmr-notice', role: 'alert' },
                        t('namespaceDiscoveryFailed', { message: discovery.message ?? '' }),
                      ),
                      h(
                        'button',
                        {
                          type: 'button',
                          className: 'dmr-btn',
                          disabled: controlsDisabled,
                          onClick: () => {
                            namespaceDiscovery.retry()
                          },
                        },
                        t('standaloneRetry'),
                      ),
                    )
                  : null,
              ),
              h(
                'fieldset',
                { className: 'dmr-fieldset', disabled: controlsDisabled },
                h('legend', { className: 'dmr-legend' }, t('settingsParamsLegend')),
                h('p', { className: 'dmr-help' }, t('settingsParamsHint')),
                h(
                  'div',
                  { className: 'dmr-settingsGrid' },
                  NUMERIC_SETTING_FIELDS.map(({ key, label, hint }) => {
                    const limits = SETTING_LIMITS[key]
                    const invalid = errors[key] !== undefined
                    const describedBy = `dmr-setting-hint-${key}${invalid ? ` dmr-setting-error-${key}` : ''}`
                    return h(
                      'div',
                      { key, className: 'dmr-settingField' },
                      h('label', { htmlFor: `dmr-setting-${key}`, className: 'dmr-settingLabel' }, t(label)),
                      h('input', {
                        id: `dmr-setting-${key}`,
                        className: 'dmr-input',
                        type: 'number',
                        inputMode: 'numeric',
                        min: limits.min,
                        max: limits.max,
                        step: 1,
                        value: draft[key],
                        disabled: controlsDisabled,
                        'aria-invalid': invalid ? true : undefined,
                        'aria-describedby': describedBy,
                        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
                          updateDraft({ [key]: event.target.value })
                        },
                      }),
                      h(
                        'div',
                        { className: 'dmr-settingHelp' },
                        h('p', { id: `dmr-setting-hint-${key}`, className: 'dmr-help' }, t(hint)),
                        invalid
                          ? h(
                              'p',
                              { id: `dmr-setting-error-${key}`, className: 'dmr-fieldError', role: 'alert' },
                              t('settingsRangeError', { min: limits.min, max: limits.max }),
                            )
                          : null,
                      ),
                    )
                  }),
                ),
              ),
              h(
                'div',
                { className: 'dmr-actions' },
                h(
                  'button',
                  { type: 'submit', className: 'dmr-btn dmr-btn--primary', disabled: controlsDisabled },
                  saving ? t('settingsSaving') : t('settingsSave'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dmr-btn',
                    disabled: controlsDisabled,
                    onClick: () => {
                      commit(DEFAULT_PLUGIN_SETTINGS, { kind: 'defaults' })
                    },
                  },
                  t('settingsReset'),
                ),
              ),
              restartWarning ? h('p', { className: 'dmr-warning', role: 'status' }, t('settingsRestartWarning')) : null,
              noticeText.length > 0
                ? h(
                    'p',
                    {
                      className: noticeClass,
                      role: noticeError ? 'alert' : 'status',
                      'aria-live': 'polite',
                    },
                    noticeText,
                  )
                : null,
            )
          : null,
      ),
      ready && !saved.embedInProviderCards
        ? h(StandaloneWorkbench, {
            settingsKey: `${saved.timeoutMs}:${saved.retryDelayMs}:${saved.maxTokens}:${saved.concurrency}`,
            ctx,
            t,
          })
        : null,
    ),
  )
}

function ProviderCardExtension({
  ctx,
  t,
  form,
  owner,
}: {
  ctx: ClientContext
  t: Translate
  form: ConfigForm<unknown>
  owner: ProviderCardOwnerProps | undefined
}) {
  const providerId = providerCardTarget(owner)
  if (providerId === null) return null
  return h(EmbeddedProviderPanel, { key: providerId, ctx, t, form, providerId })
}

function embeddedPanelView(
  value: unknown,
  expanded: boolean,
): { collapsible: boolean; expanded: boolean; mountPanel: boolean } {
  const collapsible = normalizeClientSettings(value).collapseInProviderCards
  return { collapsible, expanded: collapsible ? expanded : true, mountPanel: !collapsible || expanded }
}

function EmbeddedProviderPanel({
  ctx,
  t,
  form,
  providerId,
}: {
  ctx: ClientContext
  t: Translate
  form: ConfigForm<unknown>
  providerId: string
}) {
  const [, bumpSettings] = useState<number>(0)
  const [expanded, setExpanded] = useState<boolean>(false)
  useEffect(
    () =>
      form.subscribe(() => {
        bumpSettings(value => value + 1)
      }),
    [form],
  )
  const view = embeddedPanelView(form.getSnapshot().value, expanded)
  useEffect(() => {
    if (view.collapsible) setExpanded(false)
  }, [view.collapsible])
  if (!view.collapsible) return h(RollcallPanel, { ctx, t, targetProviderId: providerId })
  return h(
    React.Fragment,
    null,
    h(PanelStyle, null),
    h(
      'section',
      { className: 'dmr-embedBar', 'aria-label': t('title') },
      h('span', { className: 'dmr-embedTitle' }, t('title')),
      h('span', { className: 'dmr-embedHint' }, view.expanded ? t('collapseWarning') : t('collapseExpandHint')),
      h(
        'button',
        {
          type: 'button',
          className: 'dmr-btn dmr-btn--small',
          'aria-expanded': view.expanded,
          'aria-label': t('embedToggleAria', { action: view.expanded ? t('collapsePanel') : t('expandPanel') }),
          onClick: () => {
            setExpanded(value => !value)
          },
        },
        view.expanded ? t('collapsePanel') : t('expandPanel'),
      ),
    ),
    view.mountPanel ? h(RollcallPanel, { ctx, t, targetProviderId: providerId }) : null,
  )
}

function SettingsSectionIcon({ size }: { size?: unknown }) {
  const edge = typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : 16
  return h('img', {
    src: PLUGIN_ICON_SRC,
    width: edge,
    height: edge,
    alt: '',
    'aria-hidden': 'true',
    draggable: false,
  })
}

export const inject = ['slots', 'locale', 'configForms'] as const

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-model-rollcall: dictionaries')
  const t = ctx.locale.bind(NS)
  const form = ctx.configForms.get<unknown>(SETTINGS_SECTION_ID)
  const namespaceDiscovery = createNamespaceDiscoveryController()
  ctx.slots.inject(SETTINGS_SECTION_SLOT, () =>
    ctx.slots.register(
      {
        name: SETTINGS_SECTION_SLOT,
        id: SETTINGS_SECTION_ID,
        order: 30,
        label: () => t('settingsNav'),
        locale: NS,
      },
      () => h(RollcallSettingsPage, { ctx, t, form, namespaceDiscovery }),
    ),
  )
  ctx.slots.inject(SETTINGS_SECTION_ICON_SLOT, () =>
    ctx.slots.register(
      {
        name: SETTINGS_SECTION_ICON_SLOT,
        id: SETTINGS_SECTION_ID,
      },
      SettingsSectionIcon,
    ),
  )
  let embedEnabled = false
  let syncProviderCards = (): void => {}
  ctx.slots.inject(PROVIDER_CARD_SLOT, () => {
    const disposers = new Map<string, () => void>()
    let disposed = false
    let enabled = false
    let catalogController: AbortController | null = null
    const register = (namespace: unknown): void => {
      if (
        disposed ||
        !enabled ||
        typeof namespace !== 'string' ||
        namespace.length === 0 ||
        namespace.length > 128 ||
        disposers.has(namespace)
      )
        return
      const Slot = (props?: ProviderCardOwnerProps): unknown => h(ProviderCardExtension, { ctx, t, form, owner: props })
      disposers.set(namespace, ctx.slots.register({ name: PROVIDER_CARD_SLOT, key: namespace }, Slot))
    }
    const disable = (): void => {
      if (!enabled) return
      enabled = false
      catalogController?.abort()
      catalogController = null
      for (const dispose of [...disposers.values()].reverse()) dispose()
      disposers.clear()
      namespaceDiscovery.setRetry(() => {})
      namespaceDiscovery.publish({ status: 'idle' })
    }
    const discover = (): void => {
      if (disposed || !enabled) return
      catalogController?.abort()
      const controller = new AbortController()
      catalogController = controller
      namespaceDiscovery.publish({ status: 'loading' })
      void fetch(`${API_ROOT}/catalog`, { signal: controller.signal })
        .then(async response => {
          let payload: unknown
          try {
            payload = await response.json()
          } catch {
            throw new Error(`HTTP ${response.status}`)
          }
          const body = asRecord(payload)
          const error = asRecord(body?.error)
          const message = error?.message
          if (body === undefined || !response.ok || body.ok !== true || !Array.isArray(body.providers)) {
            throw new Error(
              typeof message === 'string' && message.length > 0 ? safeDetail(message) : `HTTP ${response.status}`,
            )
          }
          return body
        })
        .then(body => {
          if (disposed || !enabled || controller.signal.aborted) return
          for (const item of body.providers as unknown[]) register(asRecord(item)?.namespace)
          namespaceDiscovery.publish({ status: 'ready' })
        })
        .catch((error: unknown) => {
          if (disposed || !enabled || controller.signal.aborted) return
          const message =
            safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
          namespaceDiscovery.publish({ status: 'error', message })
        })
    }
    const enable = (): void => {
      if (disposed || enabled) return
      enabled = true
      for (const namespace of KNOWN_PROVIDER_NAMESPACES) register(namespace)
      namespaceDiscovery.setRetry(discover)
      discover()
    }
    syncProviderCards = (): void => {
      if (embedEnabled) enable()
      else disable()
    }
    syncProviderCards()
    return () => {
      disposed = true
      syncProviderCards = () => {}
      disable()
      namespaceDiscovery.setRetry(() => {})
    }
  })
  const syncMode = (): void => {
    embedEnabled = providerCardsEnabled(form.getSnapshot())
    syncProviderCards()
  }
  const unsubscribe = form.subscribe(syncMode)
  ctx.effect(() => unsubscribe, 'dsh-model-rollcall: settings subscription')
  syncMode()
}

export const __testing = {
  createProbeBatch,
  normalizeProbePayload,
  normalizeProviders,
  defaultSelection,
  filterModels,
  countResults,
  availableModelIds,
  mergeRefreshedModels,
  catalogMembershipChanged,
  retainedSelection,
  providerCardTarget,
  embeddedPanelView,
  normalizeClientSettings,
  settingsDraftFrom,
  validateSettingsDraft,
  settingsOperations,
  settingsSaveRestartsWorkbench,
  writePluginSettings,
  providerCardsEnabled,
  createNamespaceDiscoveryController,
  canSaveModels,
  diffSavedSelection,
  idsForSaveMode,
  previewIdList,
  saveFailureText,
  reasonForCode,
  describeResultParts,
  describeResult,
  latencyTier,
  dictionaries: { zh: ZH, en: EN },
  PANEL_STYLES,
  LATENCY_TIER_LIMITS,
  PROVIDER_CARD_SLOT,
  SETTINGS_SECTION_SLOT,
  SETTINGS_SECTION_ICON_SLOT,
  SETTINGS_SECTION_ID,
  PLUGIN_ICON_SRC,
  SETTING_LIMITS,
  DEFAULT_PLUGIN_SETTINGS,
  KNOWN_PROVIDER_NAMESPACES,
  API_ROOT,
  CONCURRENCY: DEFAULT_CONCURRENCY,
}
