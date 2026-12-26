import * as React from 'react'
import PANEL_STYLES from './styles.css'

const { useCallback, useEffect, useRef, useState } = React
const h = React.createElement

const NS = 'dsh-model-rollcall'
const API_ROOT = '/dsh-model-rollcall'
const DEFAULT_CONCURRENCY = 3
const DEFAULT_MAX_TOKENS = 16

type Translate = (key: string, params?: Record<string, string | number>) => string
type ProbeStatus = 'available' | 'unavailable' | 'inconclusive'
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
  status: 'idle' | 'saving' | 'saved' | 'error'
  count?: number
  message?: string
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
}

interface ClientContext {
  effect(factory: () => (() => void) | void, label?: string): void
  locale: {
    register(namespace: string, dictionaries: Record<string, unknown>): () => void
    bind(namespace: string): Translate
    subscribe(listener: () => void): () => void
  }
  slots: {
    inject(name: string, callback: () => (() => void) | void): void
    register(options: SlotRegistrationOptions, component: (props?: any) => unknown): () => void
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
const KNOWN_PROVIDER_NAMESPACES = ['llm-pi-ai', 'llm-deepseek-api-key'] as const

const ZH = {
  title: '模型点名',
  intro: '检测当前提供商的模型，并可将通过检测的可用模型保存为该提供商的模型列表。',
  scopeNote: '只处理当前提供商中模型列表可在 DSH 设置中编辑、已保存且当前可路由的模型；检测本身只读；只有点击“保存到提供商”才会更新该提供商的模型列表，不会改动其他设置。',
  refresh: '重新载入',
  refreshHint: '重新读取 DSH 当前已保存的模型列表，不会恢复已移除的模型。',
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
  filterAria: '按模型 ID 或名称筛选',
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
  saveNeedOne: '当前没有勾选模型。DSH 不支持保存真正的空模型列表：pi-ai 会将空列表恢复为内置目录，自定义路由也可能拒绝；至少勾选一个模型才能保存。',
  progressLabel: '模型检测进度',
  progressText: '已完成 {done} / {total}',
  costNote: '每个模型会发送一条真实生成请求，只有可见回复严格匹配指定口令 ROLLCALL_OK 才算可用（输出上限 {tokens} token；限流、超时或上游异常最多重试一次），可能产生少量费用。',
  statusQueued: '等待中',
  statusRunning: '检测中',
  statusAvailable: '可用',
  statusUnavailable: '不可用',
  statusInconclusive: '无法确认',
  statusSkipped: '未检测',
  statusUnselected: '未选择',
  summaryTitle: '本次结果',
  summaryAvailable: '可用 {count}',
  summaryUnavailable: '不可用 {count}',
  summaryInconclusive: '无法确认 {count}',
  summarySkipped: '未检测 {count}',
  skippedCancelled: '已取消检测。',
  skippedStopped: '受提供商级错误影响，未继续检测。',
  stoppedNotice: '检测已中止：{reason} 其余模型未继续检测。',
  latencyMs: '总耗时 {ms} ms',
  firstTokenMs: '首字延迟 {ms} ms',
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
  intro: 'Check this provider\'s models and save the available ones as its model list.',
  scopeNote: 'Only this provider\'s saved, currently routable models whose list is editable in DSH settings are handled here. Checks are read-only. Only Save to provider updates this provider\'s model list; other settings are left unchanged.',
  refresh: 'Reload',
  refreshHint: 'Reload the model list currently saved in DSH; this does not restore removed models.',
  refreshModels: 'Refresh models',
  refreshingModels: 'Refreshing…',
  refreshModelsHint: 'Fetch the provider\'s complete model catalog through DSH without changing saved settings.',
  refreshSuccess: 'Full model catalog refreshed: {count} models.',
  refreshFailed: 'Could not refresh the full model list: {message}',
  refreshErrorUnavailable: 'This DSH adapter does not support full model discovery or has no readable model-list endpoint.',
  refreshErrorEmpty: 'The provider returned no models; the existing list was kept.',
  refreshErrorSettings: 'DSH settings cannot be read right now. Try again shortly.',
  refreshErrorFailed: 'Could not read the provider\'s complete model list: {detail}',
  loading: 'Loading models…',
  loadFailed: 'Could not load models: {message}',
  invalidCatalog: 'The model catalog response was not valid.',
  providerUnavailable: 'This card\'s provider is not ready or its model list is not editable. Save the provider first and confirm it is configured in DSH.',
  providerLoadError: 'Could not read this model catalog: {message}',
  providerEmpty: 'This provider lists no models to check.',
  filterPlaceholder: 'Filter models…',
  filterAria: 'Filter models by ID or name',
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
  saveHint: 'You can save the currently checked models as this provider\'s model list at any time. Checks only help you choose and never save automatically.',
  saveSummary: '{count} checked models will replace this provider\'s model list; unchecked models will be removed from it.',
  saveNeedOne: 'No models are checked. DSH cannot save a truly empty model list: pi-ai treats an empty list as restoring its built-in catalog, and custom routes may reject it. Check at least one model to save.',
  progressLabel: 'Model check progress',
  progressText: '{done} / {total} finished',
  costNote: 'Each model receives one real generation request and is available only when its visible reply matches ROLLCALL_OK exactly (output cap {tokens} tokens; rate limits, timeouts, or upstream errors are retried at most once). Small usage charges may apply.',
  statusQueued: 'Queued',
  statusRunning: 'Checking',
  statusAvailable: 'Available',
  statusUnavailable: 'Unavailable',
  statusInconclusive: 'Inconclusive',
  statusSkipped: 'Not checked',
  statusUnselected: 'Not selected',
  summaryTitle: 'Results',
  summaryAvailable: 'Available {count}',
  summaryUnavailable: 'Unavailable {count}',
  summaryInconclusive: 'Inconclusive {count}',
  summarySkipped: 'Not checked {count}',
  skippedCancelled: 'Check cancelled.',
  skippedStopped: 'Not checked because of a provider-wide error.',
  stoppedNotice: 'Check stopped: {reason} The remaining models were not checked.',
  latencyMs: 'Total {ms} ms',
  firstTokenMs: 'First token {ms} ms',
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

const STATUS_VALUES = new Set<string>(['available', 'unavailable', 'inconclusive'])
const AUTH_CODES = new Set(['AUTH', 'INVALID_CREDENTIAL', 'MISSING_CREDENTIAL', 'NO_CREDENTIAL_STORE', 'ACCOUNT_TOKEN_INVALID', 'ACCOUNT_SIGN_IN_REQUIRED', 'HTTP_401'])
const QUOTA_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'])
const RATE_CODES = new Set(['RATE_LIMIT', 'HTTP_429', 'HTTP_425'])
const MISSING_MODEL_CODES = new Set(['UNKNOWN_MODEL', 'MODEL_UNSUPPORTED', 'INVALID_MODEL_INFO', 'INVALID_MODEL_CONTEXT', 'INVALID_MODEL_MAX_TOKENS', 'INVALID_MODEL_REASONING', 'HTTP_404', 'HTTP_410'])
const REJECTED_CODES = new Set(['INVALID_REQUEST', 'UNSUPPORTED_CONTENT', 'UNSUPPORTED_OPTION', 'UNSUPPORTED_REASONING_EFFORT', 'HTTP_400', 'HTTP_405', 'HTTP_406', 'HTTP_409', 'HTTP_412', 'HTTP_413', 'HTTP_415', 'HTTP_422'])
const SUMMARY_ITEMS = [
  ['available', 'summaryAvailable'],
  ['unavailable', 'summaryUnavailable'],
  ['inconclusive', 'summaryInconclusive'],
  ['skipped', 'summarySkipped'],
] as const
const STATUS_LABEL_KEYS: Record<UiStatus, string> = {
  queued: 'statusQueued',
  running: 'statusRunning',
  available: 'statusAvailable',
  unavailable: 'statusUnavailable',
  inconclusive: 'statusInconclusive',
  skipped: 'statusSkipped',
  unselected: 'statusUnselected',
}

function safeDetail(value: unknown, max = 400): string {
  if (typeof value !== 'string') return ''
  const text = value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim()
  return text.length > max ? `${text.slice(0, max - 1)}…` : text
}

function normalizeUsage(value: unknown): ProbeUsage | undefined {
  if (value === null || typeof value !== 'object') return undefined
  const source = value as Record<string, unknown>
  const usage: ProbeUsage = {}
  for (const field of ['inputTokens', 'outputTokens', 'totalTokens', 'cacheReadTokens', 'cacheWriteTokens', 'reasoningTokens']) {
    const number = source[field]
    if (typeof number === 'number' && Number.isFinite(number) && number >= 0) usage[field] = Math.round(number)
  }
  return Object.keys(usage).length === 0 ? undefined : usage
}

function normalizeProbePayload(payload: any): ProbeResult {
  if (payload === null || typeof payload !== 'object' || !STATUS_VALUES.has(payload.status)) {
    return {
      status: 'inconclusive',
      code: 'INVALID_RESPONSE',
      detail: 'The probe endpoint returned an unexpected result.',
      providerWide: false,
      attempts: 1,
      latencyMs: 0,
    }
  }
  const detail = safeDetail(payload.detail)
  const usage = normalizeUsage(payload.usage)
  const status = payload.status as ProbeStatus
  return {
    status,
    code: typeof payload.code === 'string' && payload.code.length > 0 ? payload.code.slice(0, 80) : 'UNKNOWN',
    providerWide: status === 'unavailable' && payload.providerWide === true,
    attempts: Number.isInteger(payload.attempts) && payload.attempts > 0 ? payload.attempts : 1,
    latencyMs: typeof payload.latencyMs === 'number' && Number.isFinite(payload.latencyMs) ? Math.max(0, Math.round(payload.latencyMs)) : 0,
    ...(typeof payload.firstTokenMs === 'number' && Number.isFinite(payload.firstTokenMs) ? { firstTokenMs: Math.max(0, Math.round(payload.firstTokenMs)) } : {}),
    ...(detail.length === 0 ? {} : { detail }),
    ...(usage === undefined ? {} : { usage }),
  }
}

function normalizeProviders(value: unknown): ProviderInfo[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  const providers: ProviderInfo[] = []
  for (const raw of value as any[]) {
    if (raw === null || typeof raw !== 'object' || typeof raw.id !== 'string' || raw.id.length === 0 || raw.savable !== true || seen.has(raw.id)) continue
    seen.add(raw.id)
    const models: ModelInfo[] = []
    const modelIds = new Set<string>()
    if (Array.isArray(raw.models)) {
      for (const model of raw.models as any[]) {
        if (model === null || typeof model !== 'object' || typeof model.id !== 'string' || model.id.length === 0 || modelIds.has(model.id)) continue
        modelIds.add(model.id)
        models.push({
          id: model.id,
          name: typeof model.name === 'string' && model.name.length > 0 ? model.name : model.id,
          ...(typeof model.description === 'string' && model.description.length > 0 ? { description: safeDetail(model.description, 240) } : {}),
          nonChat: model.nonChat === true,
        })
      }
    }
    providers.push({
      id: raw.id,
      name: typeof raw.name === 'string' && raw.name.length > 0 ? raw.name : raw.id,
      models,
      ...(typeof raw.error === 'string' && raw.error.length > 0 ? { error: safeDetail(raw.error) } : {}),
      ...(typeof raw.namespace === 'string' && raw.namespace.length > 0 ? { namespace: safeDetail(raw.namespace, 128) } : {}),
    })
  }
  return providers
}

function mergeRefreshedModels(providerId: string, providerName: string, existing: readonly ModelInfo[], raw: unknown): ModelInfo[] {
  const refreshed = normalizeProviders([{ id: providerId, name: providerName, models: raw, savable: true }])[0]
  if (refreshed === undefined) return []
  const previous = new Map(existing.map(model => [model.id, model]))
  return refreshed.models.map((model) => {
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

function providerCardTarget(owner: ProviderCardOwnerProps | null | undefined): string | null {
  if (owner === null || owner === undefined || owner.configured !== true) return null
  const id = owner.provider?.provider
  return typeof id === 'string' && id.length > 0 ? id : null
}

function defaultSelection(models: readonly (Partial<ModelInfo> & { chat?: boolean })[] | null | undefined): Set<string> {
  const selected = new Set<string>()
  for (const model of Array.isArray(models) ? models : []) {
    if (model && typeof model.id === 'string' && model.nonChat !== true && model.chat !== false) selected.add(model.id)
  }
  return selected
}

function filterModels<T extends Pick<ModelInfo, 'id' | 'name'> & { description?: string }>(models: readonly T[], query: string): T[] {
  const needle = typeof query === 'string' ? query.trim().toLowerCase() : ''
  if (needle.length === 0) return [...models]
  return models.filter((model) => {
    const haystack = `${model.id}\n${model.name}\n${model.description ?? ''}`.toLowerCase()
    return haystack.includes(needle)
  })
}

function countResults(results: ReadonlyMap<string, ProbeResult>): ResultCounts {
  const counts: ResultCounts = { total: 0, done: 0, available: 0, unavailable: 0, inconclusive: 0, skipped: 0 }
  for (const result of results.values()) {
    counts.total += 1
    if (result.status === 'available' || result.status === 'unavailable' || result.status === 'inconclusive' || result.status === 'skipped') {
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

function createProbeBatch({ providerId, models, fetchImpl, concurrency = DEFAULT_CONCURRENCY, onUpdate }: ProbeBatchOptions): BatchHandle {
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
      let payload: any
      try {
        payload = await response.json()
      } catch {
        throw Object.assign(new Error(`The plugin endpoint returned HTTP ${response.status}.`), { code: `HTTP_${response.status}` })
      }
      if (!response.ok || payload?.ok !== true) {
        const code = typeof payload?.error?.code === 'string' ? payload.error.code : `HTTP_${response.status}`
        const message = typeof payload?.error?.message === 'string' ? payload.error.message : `The plugin endpoint returned HTTP ${response.status}.`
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

function reasonForCode(result: Pick<ProbeResult, 'code' | 'detail' | 'providerWide'> & { status?: UiStatus }, t: Translate): string {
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
  if (code === 'EMPTY_RESPONSE' || code === 'MALFORMED_RESPONSE' || code === 'INVALID_RESPONSE') return t('reasonMalformed')
  if (MISSING_MODEL_CODES.has(code)) return t('reasonModelMissing')
  if (REJECTED_CODES.has(code)) return detail.length > 0 ? t('reasonRejectedDetail', { detail }) : t('reasonRejected', { code })
  if (code === 'REQUEST_FAILED') return t('reasonRequestFailed', { detail: detail || code })
  if (code === 'ABORTED') return t('reasonCancelled')
  if (detail.length > 0) return detail
  if (result.status === 'unavailable' && result.providerWide !== true) return t('reasonModelMissing')
  return t('reasonUnknown', { code })
}

function describeResult(result: ProbeResult, t: Translate): string {
  if (result.status === 'available') {
    const parts: string[] = []
    if (typeof result.firstTokenMs === 'number') parts.push(t('firstTokenMs', { ms: result.firstTokenMs }))
    parts.push(t('latencyMs', { ms: result.latencyMs ?? 0 }))
    if ((result.attempts ?? 1) > 1) parts.push(t('attemptsUsed', { attempts: result.attempts ?? 1 }))
    const usage = result.usage
    if (usage !== undefined) {
      let tokens = usage.totalTokens
      if (tokens === undefined && (usage.inputTokens !== undefined || usage.outputTokens !== undefined)) {
        tokens = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      }
      if (tokens !== undefined && tokens > 0) parts.push(t('tokensUsed', { tokens }))
    }
    return parts.join(' · ')
  }
  if (result.status === 'skipped') return t(result.reason === 'stopped' ? 'skippedStopped' : 'skippedCancelled')
  if (result.status === 'unavailable' || result.status === 'inconclusive') return reasonForCode(result, t)
  return ''
}

function StatusBadge({ status, t }: { status: UiStatus; t: Translate }) {
  return h('span', { className: `dmr-badge dmr-tone--${status}` },
    h('span', { className: 'dmr-dot', 'aria-hidden': true }),
    t(STATUS_LABEL_KEYS[status] ?? 'statusQueued'),
  )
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
  const [refreshState, setRefreshState] = useState<RefreshState>({ status: 'idle' })
  const [loadTick, setLoadTick] = useState<number>(0)
  const [limits, setLimits] = useState({ concurrency: DEFAULT_CONCURRENCY, maxTokens: DEFAULT_MAX_TOKENS })
  const runTokenRef = useRef<number>(0)
  const batchRef = useRef<BatchHandle | null>(null)
  const refreshControllerRef = useRef<AbortController | null>(null)

  useEffect(() => ctx.locale.subscribe(() => { bumpLocale(value => value + 1) }), [ctx])

  useEffect(() => {
    const controller = new AbortController()
    let alive = true
    setCatalogState(previous => ({ ...previous, status: 'loading', error: null }))
    fetch(`${API_ROOT}/catalog`, { signal: controller.signal })
      .then(async (response) => {
        let payload: any
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        if (!response.ok || payload?.ok !== true || !Array.isArray(payload.providers)) {
          throw new Error(typeof payload?.error?.message === 'string' ? payload.error.message : `HTTP ${response.status}`)
        }
        return payload
      })
      .then((payload: any) => {
        if (!alive) return
        const providers = normalizeProviders(payload.providers)
        const concurrency = Number.isInteger(payload.limits?.concurrency) && payload.limits.concurrency > 0 ? payload.limits.concurrency : DEFAULT_CONCURRENCY
        const maxTokens = Number.isInteger(payload.limits?.maxTokens) && payload.limits.maxTokens > 0 ? payload.limits.maxTokens : DEFAULT_MAX_TOKENS
        setLimits({ concurrency, maxTokens })
        const chosen = providers.find(provider => provider.id === targetProviderId) ?? null
        setCatalogState({ status: 'ready', providers, error: null })
        setSelectedIds(defaultSelection(chosen?.models ?? []))
        setQuery('')
        setResults(new Map())
        setNotice(null)
        setSaveState({ status: 'idle' })
        setRefreshState({ status: 'idle' })
        setPhase('idle')
      })
      .catch((error: unknown) => {
        const failure = (error ?? {}) as { name?: string; message?: unknown }
        if (!alive || failure.name === 'AbortError') return
        setCatalogState({ status: 'error', providers: [], error: safeDetail(failure.message ?? String(error)) || 'Unknown error' })
      })
    return () => {
      alive = false
      controller.abort()
    }
  }, [loadTick, targetProviderId])

  useEffect(() => () => {
    runTokenRef.current += 1
    refreshControllerRef.current?.abort()
    refreshControllerRef.current = null
    batchRef.current?.cancel()
    batchRef.current = null
  }, [])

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

  const toggleModel = useCallback((id: string) => {
    if (busy) return
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    setSaveState({ status: 'idle' })
  }, [busy])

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
        setResults((current) => {
          const next = new Map(current)
          next.set(id, result)
          return next
        })
        if (result.providerWide && result.status === 'unavailable') {
          setNotice(current => current ?? { kind: 'stopped', code: result.code ?? 'UNKNOWN', detail: result.detail ?? '', providerWide: true })
        }
      },
    })
    batchRef.current = batch
    batch.promise.then((finalResults) => {
      if (runTokenRef.current !== token) return
      setResults(finalResults)
      setSelectedIds(availableModelIds(finalResults))
      setPhase('done')
      if (batchRef.current === batch) batchRef.current = null
    })
  }, [busy, limits.concurrency, provider, selectedTargets])

  const saveModels = useCallback(() => {
    if (provider === null || !canSaveModels(true, busy, loading, selectedTargets.length)) return
    const providerKey = provider.id
    const ids = selectedTargets.map(model => model.id)
    setSaveState({ status: 'saving' })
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
          const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || t('reasonUnknown', { code: 'NETWORK' })
          throw new Error(message)
        }
        let payload: any
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        if (!response.ok || payload?.ok !== true) {
          throw new Error(typeof payload?.error?.message === 'string' && payload.error.message.length > 0 ? safeDetail(payload.error.message) : `HTTP ${response.status}`)
        }
        const savedIds = Array.isArray(payload.models) ? payload.models.filter((id: unknown): id is string => typeof id === 'string') : ids
        const savedSet = new Set(savedIds)
        const count = typeof payload.count === 'number' && Number.isInteger(payload.count) && payload.count >= 0 ? payload.count : savedIds.length
        setCatalogState(previous => ({
          ...previous,
          providers: previous.providers.map(item => item.id === providerKey ? { ...item, models: item.models.filter(model => savedSet.has(model.id)) } : item),
        }))
        setSelectedIds(new Set(savedIds))
        setResults(new Map())
        setNotice(null)
        setQuery('')
        setPhase('idle')
        setSaveState({ status: 'saved', count })
      } catch (error: unknown) {
        const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
        setSaveState({ status: 'error', message })
      }
    })()
  }, [busy, loading, provider, selectedTargets, t])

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
          const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || t('reasonUnknown', { code: 'NETWORK' })
          throw new Error(message)
        }
        let payload: any
        try {
          payload = await response.json()
        } catch {
          throw new Error(`HTTP ${response.status}`)
        }
        if (!response.ok || payload?.ok !== true) {
          const code = typeof payload?.error?.code === 'string' ? payload.error.code : 'UNKNOWN'
          const detail = typeof payload?.error?.message === 'string' && payload.error.message.length > 0 ? safeDetail(payload.error.message) : `HTTP ${response.status}`
          if (code === 'DISCOVERY_UNAVAILABLE' || code === 'MODEL_LIST_UNSUPPORTED') throw new Error(t('refreshErrorUnavailable'))
          if (code === 'DISCOVERY_EMPTY') throw new Error(t('refreshErrorEmpty'))
          if (code === 'SETTINGS_UNAVAILABLE') throw new Error(t('refreshErrorSettings'))
          if (code === 'DISCOVERY_FAILED') throw new Error(t('refreshErrorFailed', { detail }))
          throw new Error(detail)
        }
        if (!Array.isArray(payload.models)) throw new Error(t('invalidCatalog'))
        const merged = mergeRefreshedModels(providerKey, providerName, existing, payload.models)
        if (merged.length === 0) throw new Error(t('refreshErrorEmpty'))
        if (controller.signal.aborted || refreshControllerRef.current !== controller) return
        setCatalogState(previous => ({
          ...previous,
          providers: previous.providers.map(item => item.id === providerKey ? { ...item, models: merged } : item),
        }))
        setSelectedIds(current => retainedSelection(current, merged))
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
    batchRef.current?.cancel()
  }, [])

  const titleId = 'dmr-title'
  const noticeText = notice?.kind === 'stopped' ? t('stoppedNotice', { reason: reasonForCode(notice, t) }) : ''
  const providerUnavailable = catalogState.status === 'ready' && provider === null
  const canSave = canSaveModels(provider !== null, busy, loading, selectedTargets.length)
  const refreshMessageText = refreshState.status === 'success'
    ? t('refreshSuccess', { count: refreshState.count ?? 0 })
    : refreshState.status === 'error' ? t('refreshFailed', { message: refreshState.message ?? '' }) : ''
  const saveMessageText = saveState.status === 'saved'
    ? t('saveSuccess', { count: saveState.count ?? 0 })
    : saveState.status === 'error' ? t('saveFailed', { message: saveState.message ?? '' }) : ''
  const saveGuidance = saveState.status === 'saved'
    ? ''
    : selectedTargets.length === 0 ? t('saveNeedOne')
      : phase === 'idle' && saveState.status === 'idle' ? t('saveHint')
        : t('saveSummary', { count: selectedTargets.length })

  return h(React.Fragment, null,
    h('style', null, PANEL_STYLES),
    h('section', { className: 'dmr-card', 'aria-labelledby': titleId },
      h('header', { className: 'dmr-header' },
        h('div', { className: 'dmr-heading' },
          h('h2', { id: titleId, className: 'dmr-title' }, t('title')),
          h('p', { className: 'dmr-intro' }, t('intro')),
        ),
        h('button', {
          type: 'button',
          className: 'dmr-btn',
          title: t('refreshHint'),
          disabled: loading || busy,
          onClick: () => { setLoadTick(value => value + 1) },
        }, t('refresh')),
      ),
      h('p', { className: 'dmr-scope' }, t('scopeNote')),
      loading ? h('p', { className: 'dmr-message', role: 'status' }, t('loading')) : null,
      catalogState.status === 'error' ? h('p', { className: 'dmr-message dmr-message--error', role: 'alert' }, t('loadFailed', { message: catalogState.error || t('invalidCatalog') })) : null,
      providerUnavailable ? h('p', { className: 'dmr-message' }, t('providerUnavailable')) : null,
      provider !== null && !loading ? (
        provider.error !== undefined
          ? h('p', { className: 'dmr-message dmr-message--error', role: 'alert' }, t('providerLoadError', { message: provider.error }))
          : models.length === 0
            ? h('p', { className: 'dmr-message' }, t('providerEmpty'))
            : h(React.Fragment, null,
              h('div', { className: 'dmr-modelToolbar' },
                h('input', {
                  className: 'dmr-input',
                  type: 'search',
                  value: query,
                  placeholder: t('filterPlaceholder'),
                  'aria-label': t('filterAria'),
                  disabled: busy,
                  onChange: (event: React.ChangeEvent<HTMLInputElement>) => { setQuery(event.target.value) },
                }),
                h('button', {
                  type: 'button',
                  className: 'dmr-btn dmr-btn--small',
                  title: t('refreshModelsHint'),
                  disabled: busy || loading,
                  onClick: refreshModels,
                }, refreshing ? t('refreshingModels') : t('refreshModels')),
                h('button', { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: selectAll }, t('selectAll')),
                h('button', { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: clearAll }, t('clearAll')),
                h('span', { className: 'dmr-count' }, t('selectedCount', { selected: selectedCount, total: models.length })),
              ),
              refreshMessageText.length > 0 ? h('p', {
                className: `dmr-message ${refreshState.status === 'error' ? 'dmr-message--error' : 'dmr-message--success'}`,
                role: refreshState.status === 'error' ? 'alert' : 'status',
                'aria-live': 'polite',
              }, refreshMessageText) : null,
              h('ul', { className: 'dmr-modelList', 'aria-label': t('title') },
                visibleModels.length === 0
                  ? h('li', { className: 'dmr-noMatches', role: 'status' }, t('noMatches'))
                  : visibleModels.map((model) => {
                    const checked = selectedIds.has(model.id)
                    const tested = results.get(model.id)
                    const outcome: ProbeResult | null = phase === 'idle' ? null : tested ?? { status: 'unselected' }
                    const detail = outcome === null ? '' : describeResult(outcome, t)
                    const tooltip = outcome?.detail ? `${outcome.code ?? ''}: ${outcome.detail}`.trim() : outcome?.code
                    return h('li', { key: model.id, className: 'dmr-modelRow' },
                      h('label', { className: 'dmr-modelLabel', title: model.description ?? model.name },
                        h('input', {
                          className: 'dmr-check',
                          type: 'checkbox',
                          checked,
                          disabled: busy,
                          onChange: () => { toggleModel(model.id) },
                        }),
                        h('span', { className: 'dmr-modelText' },
                          h('span', { className: 'dmr-modelIdentity' },
                            h('span', { className: 'dmr-modelId' }, model.id),
                            model.name !== model.id ? h('span', { className: 'dmr-modelName' }, model.name) : null,
                            model.nonChat ? h('span', { className: 'dmr-tag', title: t('nonChatHint') }, t('nonChatBadge')) : null,
                          ),
                          detail.length > 0 ? h('span', { className: 'dmr-resultDetail', title: tooltip }, detail) : null,
                        ),
                      ),
                      outcome === null ? null : h('span', { className: 'dmr-rowStatus' }, h(StatusBadge, { status: outcome.status, t })),
                    )
                  }),
              ),
              noticeText.length > 0 ? h('p', { className: 'dmr-notice', role: 'alert' }, noticeText) : null,
              h('div', { className: 'dmr-actions' },
                h('button', {
                  type: 'button',
                  className: 'dmr-btn dmr-btn--primary',
                  disabled: busy || loading || selectedTargets.length === 0,
                  onClick: startBatch,
                }, checking ? t('running') : t(phase === 'done' ? 'restart' : 'start')),
                h('button', {
                  type: 'button',
                  className: 'dmr-btn',
                  disabled: !canSave,
                  onClick: saveModels,
                }, saving ? t('saving') : t('save')),
                checking ? h('button', { type: 'button', className: 'dmr-btn', onClick: cancelBatch }, t('cancel')) : null,
                checking ? h('div', { className: 'dmr-progressWrap' },
                  h('progress', {
                    className: 'dmr-progress',
                    max: Math.max(1, summary.total),
                    value: summary.done,
                    'aria-label': t('progressLabel'),
                    'aria-valuetext': t('progressText', { done: summary.done, total: summary.total }),
                  }),
                  h('span', { className: 'dmr-progressText', 'aria-live': 'polite' }, t('progressText', { done: summary.done, total: summary.total })),
                ) : null,
              ),
              saveMessageText.length > 0 ? h('p', {
                className: `dmr-message ${saveState.status === 'error' ? 'dmr-message--error' : 'dmr-message--success'}`,
                role: saveState.status === 'error' ? 'alert' : 'status',
                'aria-live': 'polite',
              }, saveMessageText) : null,
              saveGuidance.length > 0 ? h('p', { className: 'dmr-saveHint' }, saveGuidance) : null,
              phase === 'done' ? h('div', { className: 'dmr-summary', role: 'status', 'aria-live': 'polite' },
                h('span', { className: 'dmr-summaryTitle' }, t('summaryTitle')),
                SUMMARY_ITEMS.map(([status, key]) => h('span', { key: status, className: `dmr-summaryItem dmr-tone--${status}` }, t(key, { count: summary[status] }))),
              ) : null,
            )
      ) : null,
      h('p', { className: 'dmr-cost' }, t('costNote', { tokens: limits.maxTokens })),
    ),
  )
}

function ProviderCardExtension({ ctx, t, owner }: { ctx: ClientContext; t: Translate; owner: ProviderCardOwnerProps | undefined }) {
  const providerId = providerCardTarget(owner)
  if (providerId === null) return null
  return h(RollcallPanel, { key: providerId, ctx, t, targetProviderId: providerId })
}

export const inject = ['slots', 'locale'] as const

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-model-rollcall: dictionaries')
  const t = ctx.locale.bind(NS)
  ctx.slots.inject(PROVIDER_CARD_SLOT, () => {
    const disposers = new Map<string, () => void>()
    let disposed = false
    const register = (namespace: unknown): void => {
      if (disposed || typeof namespace !== 'string' || namespace.length === 0 || namespace.length > 128 || disposers.has(namespace)) return
      const Slot = (props?: ProviderCardOwnerProps): unknown => h(ProviderCardExtension, { ctx, t, owner: props })
      disposers.set(namespace, ctx.slots.register({ name: PROVIDER_CARD_SLOT, key: namespace }, Slot))
    }
    for (const namespace of KNOWN_PROVIDER_NAMESPACES) register(namespace)
    void fetch(`${API_ROOT}/catalog`)
      .then(async response => response.ok ? response.json() : null)
      .then((payload: any) => {
        if (disposed || payload?.ok !== true || !Array.isArray(payload.providers)) return
        for (const item of payload.providers) register(item?.namespace)
      })
      .catch(() => {})
    return () => {
      disposed = true
      for (const dispose of [...disposers.values()].reverse()) dispose()
      disposers.clear()
    }
  })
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
  retainedSelection,
  providerCardTarget,
  canSaveModels,
  reasonForCode,
  describeResult,
  dictionaries: { zh: ZH, en: EN },
  PANEL_STYLES,
  PROVIDER_CARD_SLOT,
  KNOWN_PROVIDER_NAMESPACES,
  API_ROOT,
  CONCURRENCY: DEFAULT_CONCURRENCY,
}
