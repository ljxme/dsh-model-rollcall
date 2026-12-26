import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

function loadClientPlugin() {
  let definition
  const browserWindow = { __ModuleLoader__: { load(value) { definition = value } } }
  const run = new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))
  run(browserWindow)
  const ReactLike = {
    createElement: () => null,
    Fragment: 'Fragment',
    useState() {},
    useEffect() {},
    useRef() {},
    useCallback() {},
  }
  const plugin = definition.factory((id) => {
    assert.equal(id, 'react')
    return ReactLike
  })
  return { definition, plugin }
}

const { definition, plugin } = loadClientPlugin()
const testing = plugin.__testing
const { createProbeBatch, normalizeProbePayload, normalizeProviders, defaultSelection, filterModels, countResults, availableModelIds, mergeRefreshedModels, retainedSelection, providerCardTarget, canSaveModels, reasonForCode, describeResult, dictionaries, PANEL_STYLES, PROVIDER_CARD_SLOT, KNOWN_PROVIDER_NAMESPACES, API_ROOT, CONCURRENCY } = testing

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

function jsonResponse(payload, status = 200) {
  return { ok: status >= 200 && status < 300, status, async json() { return payload } }
}

test('client loader registers the package id and pure plugin face', () => {
  assert.equal(definition.id, 'dsh-model-rollcall')
  assert.deepEqual(plugin.inject, ['slots', 'locale'])
  assert.equal(typeof plugin.apply, 'function')
  assert.equal(API_ROOT, '/dsh-model-rollcall')
  assert.equal(CONCURRENCY, 3)
})

test('panel styles live in a standalone stylesheet imported by the client entry and bundled unchanged', () => {
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const build = readFileSync(new URL('../scripts/build.mjs', import.meta.url), 'utf8')
  assert.equal(PANEL_STYLES, stylesheet, 'the built client receives the stylesheet as text without rewriting it')
  assert.match(source, /^import PANEL_STYLES from '\.\/styles\.css'$/m)
  assert.equal((source.match(/h\('style', null, PANEL_STYLES\)/g) ?? []).length, 1)
  assert.equal(source.includes('.dmr-card {'), false, 'component logic no longer embeds CSS rules')
  assert.equal(source.includes('@keyframes'), false)
  assert.match(build, /loader: \{ '\.css': 'text' \}/)
  for (const rule of ['.dmr-card {', '.dmr-input:focus-visible', '@keyframes dmr-pulse', '@media (prefers-reduced-motion: reduce)', '@media (max-width: 560px)']) {
    assert.ok(stylesheet.includes(rule), rule)
  }
  for (const retired of ['.dmr-providerRow', '.dmr-select', '.dmr-fieldLabel']) {
    assert.equal(stylesheet.includes(retired), false, `${retired} belonged to the removed global provider selector`)
  }
  assert.match(source, /setSelectedIds\(availableModelIds\(finalResults\)\)/, 'every terminal batch applies the available-only selection')
  assert.equal(source.includes('completedAvailableSelection'), false)
})

test('zh and en dictionaries have identical, non-empty keys', () => {
  const zhKeys = Object.keys(dictionaries.zh).sort()
  const enKeys = Object.keys(dictionaries.en).sort()
  assert.deepEqual(zhKeys, enKeys)
  assert.ok(zhKeys.length > 50)
  for (const key of zhKeys) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
    assert.ok(dictionaries.zh[key].length > 0, `zh.${key}`)
    assert.ok(dictionaries.en[key].length > 0, `en.${key}`)
    const zhParams = [...dictionaries.zh[key].matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    const enParams = [...dictionaries.en[key].matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort()
    assert.deepEqual(zhParams, enParams, `placeholder mismatch in ${key}`)
  }
  assert.equal(dictionaries.zh.start, '检测可用模型')
  assert.match(dictionaries.zh.scopeNote, /只有点击“保存到提供商”才会更新/)
  assert.match(dictionaries.en.scopeNote, /Only Save to provider updates/)
})

test('apply registers keyed provider-card slots for official and catalog-discovered adapter namespaces', async () => {
  const localeRegistrations = []
  const slotRegistrations = []
  const disposers = []
  let unregisterLocale = false
  const originalFetch = globalThis.fetch
  const ctx = {
    effect(factory) {
      const dispose = factory()
      disposers.push(() => { unregisterLocale = true; dispose() })
    },
    locale: {
      register(ns, dicts) {
        localeRegistrations.push([ns, dicts])
        return () => {}
      },
      bind(ns) {
        assert.equal(ns, 'dsh-model-rollcall')
        return key => key
      },
    },
    slots: {
      inject(name, callback) {
        assert.equal(name, PROVIDER_CARD_SLOT)
        const dispose = callback()
        if (typeof dispose === 'function') disposers.push(dispose)
      },
      register(options, component) {
        const entry = { options, component, disposed: false }
        slotRegistrations.push(entry)
        return () => { entry.disposed = true }
      },
    },
  }
  globalThis.fetch = async (url) => {
    assert.equal(url, `${API_ROOT}/catalog`)
    return {
      ok: true,
      async json() {
        return { ok: true, providers: [{ namespace: 'llm-pi-ai' }, { namespace: 'llm-deepseek-api-key' }, { namespace: 'custom-editable-adapter' }, { namespace: 'llm-pi-ai' }, { namespace: '' }, {}] }
      },
    }
  }
  try {
    plugin.apply(ctx)
    await new Promise(resolve => setTimeout(resolve, 0))
  } finally {
    globalThis.fetch = originalFetch
  }
  assert.equal(localeRegistrations.length, 1)
  assert.equal(localeRegistrations[0][0], 'dsh-model-rollcall')
  assert.equal(localeRegistrations[0][1].zh, dictionaries.zh)
  assert.equal(localeRegistrations[0][1].en, dictionaries.en)
  assert.equal(PROVIDER_CARD_SLOT, 'settings.models.provider-card')
  assert.deepEqual([...KNOWN_PROVIDER_NAMESPACES], ['llm-pi-ai', 'llm-deepseek-api-key'])
  assert.deepEqual(slotRegistrations.map(entry => entry.options), [
    { name: 'settings.models.provider-card', key: 'llm-pi-ai' },
    { name: 'settings.models.provider-card', key: 'llm-deepseek-api-key' },
    { name: 'settings.models.provider-card', key: 'custom-editable-adapter' },
  ])
  assert.equal(slotRegistrations.every(entry => typeof entry.component === 'function'), true)
  assert.equal(slotRegistrations.some(entry => entry.options.name === 'settings.models.footer'), false)
  assert.equal(slotRegistrations[0].component({ configured: false, provider: { provider: 'relay' } }), null, 'unsaved drafts do not render the panel')
  for (const dispose of disposers.reverse()) dispose()
  assert.equal(unregisterLocale, true)
  assert.equal(slotRegistrations.every(entry => entry.disposed), true)
})

test('provider cards map only configured directory rows to their own provider id', () => {
  assert.equal(providerCardTarget(null), null)
  assert.equal(providerCardTarget(undefined), null)
  assert.equal(providerCardTarget({ configured: false, provider: { provider: 'relay' } }), null)
  assert.equal(providerCardTarget({ configured: 'yes', provider: { provider: 'relay' } }), null)
  assert.equal(providerCardTarget({ configured: true }), null)
  assert.equal(providerCardTarget({ configured: true, provider: { provider: '' } }), null)
  assert.equal(providerCardTarget({ configured: true, provider: { provider: 42 } }), null)
  assert.equal(providerCardTarget({ configured: true, provider: { provider: 'relay', displayName: 'Relay', active: true }, keyConfigured: false }), 'relay')
})

test('defaultSelection checks chat-like models only and filterModels searches id, name, and description', () => {
  const models = [
    { id: 'a', name: 'Alpha Chat', nonChat: false },
    { id: 'b', name: 'Text Embedding', nonChat: true },
    { id: 'c', name: 'Gamma', nonChat: false, description: 'vision capable' },
  ]
  assert.deepEqual([...defaultSelection(models)], ['a', 'c'])
  assert.deepEqual(defaultSelection(models.filter(model => model.nonChat)).size, 0)
  assert.deepEqual(defaultSelection(null).size, 0)
  assert.deepEqual(filterModels(models, '').map(model => model.id), ['a', 'b', 'c'])
  assert.deepEqual(filterModels(models, '  ALPHA ').map(model => model.id), ['a'])
  assert.deepEqual(filterModels(models, 'embedding').map(model => model.id), ['b'])
  assert.deepEqual(filterModels(models, 'VISION').map(model => model.id), ['c'])
  assert.deepEqual(filterModels(models, 'zzz'), [])
})

test('normalizeProviders drops malformed, duplicate, and non-editable rows and models without inventing capabilities', () => {
  const providers = normalizeProviders([
    null,
    { id: '' },
    { id: 'p', name: 'Provider P', savable: true, namespace: 'llm-pi-ai', models: [{ id: 'm1', name: 'M1' }, { id: 'm1', name: 'duplicate' }, { id: '' }, null, { id: 'embedding-1', name: 'Embed', description: 'vec', nonChat: true }] },
    { id: 'p', name: 'duplicate provider', savable: true },
    { id: 'broken', error: 'could not list', savable: true },
    { id: 'workbuddy', name: 'WorkBuddy', models: [{ id: 'managed-model' }] },
    { id: 'account', name: 'DeepSeek Account', models: [], savable: false },
    { id: 'string-flag', name: 'String flag', models: [], savable: 'yes' },
  ])
  assert.equal(providers.length, 2)
  assert.equal(providers[0].id, 'p')
  assert.equal(providers[0].namespace, 'llm-pi-ai')
  assert.deepEqual(providers[0].models, [
    { id: 'm1', name: 'M1', nonChat: false },
    { id: 'embedding-1', name: 'Embed', description: 'vec', nonChat: true },
  ])
  assert.equal(providers[1].name, 'broken')
  assert.deepEqual(providers[1].models, [])
  assert.equal(providers[1].error, 'could not list')
  assert.equal('savable' in providers[0], false)
  assert.deepEqual(normalizeProviders('not an array'), [])
  assert.deepEqual(normalizeProviders([{ id: 'only-managed', name: 'Managed', models: [] }]), [])
})

test('probe results check only available models and uncheck every other verdict', () => {
  const results = new Map([
    ['a', { status: 'available' }],
    ['b', { status: 'unavailable' }],
    ['c', { status: 'inconclusive' }],
    ['d', { status: 'available' }],
    ['e', { status: 'skipped' }],
    ['f', { status: 'unselected' }],
    ['g', { status: 'queued' }],
    ['h', { status: 'running' }],
  ])
  assert.deepEqual([...availableModelIds(results)], ['a', 'd'])
  assert.deepEqual([...availableModelIds(new Map())], [])
  assert.deepEqual([...availableModelIds(new Map([['a', { status: 'unavailable' }], ['b', { status: 'inconclusive' }], ['c', { status: 'skipped' }]]))], [])
})

test('refreshing merges the full catalog without overwriting tuned metadata or auto-checking restored models', () => {
  const existing = [
    { id: 'saved', name: 'My Tuned Name', description: 'My notes', nonChat: false },
    { id: 'removed-before', name: 'Removed Before', nonChat: false },
  ]
  const merged = mergeRefreshedModels('relay', 'Relay', existing, [
    { id: 'saved', name: 'Official Saved Name', description: 'Server description', nonChat: false },
    { id: 'restored-chat', name: 'Restored Chat', nonChat: false },
    { id: 'restored-chat', name: 'Duplicate' },
    { id: 'text-embedding-3-small', name: 'Embedding', nonChat: true },
    { id: '' },
    null,
  ])
  assert.deepEqual(merged, [
    { id: 'saved', name: 'My Tuned Name', description: 'My notes', nonChat: false },
    { id: 'restored-chat', name: 'Restored Chat', nonChat: false },
    { id: 'text-embedding-3-small', name: 'Embedding', nonChat: true },
  ])
  assert.deepEqual([...retainedSelection(new Set(['saved', 'removed-before']), merged)], ['saved'])
  assert.deepEqual([...retainedSelection(new Set(['saved', 'restored-chat']), merged)], ['saved', 'restored-chat'])
  assert.deepEqual([...retainedSelection(new Set(['removed-before']), merged)], [])
  assert.deepEqual(mergeRefreshedModels('relay', 'Relay', existing, [{ id: 'new-chat', name: '', nonChat: false }]), [
    { id: 'new-chat', name: 'new-chat', nonChat: false },
  ])
  assert.deepEqual(mergeRefreshedModels('relay', 'Relay', existing, 'invalid'), [])
})

test('save eligibility depends only on a loaded provider, an idle panel, and a nonempty selection', () => {
  assert.equal(canSaveModels(true, false, false, 3), true, 'a completed check is not required')
  assert.equal(canSaveModels(true, false, false, 1), true)
  assert.equal(canSaveModels(true, false, false, 0), false, 'DSH cannot persist a truly empty model list')
  assert.equal(canSaveModels(false, false, false, 3), false, 'no provider is selected')
  assert.equal(canSaveModels(true, true, false, 3), false, 'a probe or save is in flight')
  assert.equal(canSaveModels(true, false, true, 3), false, 'the catalog is still loading')
})

test('save UI copy is localized, scoped to settings-editable providers, and warns that saving replaces the list', () => {
  assert.equal(dictionaries.zh.save, '保存到提供商')
  assert.equal(dictionaries.en.save, 'Save to provider')
  assert.match(dictionaries.zh.saveSuccess, /已保存 \{count\} 个模型/)
  assert.match(dictionaries.zh.saveSummary, /未勾选的模型会从此列表移除/)
  assert.match(dictionaries.en.saveSummary, /unchecked models will be removed/)
  assert.match(dictionaries.zh.saveHint, /随时将当前勾选的模型保存/)
  assert.match(dictionaries.zh.saveHint, /检测只用于辅助筛选/)
  assert.match(dictionaries.en.saveHint, /at any time/)
  assert.match(dictionaries.en.saveHint, /never save automatically/)
  assert.match(dictionaries.zh.saveNeedOne, /DSH 不支持保存真正的空模型列表/)
  assert.match(dictionaries.zh.saveNeedOne, /pi-ai 会将空列表恢复为内置目录/)
  assert.match(dictionaries.en.saveNeedOne, /DSH cannot save a truly empty model list/)
  assert.match(dictionaries.en.saveNeedOne, /pi-ai treats an empty list as restoring its built-in catalog/)
  for (const retired of ['saveUnavailable', 'saveNeedsComplete', 'noSelection']) {
    assert.equal(retired in dictionaries.zh, false, retired)
    assert.equal(retired in dictionaries.en, false, retired)
  }
  assert.equal(dictionaries.zh.refresh, '重新载入')
  assert.equal(dictionaries.zh.refreshModels, '刷新模型')
  assert.equal(dictionaries.zh.refreshingModels, '正在刷新…')
  assert.match(dictionaries.zh.refreshModelsHint, /完整模型目录/)
  assert.match(dictionaries.zh.refreshModelsHint, /不会修改已保存设置/)
  assert.match(dictionaries.zh.refreshSuccess, /共 \{count\} 个模型/)
  assert.match(dictionaries.zh.refreshFailed, /刷新完整模型列表失败/)
  assert.match(dictionaries.en.refreshModels, /Refresh models/)
  assert.match(dictionaries.en.refreshModelsHint, /complete model catalog/)
  assert.match(dictionaries.en.refreshSuccess, /\{count\} models/)
  assert.match(dictionaries.en.refreshFailed, /Could not refresh the full model list/)
  for (const key of ['refreshErrorUnavailable', 'refreshErrorEmpty', 'refreshErrorSettings', 'refreshErrorFailed']) {
    assert.equal(typeof dictionaries.zh[key], 'string', `zh.${key}`)
    assert.equal(typeof dictionaries.en[key], 'string', `en.${key}`)
  }
  for (const retired of ['saveUnavailable', 'saveNeedsComplete', 'noSelection', 'providerLabel', 'empty']) {
    assert.equal(retired in dictionaries.zh, false, retired)
    assert.equal(retired in dictionaries.en, false, retired)
  }
  assert.match(dictionaries.zh.scopeNote, /当前提供商/)
  assert.match(dictionaries.zh.scopeNote, /模型列表可在 DSH 设置中编辑/)
  assert.match(dictionaries.zh.scopeNote, /只有点击“保存到提供商”才会更新该提供商的模型列表/)
  assert.match(dictionaries.en.scopeNote, /this provider/i)
  assert.match(dictionaries.en.scopeNote, /editable in DSH settings/)
  assert.match(dictionaries.en.scopeNote, /Only Save to provider updates this provider/)
  assert.match(dictionaries.zh.providerUnavailable, /先保存提供商/)
  assert.match(dictionaries.en.providerUnavailable, /Save the provider first/)
  assert.match(dictionaries.zh.reasonUnexpectedContent, /ROLLCALL_OK/)
  assert.match(dictionaries.en.reasonUnexpectedContent, /ROLLCALL_OK/)
})

test('normalizeProbePayload accepts only the three Host verdicts and bounds all fields', () => {
  const available = normalizeProbePayload({
    ok: true,
    provider: 'p',
    model: 'm',
    status: 'available',
    code: 'OK',
    providerWide: true,
    attempts: 2,
    latencyMs: 832.6,
    firstTokenMs: 412.4,
    usage: { inputTokens: 5.4, outputTokens: 1, totalTokens: 6 },
    detail: 123,
  })
  assert.deepEqual(available, {
    status: 'available',
    code: 'OK',
    providerWide: false,
    attempts: 2,
    latencyMs: 833,
    firstTokenMs: 412,
    usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 },
  })

  const quota = normalizeProbePayload({ status: 'unavailable', code: 'QUOTA', providerWide: true, attempts: 1, latencyMs: 30, detail: '  no\u0000 credit  ', extra: 'ignored' })
  assert.equal(quota.providerWide, true)
  assert.equal(quota.detail, 'no credit')
  assert.equal('extra' in quota, false)

  const inconclusive = normalizeProbePayload({ status: 'inconclusive', code: 'TIMEOUT', providerWide: true, attempts: -3, latencyMs: Infinity, firstTokenMs: -8 })
  assert.equal(inconclusive.providerWide, false)
  assert.equal(inconclusive.attempts, 1)
  assert.equal(inconclusive.latencyMs, 0)
  assert.equal(inconclusive.firstTokenMs, 0)
  const missingTiming = normalizeProbePayload({ status: 'available', code: 'OK', latencyMs: 30, firstTokenMs: 'fast' })
  assert.equal('firstTokenMs' in missingTiming, false)

  for (const bad of [null, {}, { status: 'ok' }, { status: 'skipped' }, { status: 'error' }]) {
    const normalized = normalizeProbePayload(bad)
    assert.equal(normalized.status, 'inconclusive')
    assert.equal(normalized.code, 'INVALID_RESPONSE')
  }
})

test('countResults tracks progress and terminal buckets', () => {
  const counts = countResults(new Map([
    ['a', { status: 'queued' }],
    ['b', { status: 'running' }],
    ['c', { status: 'available' }],
    ['d', { status: 'unavailable' }],
    ['e', { status: 'inconclusive' }],
    ['f', { status: 'skipped', reason: 'stopped' }],
  ]))
  assert.deepEqual(counts, { total: 6, done: 4, available: 1, unavailable: 1, inconclusive: 1, skipped: 1 })
})

test('createProbeBatch bounds concurrency, reports progress per model, and posts only provider and model', async () => {
  const models = Array.from({ length: 7 }, (_, index) => ({ id: `m${index}` }))
  const updates = []
  const requests = []
  let active = 0
  let maxActive = 0
  const fetchImpl = async (url, options) => {
    active += 1
    maxActive = Math.max(maxActive, active)
    requests.push({ url, options })
    await new Promise(resolve => setTimeout(resolve, 4))
    active -= 1
    const body = JSON.parse(options.body)
    return jsonResponse({ ok: true, status: 'available', code: 'OK', providerWide: false, attempts: 1, latencyMs: 12, provider: body.provider, model: body.model })
  }
  const batch = createProbeBatch({ providerId: 'demo', models, fetchImpl, onUpdate: (id, result) => updates.push([id, result.status]) })
  const final = await batch.promise
  assert.equal(requests.length, 7)
  assert.equal(maxActive, 3)
  assert.equal(batch.stopKind, null)
  assert.equal(final.size, 7)
  assert.ok([...final.values()].every(result => result.status === 'available'))
  assert.equal(updates.filter(([, status]) => status === 'running').length, 7)
  assert.equal(updates.filter(([, status]) => status === 'available').length, 7)
  for (const { url, options } of requests) {
    assert.equal(url, '/dsh-model-rollcall/probe')
    assert.equal(options.method, 'POST')
    assert.equal(options.signal instanceof AbortSignal, true)
    assert.deepEqual(Object.keys(JSON.parse(options.body)).sort(), ['model', 'provider'])
  }
  assert.deepEqual(new Set(requests.map(request => JSON.parse(request.options.body).model)), new Set(models.map(model => model.id)))
})

test('a model-specific unavailability does not stop the rest of the batch', async () => {
  const fetchImpl = async (url, options) => {
    const { model } = JSON.parse(options.body)
    if (model === 'missing') {
      return jsonResponse({ ok: true, status: 'unavailable', code: 'UNKNOWN_MODEL', providerWide: false, attempts: 1, latencyMs: 20, detail: 'no such model' })
    }
    if (model === 'limited') {
      return jsonResponse({ ok: true, status: 'inconclusive', code: 'RATE_LIMIT', providerWide: false, attempts: 2, latencyMs: 900, detail: 'slow down' })
    }
    return jsonResponse({ ok: true, status: 'available', code: 'OK', providerWide: false, attempts: 1, latencyMs: 30 })
  }
  const batch = createProbeBatch({ providerId: 'demo', models: [{ id: 'good' }, { id: 'missing' }, { id: 'limited' }, { id: 'good2' }], fetchImpl })
  const final = await batch.promise
  assert.equal(batch.stopKind, null)
  assert.equal(final.get('good').status, 'available')
  assert.equal(final.get('good2').status, 'available')
  assert.equal(final.get('missing').status, 'unavailable')
  assert.equal(final.get('missing').code, 'UNKNOWN_MODEL')
  assert.equal(final.get('limited').status, 'inconclusive')
  assert.equal(final.get('limited').attempts, 2)
})

test('a provider-wide failure aborts in-flight work and marks queued models as skipped', async () => {
  const calls = []
  const fetchImpl = (url, options) => {
    const { model } = JSON.parse(options.body)
    calls.push(model)
    if (model === 'quota') {
      return Promise.resolve(jsonResponse({ ok: true, status: 'unavailable', code: 'QUOTA', providerWide: true, attempts: 1, latencyMs: 25, detail: 'insufficient balance' }))
    }
    return new Promise((resolve, reject) => {
      const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (options.signal.aborted) abort()
      else options.signal.addEventListener('abort', abort, { once: true })
    })
  }
  const updates = []
  const batch = createProbeBatch({
    providerId: 'demo',
    models: ['quota', 'in-flight', 'queued-1', 'queued-2'].map(id => ({ id })),
    fetchImpl,
    concurrency: 2,
    onUpdate: (id, result) => updates.push([id, result.status, result.reason]),
  })
  const final = await batch.promise
  assert.equal(batch.stopKind, 'provider')
  assert.deepEqual(calls, ['quota', 'in-flight'])
  assert.equal(final.get('quota').status, 'unavailable')
  assert.equal(final.get('quota').providerWide, true)
  assert.equal(final.get('in-flight').status, 'skipped')
  assert.equal(final.get('in-flight').reason, 'stopped')
  assert.equal(final.get('queued-1').status, 'skipped')
  assert.equal(final.get('queued-1').reason, 'stopped')
  assert.equal(final.get('queued-2').reason, 'stopped')
  assert.equal(updates.some(([id, status]) => id === 'queued-2' && status === 'running'), false)
})

test('user cancellation aborts active fetches and never reports them as available', async () => {
  const calls = []
  const fetchImpl = (url, options) => {
    calls.push(JSON.parse(options.body).model)
    return new Promise((resolve, reject) => {
      const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (options.signal.aborted) abort()
      else options.signal.addEventListener('abort', abort, { once: true })
    })
  }
  const batch = createProbeBatch({ providerId: 'demo', models: ['a', 'b', 'c', 'd'].map(id => ({ id })), fetchImpl, concurrency: 2 })
  await tick()
  batch.cancel()
  batch.cancel()
  const final = await batch.promise
  assert.equal(batch.stopKind, 'user')
  assert.deepEqual(calls, ['a', 'b'])
  for (const id of ['a', 'b', 'c', 'd']) {
    assert.equal(final.get(id).status, 'skipped')
    assert.equal(final.get(id).reason, 'cancelled')
  }
})

test('HTTP and transport failures are inconclusive per model and do not poison other rows', async () => {
  const fetchImpl = async (url, options) => {
    const { model } = JSON.parse(options.body)
    if (model === 'offline') throw new TypeError('Failed to fetch')
    if (model === 'rejected') return jsonResponse({ ok: false, error: { code: 'PROVIDER_NOT_FOUND', message: 'Provider vanished.' } }, 404)
    if (model === 'garbled') return { ok: true, status: 200, async json() { throw new SyntaxError('bad json') } }
    if (model === 'weird') return jsonResponse({ ok: true, status: 'something-new' })
    return jsonResponse({ ok: true, status: 'available', code: 'OK', attempts: 1, latencyMs: 15 })
  }
  const batch = createProbeBatch({ providerId: 'demo', models: ['offline', 'rejected', 'garbled', 'weird', 'healthy'].map(id => ({ id })), fetchImpl })
  const final = await batch.promise
  assert.equal(batch.stopKind, null)
  assert.equal(final.get('healthy').status, 'available')
  assert.deepEqual([final.get('offline').status, final.get('offline').code, final.get('offline').detail], ['inconclusive', 'REQUEST_FAILED', 'Failed to fetch'])
  assert.deepEqual([final.get('rejected').status, final.get('rejected').code, final.get('rejected').detail], ['inconclusive', 'PROVIDER_NOT_FOUND', 'Provider vanished.'])
  assert.deepEqual([final.get('garbled').status, final.get('garbled').code], ['inconclusive', 'HTTP_200'])
  assert.deepEqual([final.get('weird').status, final.get('weird').code], ['inconclusive', 'INVALID_RESPONSE'])
})

test('reasonForCode explains common results without exposing the raw provider error for classified failures', () => {
  const t = (key, params = {}) => dictionaries.zh[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.equal(reasonForCode({ code: 'AUTH', providerWide: true }, t), dictionaries.zh.reasonAuth)
  assert.equal(reasonForCode({ code: 'AUTH', providerWide: false }, t), dictionaries.zh.reasonForbidden)
  assert.equal(reasonForCode({ code: 'HTTP_403', providerWide: false }, t), dictionaries.zh.reasonForbidden)
  assert.equal(reasonForCode({ code: 'QUOTA', providerWide: true }, t), dictionaries.zh.reasonQuota)
  assert.equal(reasonForCode({ code: 'RATE_LIMIT' }, t), dictionaries.zh.reasonRateLimit)
  assert.equal(reasonForCode({ code: 'TIMEOUT' }, t), dictionaries.zh.reasonTimeout)
  assert.equal(reasonForCode({ code: 'HTTP_503' }, t), dictionaries.zh.reasonServer)
  assert.equal(reasonForCode({ code: 'TRANSPORT' }, t), dictionaries.zh.reasonTransport)
  assert.equal(reasonForCode({ code: 'EMPTY_RESPONSE' }, t), dictionaries.zh.reasonMalformed)
  assert.equal(reasonForCode({ code: 'CONTENT_REFUSED' }, t), dictionaries.zh.reasonContentRefused)
  assert.equal(reasonForCode({ code: 'UNEXPECTED_CONTENT' }, t), dictionaries.zh.reasonUnexpectedContent)
  assert.match(reasonForCode({ code: 'UNEXPECTED_CONTENT' }, t), /ROLLCALL_OK/)
  assert.equal(reasonForCode({ code: 'UNKNOWN_MODEL', detail: 'secret-ish raw' }, t), dictionaries.zh.reasonModelMissing)
  assert.equal(reasonForCode({ code: 'HTTP_404' }, t), dictionaries.zh.reasonModelMissing)
  assert.equal(reasonForCode({ code: 'INVALID_REQUEST', detail: 'bad max_tokens' }, t), '上游拒绝了探测请求：bad max_tokens')
  assert.equal(reasonForCode({ code: 'REQUEST_FAILED', detail: 'Failed to fetch' }, t), '插件接口请求失败：Failed to fetch')
  assert.equal(reasonForCode({ code: 'PI_AI_ERROR', detail: 'upstream reset' }, t), 'upstream reset')
  assert.equal(reasonForCode({ code: 'MYSTERY' }, t), '未能判定（MYSTERY）。')
  assert.equal(reasonForCode({ status: 'unavailable', code: 'UNKNOWN', providerWide: false }, t), dictionaries.zh.reasonModelMissing)
})

test('describeResult shows first-token latency, total latency, retries, and token usage only when meaningful', () => {
  const t = (key, params = {}) => dictionaries.zh[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.equal(describeResult({ status: 'available', code: 'OK', latencyMs: 842, attempts: 1 }, t), '总耗时 842 ms')
  assert.equal(describeResult({ status: 'available', code: 'OK', firstTokenMs: 320, latencyMs: 1200, attempts: 2, usage: { inputTokens: 8, outputTokens: 1, totalTokens: 9 } }, t), '首字延迟 320 ms · 总耗时 1200 ms · 经过 2 次尝试 · 9 tokens')
  assert.equal(describeResult({ status: 'available', code: 'OK', firstTokenMs: 0, latencyMs: 300, attempts: 1, usage: { inputTokens: 5, outputTokens: 1 } }, t), '首字延迟 0 ms · 总耗时 300 ms · 6 tokens')
  assert.equal(describeResult({ status: 'unavailable', code: 'CONTENT_REFUSED', providerWide: false, latencyMs: 300, attempts: 1 }, t), dictionaries.zh.reasonContentRefused)
  assert.equal(describeResult({ status: 'unavailable', code: 'UNEXPECTED_CONTENT', providerWide: false, latencyMs: 300, attempts: 1 }, t), dictionaries.zh.reasonUnexpectedContent)
  assert.equal(describeResult({ status: 'skipped', reason: 'stopped' }, t), dictionaries.zh.skippedStopped)
  assert.equal(describeResult({ status: 'skipped', reason: 'cancelled' }, t), dictionaries.zh.skippedCancelled)
  assert.equal(describeResult({ status: 'unavailable', code: 'UNKNOWN_MODEL', providerWide: false }, t), dictionaries.zh.reasonModelMissing)
  assert.equal(describeResult({ status: 'queued' }, t), '')
  assert.equal(describeResult({ status: 'running' }, t), '')
  assert.equal(describeResult({ status: 'unselected' }, t), '')
})

test('English result text reports the same latency metrics and content failures', () => {
  const t = (key, params = {}) => dictionaries.en[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.equal(describeResult({ status: 'available', code: 'OK', firstTokenMs: 125, latencyMs: 410, attempts: 1 }, t), 'First token 125 ms · Total 410 ms')
  assert.match(describeResult({ status: 'unavailable', code: 'CONTENT_REFUSED', providerWide: false }, t), /refused/)
  assert.match(describeResult({ status: 'unavailable', code: 'UNEXPECTED_CONTENT', providerWide: false }, t), /ROLLCALL_OK/)
})
