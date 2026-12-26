import * as React from 'react'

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
}

interface SaveState {
  status: 'idle' | 'saving' | 'saved' | 'error'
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

interface ClientContext {
  effect(factory: () => (() => void) | void, label?: string): void
  locale: {
    register(namespace: string, dictionaries: Record<string, unknown>): () => void
    bind(namespace: string): Translate
    subscribe(listener: () => void): () => void
  }
  slots: {
    inject(name: string, callback: () => (() => void) | void): void
    register(options: { name: string; id: string; order: number }, component: () => unknown): () => void
  }
}

const ZH = {
  title: '模型点名',
  intro: '逐个检测模型列表可在 DSH 设置中编辑的已保存提供商，并可将通过检测的可用模型保存为该提供商的模型列表。',
  scopeNote: '只检测模型列表可在 DSH 设置中编辑、已保存且当前可路由的提供商；WorkBuddy 等由账号或自身插件管理目录的提供商不在此列出，本插件不会检测或修改它们。检测本身只读；只有点击“保存到提供商”才会更新所选提供商的模型列表，不会改动其他设置。',
  refresh: '刷新列表',
  loading: '正在读取模型列表…',
  loadFailed: '无法读取模型列表：{message}',
  invalidCatalog: '模型目录响应格式不正确。',
  empty: '还没有可点名的提供商。这里只列出模型列表可在 DSH 设置中编辑、已保存且当前可路由的提供商；由账号或自身插件管理目录的提供商不在此列。先在“设置 → 模型”添加并保存一个提供商，再回来点名。',
  providerLabel: '提供商',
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
  saveHint: '完成整轮检测后，可将自动勾选的可用模型保存为该提供商的模型列表。',
  saveSummary: '将把已勾选的 {count} 个模型保存到该提供商；未勾选的模型会从此列表移除。',
  saveNeedOne: '没有可用模型被勾选；至少保留一个可用模型才能保存。',
  saveNeedsComplete: '整轮检测已中断，本次结果不能保存；请重新检测并等待全部完成。',
  noSelection: '请至少勾选一个模型。',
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
  intro: 'Check saved providers whose model lists are editable in DSH settings, and save the available ones as that provider\'s model list.',
  scopeNote: 'Only saved, currently routable providers whose model lists are editable in DSH settings are checked. Providers whose catalog is managed by an account or by their own plugin, such as WorkBuddy, are not listed here and are never checked or changed by this plugin. Checks are read-only. Only Save to provider updates the selected provider\'s model list; other settings are left unchanged.',
  refresh: 'Refresh',
  loading: 'Loading models…',
  loadFailed: 'Could not load models: {message}',
  invalidCatalog: 'The model catalog response was not valid.',
  empty: 'There are no providers to check yet. This panel lists only saved, currently routable providers whose model lists are editable in DSH settings; providers whose catalog is managed by an account or by their own plugin are not included. Add and save a provider under Settings → Models, then come back.',
  providerLabel: 'Provider',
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
  saveHint: 'After a complete check, save the automatically checked available models as this provider\'s model list.',
  saveSummary: '{count} checked models will replace this provider\'s model list; unchecked models will be removed from it.',
  saveNeedOne: 'No available model is checked. At least one available model is required to save.',
  saveNeedsComplete: 'The check was interrupted, so these results cannot be saved. Run a complete check and wait for it to finish.',
  noSelection: 'Select at least one model.',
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
    })
  }
  return providers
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

function completedAvailableSelection(results: ReadonlyMap<string, Pick<ProbeResult, 'status'>>, stopKind: StopKind): Set<string> | null {
  return stopKind === null ? availableModelIds(results) : null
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

function RollcallPanel({ ctx, t }: { ctx: ClientContext; t: Translate }) {
  const [, bumpLocale] = useState<number>(0)
  const [catalogState, setCatalogState] = useState<CatalogState>({ status: 'loading', providers: [], error: null })
  const [providerId, setProviderId] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [query, setQuery] = useState('')
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle')
  const [results, setResults] = useState<Map<string, ProbeResult>>(() => new Map())
  const [notice, setNotice] = useState<ProbeNotice | null>(null)
  const [saveReady, setSaveReady] = useState(false)
  const [saveState, setSaveState] = useState<SaveState>({ status: 'idle' })
  const [loadTick, setLoadTick] = useState<number>(0)
  const [limits, setLimits] = useState({ concurrency: DEFAULT_CONCURRENCY, maxTokens: DEFAULT_MAX_TOKENS })
  const currentProviderRef = useRef<string | null>(null)
  const runTokenRef = useRef<number>(0)
  const batchRef = useRef<BatchHandle | null>(null)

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
        const current = currentProviderRef.current
        const chosen = providers.find(provider => provider.id === current)
          ?? providers.find(provider => provider.models.length > 0)
          ?? providers[0]
          ?? null
        currentProviderRef.current = chosen?.id ?? null
        setCatalogState({ status: 'ready', providers, error: null })
        setProviderId(chosen?.id ?? null)
        setSelectedIds(defaultSelection(chosen?.models ?? []))
        setQuery('')
        setResults(new Map())
        setNotice(null)
        setSaveReady(false)
        setSaveState({ status: 'idle' })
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
  }, [loadTick])

  useEffect(() => () => {
    runTokenRef.current += 1
    batchRef.current?.cancel()
    batchRef.current = null
  }, [])

  const providers = catalogState.providers
  const provider = providers.find(item => item.id === providerId) ?? null
  const models = provider?.models ?? []
  const visibleModels = filterModels(models, query)
  const selectedCount = models.filter(model => selectedIds.has(model.id)).length
  const selectedTargets = models.filter(model => selectedIds.has(model.id))
  const summary = countResults(results)
  const checking = phase === 'running'
  const saving = saveState.status === 'saving'
  const busy = checking || saving
  const loading = catalogState.status === 'loading'

  const clearOutcome = useCallback(() => {
    setResults(new Map())
    setNotice(null)
    setSaveReady(false)
    setSaveState({ status: 'idle' })
    setPhase('idle')
  }, [])

  const chooseProvider = useCallback((id: string) => {
    if (busy) return
    const next = providers.find(item => item.id === id) ?? null
    currentProviderRef.current = next?.id ?? null
    setProviderId(next?.id ?? null)
    setSelectedIds(defaultSelection(next?.models ?? []))
    setQuery('')
    clearOutcome()
  }, [busy, clearOutcome, providers])

  const toggleModel = useCallback((id: string) => {
    if (busy) return
    setSelectedIds((current) => {
      const next = new Set(current)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    clearOutcome()
  }, [busy, clearOutcome])

  const selectAll = useCallback(() => {
    if (busy) return
    setSelectedIds(new Set(models.map(model => model.id)))
    clearOutcome()
  }, [busy, clearOutcome, models])

  const clearAll = useCallback(() => {
    if (busy) return
    setSelectedIds(new Set())
    clearOutcome()
  }, [busy, clearOutcome])

  const startBatch = useCallback(() => {
    if (busy || provider === null || selectedTargets.length === 0) return
    const token = runTokenRef.current + 1
    runTokenRef.current = token
    const targets = selectedTargets.map(model => ({ id: model.id }))
    setResults(new Map<string, ProbeResult>(targets.map(model => [model.id, { status: 'queued' }])))
    setPhase('running')
    setNotice(null)
    setSaveReady(false)
    setSaveState({ status: 'idle' })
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
      const availableSelection = completedAvailableSelection(finalResults, batch.stopKind)
      if (availableSelection !== null) {
        setSelectedIds(availableSelection)
        setSaveReady(true)
      } else {
        setSaveReady(false)
      }
      setPhase('done')
      if (batchRef.current === batch) batchRef.current = null
    })
  }, [busy, limits.concurrency, provider, selectedTargets])

  const saveModels = useCallback(() => {
    if (busy || provider === null || phase !== 'done' || !saveReady || selectedTargets.length === 0) return
    const providerKey = provider.id
    const ids = selectedTargets.map(model => model.id)
    setSaveState({ status: 'saving' })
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
        setSaveReady(false)
        setSaveState({ status: 'saved', count })
      } catch (error: unknown) {
        const message = safeDetail((error as { message?: unknown } | null)?.message ?? String(error)) || 'Unknown error'
        setSaveState({ status: 'error', message })
      }
    })()
  }, [busy, phase, provider, saveReady, selectedTargets, t])

  const cancelBatch = useCallback(() => {
    batchRef.current?.cancel()
  }, [])

  const titleId = 'dmr-title'
  const noticeText = notice?.kind === 'stopped' ? t('stoppedNotice', { reason: reasonForCode(notice, t) }) : ''
  const showEmptyProviders = catalogState.status === 'ready' && providers.length === 0
  const canSave = phase === 'done' && saveReady && !busy && selectedTargets.length > 0
  const saveMessageText = saveState.status === 'saved'
    ? t('saveSuccess', { count: saveState.count ?? 0 })
    : saveState.status === 'error' ? t('saveFailed', { message: saveState.message ?? '' }) : ''
  const saveGuidance = saveState.status === 'saved'
    ? ''
    : phase !== 'done' ? t('saveHint')
      : !saveReady ? t('saveNeedsComplete')
        : selectedTargets.length === 0 ? t('saveNeedOne')
          : t('saveSummary', { count: selectedTargets.length })

  return h(React.Fragment, null,
    h('style', null, CSS),
    h('section', { className: 'dmr-card', 'aria-labelledby': titleId },
      h('header', { className: 'dmr-header' },
        h('div', { className: 'dmr-heading' },
          h('h2', { id: titleId, className: 'dmr-title' }, t('title')),
          h('p', { className: 'dmr-intro' }, t('intro')),
        ),
        h('button', {
          type: 'button',
          className: 'dmr-btn',
          disabled: loading || busy,
          onClick: () => { setLoadTick(value => value + 1) },
        }, t('refresh')),
      ),
      h('p', { className: 'dmr-scope' }, t('scopeNote')),
      providers.length > 0 ? h('div', { className: 'dmr-providerRow' },
        h('label', { className: 'dmr-field' },
          h('span', { className: 'dmr-fieldLabel' }, t('providerLabel')),
          h('select', {
            className: 'dmr-select',
            value: provider?.id ?? '',
            disabled: busy || loading,
            'aria-label': t('providerLabel'),
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => { chooseProvider(event.target.value) },
          }, providers.map(item => h('option', { key: item.id, value: item.id }, item.models.length > 0 ? `${item.name} (${item.models.length})` : item.name))),
        ),
      ) : null,
      loading && providers.length === 0 ? h('p', { className: 'dmr-message', role: 'status' }, t('loading')) : null,
      catalogState.status === 'error' ? h('p', { className: 'dmr-message dmr-message--error', role: 'alert' }, t('loadFailed', { message: catalogState.error || t('invalidCatalog') })) : null,
      showEmptyProviders ? h('p', { className: 'dmr-message' }, t('empty')) : null,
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
                h('button', { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: selectAll }, t('selectAll')),
                h('button', { type: 'button', className: 'dmr-btn dmr-btn--small', disabled: busy, onClick: clearAll }, t('clearAll')),
                h('span', { className: 'dmr-count' }, t('selectedCount', { selected: selectedCount, total: models.length })),
              ),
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
              !busy && selectedTargets.length === 0 && !(phase === 'done' && saveReady) ? h('p', { className: 'dmr-inlineHint' }, t('noSelection')) : null,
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

const CSS = `
.dmr-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  box-sizing: border-box;
  width: 100%;
  padding: 20px;
  color: var(--dsw-alias-label-primary);
  background: var(--dsw-alias-bg-layer-1);
  border: 0.5px solid var(--dsw-alias-border-l2);
  border-radius: 12px;
  font: inherit;
  font-size: 13px;
  line-height: 20px;
}
.dmr-card *, .dmr-card *::before, .dmr-card *::after { box-sizing: border-box; }
.dmr-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
.dmr-heading { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.dmr-title { margin: 0; font-size: 16px; line-height: 24px; font-weight: 600; color: var(--dsw-alias-label-primary); }
.dmr-intro { margin: 0; color: var(--dsw-alias-label-secondary); }
.dmr-scope { margin: 0; padding: 10px 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 8px; font-size: 12px; line-height: 18px; }
.dmr-providerRow { display: flex; flex-wrap: wrap; gap: 8px; align-items: flex-end; }
.dmr-field { display: flex; flex-direction: column; gap: 4px; flex: 1 1 220px; min-width: 0; }
.dmr-fieldLabel { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; font-weight: 500; }
.dmr-select, .dmr-input { width: 100%; height: 34px; padding: 0 10px; color: var(--dsw-alias-label-primary); background: var(--dsw-alias-bg-base); border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; font: inherit; accent-color: var(--dsw-alias-brand-primary); }
.dmr-input { flex: 1 1 180px; min-width: 120px; }
.dmr-select:focus-visible, .dmr-input:focus-visible, .dmr-btn:focus-visible, .dmr-check:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.dmr-select:disabled, .dmr-input:disabled { opacity: 0.55; cursor: default; }
.dmr-btn { display: inline-flex; align-items: center; justify-content: center; gap: 6px; flex: none; height: 34px; padding: 0 13px; color: var(--dsw-alias-label-primary); background: transparent; border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 8px; font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; }
.dmr-btn:hover:not(:disabled) { background: var(--dsw-alias-bg-layer-2); }
.dmr-btn:disabled { opacity: 0.5; cursor: default; }
.dmr-btn--small { height: 30px; padding: 0 10px; font-size: 12px; }
.dmr-btn--primary { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.dmr-btn--primary:hover:not(:disabled) { background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, transparent); }
.dmr-message { margin: 0; padding: 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-base); border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.dmr-message--error { color: var(--dsw-alias-state-error-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, transparent); }
.dmr-message--success { color: var(--dsw-alias-state-success-primary); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 36%, transparent); }
.dmr-saveHint { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
.dmr-modelToolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dmr-count { margin-left: auto; color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dmr-modelList { list-style: none; margin: 0; padding: 0; max-height: 340px; overflow-y: auto; background: var(--dsw-alias-bg-base); border: 0.5px solid var(--dsw-alias-border-l1); border-radius: 8px; }
.dmr-modelRow { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 9px 12px; border-top: 0.5px solid var(--dsw-alias-border-l1); }
.dmr-modelRow:first-child { border-top: none; }
.dmr-modelLabel { display: flex; align-items: flex-start; gap: 10px; min-width: 0; flex: 1 1 auto; cursor: pointer; }
.dmr-check { flex: none; width: 16px; height: 16px; margin: 2px 0 0; accent-color: var(--dsw-alias-brand-primary); cursor: pointer; }
.dmr-check:disabled { cursor: default; }
.dmr-modelText { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.dmr-modelIdentity { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-width: 0; }
.dmr-modelId { min-width: 0; overflow-wrap: anywhere; font-family: ui-monospace, SFMono-Regular, Consolas, 'Liberation Mono', monospace; font-size: 12px; line-height: 20px; font-weight: 500; color: var(--dsw-alias-label-primary); }
.dmr-modelName { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 20px; overflow-wrap: anywhere; }
.dmr-tag { padding: 0 6px; color: var(--dsw-alias-label-secondary); border: 0.5px solid var(--dsw-alias-border-l2); border-radius: 999px; font-size: 11px; line-height: 17px; white-space: nowrap; }
.dmr-resultDetail { color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; overflow-wrap: anywhere; }
.dmr-rowStatus { flex: none; padding-top: 1px; }
.dmr-badge { display: inline-flex; align-items: center; gap: 5px; padding: 1px 8px; color: var(--dsw-alias-label-secondary); border: 1px solid color-mix(in srgb, currentColor 36%, transparent); border-radius: 999px; background: color-mix(in srgb, currentColor 8%, transparent); font-size: 12px; line-height: 18px; font-weight: 500; white-space: nowrap; }
.dmr-dot { width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.dmr-tone--available { color: var(--dsw-alias-state-success-primary); }
.dmr-tone--unavailable { color: var(--dsw-alias-state-error-primary); }
.dmr-tone--inconclusive { color: var(--dsw-alias-state-warn-primary); }
.dmr-tone--running { color: var(--dsw-alias-brand-primary); }
.dmr-tone--running .dmr-dot { animation: dmr-pulse 1.1s ease-in-out infinite; }
.dmr-tone--queued, .dmr-tone--skipped, .dmr-tone--unselected { color: var(--dsw-alias-label-secondary); }
@keyframes dmr-pulse { 0%, 100% { opacity: 0.35; } 50% { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .dmr-tone--running .dmr-dot { animation: none; } }
.dmr-noMatches { padding: 14px 12px; color: var(--dsw-alias-label-secondary); text-align: center; }
.dmr-notice { margin: 0; padding: 10px 12px; color: var(--dsw-alias-state-error-primary); background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 8%, transparent); border: 0.5px solid color-mix(in srgb, var(--dsw-alias-state-error-primary) 36%, transparent); border-radius: 8px; font-size: 12px; line-height: 18px; }
.dmr-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
.dmr-progressWrap { display: flex; align-items: center; gap: 8px; flex: 1 1 180px; min-width: 140px; }
.dmr-progress { flex: 1 1 auto; height: 6px; accent-color: var(--dsw-alias-brand-primary); }
.dmr-progressText { color: var(--dsw-alias-label-secondary); font-size: 12px; white-space: nowrap; }
.dmr-inlineHint { margin: -6px 0 0; color: var(--dsw-alias-label-secondary); font-size: 12px; }
.dmr-summary { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 12px; padding-top: 2px; font-size: 12px; line-height: 18px; }
.dmr-summaryTitle { color: var(--dsw-alias-label-secondary); font-weight: 500; }
.dmr-summaryItem { font-weight: 500; }
.dmr-cost { margin: 0; color: var(--dsw-alias-label-secondary); font-size: 12px; line-height: 18px; }
@media (max-width: 560px) {
  .dmr-card { padding: 16px; }
  .dmr-modelRow { flex-wrap: wrap; gap: 6px; }
  .dmr-rowStatus { padding-left: 26px; }
  .dmr-count { margin-left: 0; width: 100%; }
}
`


export const inject = ['slots', 'locale'] as const

export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'dsh-model-rollcall: dictionaries')
  const t = ctx.locale.bind(NS)
  const Slot = (): unknown => h(RollcallPanel, { ctx, t })
  ctx.slots.inject('settings.models.footer', () => ctx.slots.register({
    name: 'settings.models.footer',
    id: 'dsh-model-rollcall',
    order: 10,
  }, Slot))
}

export const __testing = {
  createProbeBatch,
  normalizeProbePayload,
  normalizeProviders,
  defaultSelection,
  filterModels,
  countResults,
  availableModelIds,
  completedAvailableSelection,
  reasonForCode,
  describeResult,
  dictionaries: { zh: ZH, en: EN },
  API_ROOT,
  CONCURRENCY: DEFAULT_CONCURRENCY,
}
