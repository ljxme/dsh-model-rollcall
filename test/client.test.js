import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

function loadClientPlugin() {
  let definition
  const browserWindow = {
    __ModuleLoader__: {
      load(value) {
        definition = value
      },
    },
  }
  const run = new Function('window', readFileSync(new URL('../client.js', import.meta.url), 'utf8'))
  run(browserWindow)
  const ReactLike = {
    createElement: (type, props) => (type === 'img' ? { type, props } : null),
    Fragment: 'Fragment',
    useState() {},
    useEffect() {},
    useRef() {},
    useCallback() {},
    useId: () => 'react-use-id-fixture',
  }
  const plugin = definition.factory(id => {
    assert.equal(id, 'react')
    return ReactLike
  })
  return { definition, plugin }
}

const { definition, plugin } = loadClientPlugin()
const testing = plugin.__testing
const {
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
  dictionaries,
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
  CONCURRENCY,
} = testing

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const normalizeWhitespace = value => value.replace(/\s+/g, ' ').trim()

function jsonResponse(payload, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    async json() {
      return payload
    },
  }
}

test('client loader registers the package id and pure plugin face', () => {
  assert.equal(definition.id, 'dsh-model-rollcall')
  assert.deepEqual(plugin.inject, ['slots', 'locale', 'configForms'])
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
  assert.equal(source.includes('.dmr-card {'), false, 'component logic keeps CSS rules out of the source module')
  assert.equal(source.includes('@keyframes'), false)
  assert.match(build, /loader: \{ '\.css': 'text', '\.svg': 'text' \}/)
  for (const rule of [
    '.dmr-card {',
    '.dmr-input:focus-visible',
    '@keyframes dmr-pulse',
    '@media (prefers-reduced-motion: reduce)',
    '@media (max-width: 560px)',
  ]) {
    assert.ok(stylesheet.includes(rule), rule)
  }
  assert.match(stylesheet, /@media \(hover: hover\)/)
  assert.match(stylesheet, /@media \(pointer: coarse\)/)
  for (const retired of ['.dmr-providerRow', '.dmr-select', '.dmr-fieldLabel']) {
    assert.equal(stylesheet.includes(retired), false, `${retired} belonged to the removed global provider selector`)
  }
  assert.match(
    source,
    /setSelectedIds\(availableModelIds\(finalResults\)\)/,
    'every terminal batch applies the available-only selection',
  )
  assert.equal(source.includes('completedAvailableSelection'), false)
})

test('settings navigation icon embeds assets/icon.svg without rewriting it', () => {
  const icon = readFileSync(new URL('../assets/icon.svg', import.meta.url), 'utf8')
  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const prefix = 'data:image/svg+xml;charset=utf-8,'
  assert.match(source, /^import PLUGIN_ICON_SVG from '\.\.\/\.\.\/assets\/icon\.svg'$/m)
  assert.match(
    source,
    /^const PLUGIN_ICON_SRC = `data:image\/svg\+xml;charset=utf-8,\$\{encodeURIComponent\(PLUGIN_ICON_SVG\)\}`$/m,
  )
  assert.equal(PLUGIN_ICON_SRC.startsWith(prefix), true)
  assert.equal(
    decodeURIComponent(PLUGIN_ICON_SRC.slice(prefix.length)),
    icon,
    'the bundled icon keeps the packaged SVG source byte for byte',
  )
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

function readySettingsForm(value = {}, options = {}) {
  let snapshot = {
    status: options.status ?? 'ready',
    value,
    writable: options.writable ?? true,
    revision: 'revision' in options ? options.revision : 7,
  }
  const listeners = new Set()
  const mutations = []
  return {
    mutations,
    get listenerCount() {
      return listeners.size
    },
    form: {
      getSnapshot: () => snapshot,
      subscribe(listener) {
        listeners.add(listener)
        return () => {
          listeners.delete(listener)
        }
      },
      async mutate(ops, revision) {
        mutations.push({ ops: structuredClone(ops), revision })
        if (options.mutate) return options.mutate(ops, revision)
        snapshot = { ...snapshot, revision: (snapshot.revision ?? 0) + 1, value: { ...snapshot.value } }
        for (const op of ops) snapshot.value[op.path[0]] = structuredClone(op.value)
        for (const listener of [...listeners]) listener()
        return true
      },
    },
    publish(next) {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

test('apply registers the settings page and mounts provider-card slots only for a ready embedded configuration', async () => {
  const localeRegistrations = []
  const slotRegistrations = []
  const disposers = []
  const injectedSlots = []
  let localeDisposed = false
  let catalogFetches = 0
  const form = readySettingsForm({ embedInProviderCards: true, timeoutMs: 30000 })
  const originalFetch = globalThis.fetch
  const ctx = {
    effect(factory) {
      const dispose = factory()
      if (typeof dispose === 'function') disposers.push(dispose)
    },
    locale: {
      register(ns, dicts) {
        localeRegistrations.push([ns, dicts])
        return () => {
          localeDisposed = true
        }
      },
      bind(ns) {
        assert.equal(ns, 'dsh-model-rollcall')
        return key => dictionaries.zh[key] ?? key
      },
    },
    slots: {
      inject(name, callback) {
        injectedSlots.push(name)
        const dispose = callback()
        if (typeof dispose === 'function') disposers.push(dispose)
      },
      register(options, component) {
        const entry = { options, component, disposed: false }
        slotRegistrations.push(entry)
        return () => {
          entry.disposed = true
        }
      },
    },
    configForms: {
      get(id) {
        assert.equal(id, SETTINGS_SECTION_ID)
        return form.form
      },
    },
  }
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${API_ROOT}/catalog`)
    catalogFetches += 1
    assert.equal(init.signal.aborted, false)
    return {
      ok: true,
      async json() {
        return {
          ok: true,
          providers: [
            { namespace: 'llm-pi-ai' },
            { namespace: 'llm-deepseek-api-key' },
            { namespace: 'custom-editable-adapter' },
            { namespace: 'llm-pi-ai' },
            { namespace: '' },
            {},
          ],
        }
      },
    }
  }
  try {
    plugin.apply(ctx)
    await tick()
    assert.equal(localeRegistrations.length, 1)
    assert.equal(localeRegistrations[0][0], 'dsh-model-rollcall')
    assert.equal(localeRegistrations[0][1].zh, dictionaries.zh)
    assert.equal(localeRegistrations[0][1].en, dictionaries.en)
    assert.deepEqual(
      injectedSlots.sort(),
      [PROVIDER_CARD_SLOT, SETTINGS_SECTION_SLOT, SETTINGS_SECTION_ICON_SLOT].sort(),
    )
    const settingsEntries = slotRegistrations.filter(entry => entry.options.name === SETTINGS_SECTION_SLOT)
    assert.equal(settingsEntries.length, 1)
    assert.equal(settingsEntries[0].options.id, SETTINGS_SECTION_ID)
    assert.equal(settingsEntries[0].options.label(), dictionaries.zh.settingsNav)
    assert.equal(typeof settingsEntries[0].component, 'function')
    const iconEntries = slotRegistrations.filter(entry => entry.options.name === SETTINGS_SECTION_ICON_SLOT)
    assert.equal(SETTINGS_SECTION_ICON_SLOT, 'settings.section.icon')
    assert.equal(iconEntries.length, 1)
    assert.equal(iconEntries[0].options.id, SETTINGS_SECTION_ID, 'the navigation icon addresses this plugin section')
    const icon = iconEntries[0].component({ size: 16, active: true })
    assert.equal(icon.type, 'img')
    assert.equal(icon.props.src, PLUGIN_ICON_SRC)
    assert.equal(icon.props.width, 16)
    assert.equal(icon.props.height, 16)
    assert.equal(icon.props.alt, '')
    assert.equal(icon.props['aria-hidden'], 'true')
    assert.equal(icon.props.draggable, false)
    assert.equal(
      iconEntries[0].component({ active: false }).props.width,
      16,
      'a missing requested size falls back to the navigation size',
    )
    const providerEntries = () => slotRegistrations.filter(entry => entry.options.name === PROVIDER_CARD_SLOT)
    assert.equal(PROVIDER_CARD_SLOT, 'settings.models.provider-card')
    assert.equal(SETTINGS_SECTION_SLOT, 'settings.section')
    assert.deepEqual([...KNOWN_PROVIDER_NAMESPACES], ['llm-pi-ai', 'llm-deepseek-api-key'])
    assert.deepEqual(
      providerEntries().map(entry => entry.options),
      [
        { name: 'settings.models.provider-card', key: 'llm-pi-ai' },
        { name: 'settings.models.provider-card', key: 'llm-deepseek-api-key' },
        { name: 'settings.models.provider-card', key: 'custom-editable-adapter' },
      ],
    )
    assert.equal(
      providerEntries().every(entry => typeof entry.component === 'function'),
      true,
    )
    assert.equal(
      slotRegistrations.some(entry => entry.options.name === 'settings.models.footer'),
      false,
    )
    assert.equal(
      providerEntries()[0].component({ configured: false, provider: { provider: 'relay' } }),
      null,
      'unsaved drafts render no panel',
    )
    assert.equal(catalogFetches, 1)

    form.publish({ status: 'ready', value: { embedInProviderCards: false }, writable: true, revision: 8 })
    assert.equal(
      providerEntries().every(entry => entry.disposed),
      true,
      'disabling integration disposes every embedded registrant',
    )
    assert.equal(settingsEntries[0].disposed, false, 'standalone settings page remains registered')
    assert.equal(
      iconEntries[0].disposed,
      false,
      'the settings navigation icon remains registered while integration is disabled',
    )
    assert.equal(catalogFetches, 1, 'no provider catalog is fetched while integration is disabled')

    const callsBeforeDisabledEmit = catalogFetches
    form.publish({
      status: 'ready',
      value: { embedInProviderCards: false, maxTokens: 32 },
      writable: true,
      revision: 9,
    })
    assert.equal(catalogFetches, callsBeforeDisabledEmit)
    form.publish({
      status: 'ready',
      value: { embedInProviderCards: true, maxTokens: 32 },
      writable: true,
      revision: 10,
    })
    await tick()
    assert.equal(
      catalogFetches,
      2,
      're-enabling integration registers fresh scoped components and reloads the directory',
    )
    const activeProviderEntries = providerEntries().filter(entry => !entry.disposed)
    assert.deepEqual(
      activeProviderEntries.map(entry => entry.options.key),
      ['llm-pi-ai', 'llm-deepseek-api-key', 'custom-editable-adapter'],
    )
    assert.equal(activeProviderEntries[0].component({ configured: false, provider: { provider: 'relay' } }), null)
  } finally {
    globalThis.fetch = originalFetch
    for (const dispose of disposers.reverse()) dispose()
  }
  assert.equal(localeDisposed, true)
  assert.equal(form.listenerCount, 0)
  assert.equal(
    slotRegistrations.every(entry => entry.disposed),
    true,
  )
})

test('provider-card mounting waits for a ready configuration and respects a saved standalone mode', () => {
  for (const snapshot of [
    null,
    undefined,
    { status: 'loading', value: { embedInProviderCards: true }, writable: true },
    { status: 'unavailable', value: undefined, writable: false },
  ]) {
    assert.equal(providerCardsEnabled(snapshot), false)
  }
  assert.equal(providerCardsEnabled({ status: 'ready', value: { embedInProviderCards: true }, writable: true }), true)
  assert.equal(
    providerCardsEnabled({ status: 'ready', value: {}, writable: true }),
    true,
    'missing legacy configuration keeps integration enabled',
  )
  assert.equal(providerCardsEnabled({ status: 'ready', value: { embedInProviderCards: false }, writable: true }), false)
  assert.equal(
    providerCardsEnabled({ status: 'ready', value: { embedInProviderCards: false }, writable: false }),
    false,
  )
})

test('client settings normalize persisted values without trusting malformed fields', () => {
  assert.deepEqual(DEFAULT_PLUGIN_SETTINGS, {
    timeoutMs: 30000,
    retryDelayMs: 750,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
  assert.deepEqual(normalizeClientSettings(undefined), DEFAULT_PLUGIN_SETTINGS)
  assert.deepEqual(normalizeClientSettings(null), DEFAULT_PLUGIN_SETTINGS)
  assert.deepEqual(normalizeClientSettings('invalid'), DEFAULT_PLUGIN_SETTINGS)
  assert.deepEqual(
    normalizeClientSettings({
      timeoutMs: 1000,
      retryDelayMs: 0,
      maxTokens: 4096,
      concurrency: 16,
      embedInProviderCards: false,
      collapseInProviderCards: false,
    }),
    {
      timeoutMs: 1000,
      retryDelayMs: 0,
      maxTokens: 4096,
      concurrency: 16,
      embedInProviderCards: false,
      collapseInProviderCards: false,
    },
  )
  assert.deepEqual(
    normalizeClientSettings({
      timeoutMs: 999,
      retryDelayMs: 60001,
      maxTokens: 1.5,
      concurrency: '4',
      embedInProviderCards: 'no',
      collapseInProviderCards: 'no',
    }),
    DEFAULT_PLUGIN_SETTINGS,
  )
  assert.deepEqual(normalizeClientSettings({ timeoutMs: 600000, retryDelayMs: 11, maxTokens: 0, concurrency: 17 }), {
    timeoutMs: 600000,
    retryDelayMs: 11,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
  assert.deepEqual(
    normalizeClientSettings({ embedInProviderCards: true, collapseInProviderCards: false }),
    { ...DEFAULT_PLUGIN_SETTINGS, collapseInProviderCards: false },
    'a legacy configuration without the collapse key stays collapsed by default',
  )
  assert.deepEqual(settingsDraftFrom(DEFAULT_PLUGIN_SETTINGS), {
    timeoutMs: '30000',
    retryDelayMs: '750',
    maxTokens: '16',
    concurrency: '3',
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
})

test('embedded panels start collapsed by default and mount the full panel only when expanded or opted out', () => {
  for (const value of [
    undefined,
    null,
    {},
    { embedInProviderCards: true },
    { collapseInProviderCards: 'no' },
    { collapseInProviderCards: 0 },
  ]) {
    assert.deepEqual(
      embeddedPanelView(value, false),
      { collapsible: true, expanded: false, mountPanel: false },
      JSON.stringify(value),
    )
  }
  assert.deepEqual(
    embeddedPanelView({}, true),
    { collapsible: true, expanded: true, mountPanel: true },
    'expanding mounts the panel',
  )
  assert.deepEqual(embeddedPanelView({ collapseInProviderCards: true }, false), {
    collapsible: true,
    expanded: false,
    mountPanel: false,
  })
  assert.deepEqual(
    embeddedPanelView({ collapseInProviderCards: false }, false),
    { collapsible: false, expanded: true, mountPanel: true },
    'opting out restores the always-expanded panel without the bar',
  )
  assert.deepEqual(embeddedPanelView({ embedInProviderCards: false, collapseInProviderCards: true }, false), {
    collapsible: true,
    expanded: false,
    mountPanel: false,
  })

  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const panel = source.slice(source.indexOf('function EmbeddedProviderPanel'), source.indexOf('export const inject'))
  const inlinePanel = normalizeWhitespace(panel)
  assert.match(
    inlinePanel,
    /form\.subscribe\(\(\) => \{ bumpSettings\(value => value \+ 1\) \}\)/,
    'the embedded card follows saved settings without remounting its slot registration',
  )
  assert.match(
    inlinePanel,
    /if \(!view\.collapsible\) return h\(RollcallPanel, \{ ctx, t, targetProviderId: providerId \}\)/,
  )
  assert.match(inlinePanel, /'aria-expanded': view\.expanded/)
  assert.match(
    inlinePanel,
    /'aria-label': t\('embedToggleAria', \{ action: view\.expanded \? t\('collapsePanel'\) : t\('expandPanel'\) \}\)/,
    'each card toggle has a distinct action label',
  )
  assert.match(
    inlinePanel,
    /h\(PanelStyle, null\)/,
    'the collapsed bar carries its own styles before any full panel exists',
  )
  assert.match(inlinePanel, /h\( 'section', \{ className: 'dmr-embedBar', 'aria-label': t\('title'\) \}/)
  assert.match(
    inlinePanel,
    /view\.mountPanel \? h\(RollcallPanel, \{ ctx, t, targetProviderId: providerId \}\) : null/,
    'the collapsed branch creates no RollcallPanel element, so no catalog effect or probe state exists',
  )
  assert.equal(
    (panel.match(/h\(RollcallPanel,/g) ?? []).length,
    2,
    'RollcallPanel is only rendered expanded or when collapsing is opted out',
  )
  assert.match(
    panel,
    /if \(view\.collapsible\) setExpanded\(false\)/,
    'saved collapse settings reset the card to its default state',
  )
  for (const rule of ['.dmr-embedBar {', '.dmr-embedTitle {', '.dmr-embedHint {']) {
    assert.ok(stylesheet.includes(rule), rule)
  }
  assert.equal(dictionaries.zh.embedToggleAria, '{action}模型点名')
  assert.equal(dictionaries.en.embedToggleAria, '{action} Model Rollcall')
  assert.match(dictionaries.zh.collapseHint, /展开后才读取模型目录/)
  assert.match(dictionaries.en.collapseHint, /expanding it loads the model catalog/)
  assert.match(dictionaries.zh.collapseWarning, /中止进行中的检测并清除未保存结果/)
  assert.match(dictionaries.en.collapseWarning, /cancels any check in progress and discards unsaved results/)
})

test('model panels use unique title IDs, restore focus after cancellation, and keep important hints visible', () => {
  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const toolbarSource = readFileSync(new URL('../src/client/model-toolbar.ts', import.meta.url), 'utf8')
  const rowSource = readFileSync(new URL('../src/client/model-row.ts', import.meta.url), 'utf8')
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const inlineStyles = normalizeWhitespace(stylesheet)
  assert.equal(source.includes("const titleId = 'dmr-title'"), false, 'hard-coded duplicate panel IDs are removed')
  assert.ok(source.includes('const rawTitleId = useId()'))
  assert.ok(source.includes("const titleId = `dmr-title-${rawTitleId.replace(/[^a-zA-Z0-9_-]/g, '')}`"))
  assert.ok(source.includes('const toolbarHintId = `${titleId}-actions-hint`'))
  for (const marker of [
    'reloadButtonRef',
    'startButtonRef',
    'focusAfterCancelRef',
    'focusAfterCancelRef.current = true',
    'focusAfterCancelRef.current = false',
    'target?.focus()',
  ]) {
    assert.ok(source.includes(marker), marker)
  }
  assert.equal(
    source.includes("title: t('refreshHint')"),
    false,
    'the reload explanation is visible instead of title-only',
  )
  assert.equal(
    source.includes("title: t('refreshModelsHint')"),
    false,
    'the refresh catalog explanation is visible instead of title-only',
  )
  assert.equal(
    source.includes("title: t('nonChatHint')"),
    false,
    'the non-chat explanation is visible instead of title-only',
  )
  assert.equal(
    source.includes('title: model.description ?? model.name'),
    false,
    'model descriptions are visible text instead of title-only',
  )
  assert.ok(source.includes('hintId: toolbarHintId'))
  assert.ok(toolbarSource.includes("'aria-describedby': hintId"))
  assert.ok(source.includes("id: toolbarHintId, className: 'dmr-help' }, t('modelToolbarHint')"))
  assert.ok(source.includes("hasNonChatModels ? h('p', { className: 'dmr-help' }, t('nonChatHint')) : null"))
  assert.ok(rowSource.includes("className: 'dmr-modelDescription'"))
  assert.ok(rowSource.includes("className: 'dmr-resultCode'"))
  assert.equal(dictionaries.zh.filterAria, '按模型 ID、名称或描述筛选')
  assert.equal(dictionaries.en.filterAria, 'Filter models by ID, name, or description')
  assert.match(
    inlineStyles,
    /@media \(hover: hover\) \{\s*\.dmr-btn:hover:not\(:disabled\) \{ background: var\(--dsw-alias-bg-layer-2\); \}\s*\.dmr-btn--primary:hover:not\(:disabled\)/,
  )
  assert.equal(
    (stylesheet.match(/\.dmr-btn:hover:not\(:disabled\)/g) ?? []).length,
    1,
    'hover styling is declared only inside the hover-capable media query',
  )
  assert.match(inlineStyles, /@media \(pointer: coarse\) \{\s*\.dmr-input \{ font-size: 16px; \}\s*\}/)
  assert.equal(stylesheet.includes('font-weight: 600'), false, 'feature CSS stays at or below font weight 500')
  assert.ok(stylesheet.includes('.dmr-modelDescription {'))
  assert.ok(stylesheet.includes('.dmr-resultCode {'))
})

test('settings drafts accept only integer ranges matching the Host Config schema', () => {
  const base = settingsDraftFrom(DEFAULT_PLUGIN_SETTINGS)
  assert.deepEqual(SETTING_LIMITS, {
    timeoutMs: { min: 1000, max: 600000, fallback: 30000 },
    retryDelayMs: { min: 0, max: 60000, fallback: 750 },
    maxTokens: { min: 1, max: 4096, fallback: 16 },
    concurrency: { min: 1, max: 16, fallback: 3 },
  })
  assert.deepEqual(
    validateSettingsDraft({
      ...base,
      timeoutMs: ' 1000 ',
      retryDelayMs: '0',
      maxTokens: '4096',
      concurrency: '16',
      embedInProviderCards: false,
      collapseInProviderCards: false,
    }),
    {
      ok: true,
      settings: {
        timeoutMs: 1000,
        retryDelayMs: 0,
        maxTokens: 4096,
        concurrency: 16,
        embedInProviderCards: false,
        collapseInProviderCards: false,
      },
    },
  )
  assert.deepEqual(
    validateSettingsDraft({ ...base, collapseInProviderCards: 'no' }).settings.collapseInProviderCards,
    false,
    'only a real boolean true keeps collapse enabled',
  )
  assert.deepEqual(validateSettingsDraft({ ...base, timeoutMs: '600000' }), {
    ok: true,
    settings: { ...DEFAULT_PLUGIN_SETTINGS, timeoutMs: 600000 },
  })
  for (const raw of ['', ' ', '999', '600001', '-1000', '30000.5', '1e4', 'abc', '30000ms']) {
    const result = validateSettingsDraft({ ...base, timeoutMs: raw })
    assert.equal(result.ok, false, `timeoutMs=${JSON.stringify(raw)}`)
    assert.deepEqual(result.errors, { timeoutMs: true })
  }
  for (const raw of ['-1', '60001', '1.5', 'x'])
    assert.deepEqual(validateSettingsDraft({ ...base, retryDelayMs: raw }).errors, { retryDelayMs: true })
  for (const raw of ['0', '4097', '-3', '16.2'])
    assert.deepEqual(validateSettingsDraft({ ...base, maxTokens: raw }).errors, { maxTokens: true })
  for (const raw of ['0', '17', '3.5', 'many'])
    assert.deepEqual(validateSettingsDraft({ ...base, concurrency: raw }).errors, { concurrency: true })
  const multiple = validateSettingsDraft({ ...base, timeoutMs: '0', maxTokens: '', concurrency: '17' })
  assert.equal(multiple.ok, false)
  assert.deepEqual(Object.keys(multiple.errors).sort(), ['concurrency', 'maxTokens', 'timeoutMs'])
  assert.equal('settings' in multiple, false, 'an invalid draft never supplies a candidate to write')
})

test('settings operations are minimal, atomic, and preserve untouched plugin keys', () => {
  const changed = {
    timeoutMs: 45000,
    retryDelayMs: 0,
    maxTokens: 4096,
    concurrency: 16,
    embedInProviderCards: false,
    collapseInProviderCards: false,
  }
  assert.deepEqual(settingsOperations(DEFAULT_PLUGIN_SETTINGS, changed), [
    { op: 'set', path: ['embedInProviderCards'], value: false },
    { op: 'set', path: ['collapseInProviderCards'], value: false },
    { op: 'set', path: ['timeoutMs'], value: 45000 },
    { op: 'set', path: ['retryDelayMs'], value: 0 },
    { op: 'set', path: ['maxTokens'], value: 4096 },
    { op: 'set', path: ['concurrency'], value: 16 },
  ])
  assert.deepEqual(settingsOperations(changed, changed), [])
  const collapseOnly = { ...DEFAULT_PLUGIN_SETTINGS, collapseInProviderCards: false }
  assert.deepEqual(
    settingsOperations(DEFAULT_PLUGIN_SETTINGS, collapseOnly),
    [{ op: 'set', path: ['collapseInProviderCards'], value: false }],
    'toggling only collapse writes only that field',
  )
  assert.deepEqual(settingsOperations(DEFAULT_PLUGIN_SETTINGS, { ...DEFAULT_PLUGIN_SETTINGS, maxTokens: 32 }), [
    { op: 'set', path: ['maxTokens'], value: 32 },
  ])
})

test('settings warning appears only when saving numeric values will restart an active standalone workbench', () => {
  const standalone = { ...DEFAULT_PLUGIN_SETTINGS, embedInProviderCards: false }
  const snapshot = { status: 'ready', value: standalone, writable: true }
  const draft = settingsDraftFrom(standalone)
  assert.equal(settingsSaveRestartsWorkbench(snapshot, draft), false, 'unchanged values do not restart the workbench')
  assert.equal(settingsSaveRestartsWorkbench(snapshot, { ...draft, maxTokens: '32' }), true)
  assert.equal(
    settingsSaveRestartsWorkbench(snapshot, { ...draft, timeoutMs: '0' }),
    false,
    'invalid drafts warn when validation reports the error instead',
  )
  assert.equal(
    settingsSaveRestartsWorkbench(snapshot, { ...draft, embedInProviderCards: true, maxTokens: '32' }),
    false,
    'leaving standalone mode removes the workbench by an explicit mode change',
  )
  assert.equal(
    settingsSaveRestartsWorkbench(
      { status: 'loading', value: standalone, writable: true },
      { ...draft, maxTokens: '32' },
    ),
    false,
  )
  assert.equal(
    settingsSaveRestartsWorkbench(
      { status: 'ready', value: DEFAULT_PLUGIN_SETTINGS, writable: true },
      { ...draft, maxTokens: '32' },
    ),
    false,
    'embedded mode has no standalone workbench to restart',
  )
})

test('namespace discovery controller publishes bounded failure state and supports listener cleanup and retry', () => {
  const discovery = createNamespaceDiscoveryController()
  assert.deepEqual(discovery.getSnapshot(), { status: 'idle' })
  let notified = 0
  let retries = 0
  const unsubscribe = discovery.subscribe(() => {
    notified += 1
  })
  discovery.setRetry(() => {
    retries += 1
  })
  discovery.retry()
  assert.equal(retries, 1)
  discovery.publish({ status: 'error', message: 'catalog unavailable' })
  assert.deepEqual(discovery.getSnapshot(), { status: 'error', message: 'catalog unavailable' })
  assert.equal(notified, 1)
  unsubscribe()
  discovery.publish({ status: 'idle' })
  assert.equal(notified, 1, 'unsubscribed listeners receive no later updates')
})

test('client state cleanup guards late save results and stale refresh summaries', () => {
  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const inlineSource = normalizeWhitespace(source)
  assert.match(source, /const saveRunRef = useRef<number>\(0\)/)
  assert.match(source, /saveRunRef\.current \+= 1/)
  assert.equal(
    (source.match(/if \(saveRunRef\.current !== saveRun\) return/g) ?? []).length >= 3,
    true,
    'late save responses and failures are ignored after unmount',
  )
  assert.match(
    source,
    /if \(catalogMembershipChanged\(existing, merged\)\) \{[\s\S]*setResults\(new Map\(\)\)[\s\S]*setPhase\('idle'\)/,
  )
  assert.match(source, /namespaceDiscovery\.publish\(\{ status: 'error', message \}\)/)
  assert.match(inlineSource, /h\( 'p', \{ className: 'dmr-notice', role: 'alert' \}, t\('namespaceDiscoveryFailed'/)
  assert.match(inlineSource, /onClick: \(\) => \{ namespaceDiscovery\.retry\(\) \}/)
  assert.match(
    inlineSource,
    /restartWarning \? h\('p', \{ className: 'dmr-warning', role: 'status' \}, t\('settingsRestartWarning'\)\) : null/,
  )
  assert.ok(stylesheet.includes('.dmr-warning {'))
  assert.match(dictionaries.zh.settingsRestartWarning, /取消正在进行的检测并丢弃未保存结果/)
  assert.match(dictionaries.en.settingsRestartWarning, /cancels any check in progress, and discards unsaved results/)
  assert.match(dictionaries.zh.settingsParamsHint, /重启工作台、取消当前检测并丢弃未保存结果/)
  assert.match(
    dictionaries.en.settingsParamsHint,
    /restarts it, cancels the active check, and discards unsaved results/,
  )
  assert.match(dictionaries.zh.namespaceDiscoveryFailed, /内置入口仍可使用，可重试刷新/)
  assert.match(dictionaries.en.namespaceDiscoveryFailed, /Built-in entries remain available; you can retry/)
})

test('settings writes submit one revision-fenced mutation and distinguish accepted, unchanged, rejected, and failed results', async () => {
  const changed = {
    ...DEFAULT_PLUGIN_SETTINGS,
    embedInProviderCards: false,
    collapseInProviderCards: false,
    maxTokens: 32,
  }
  const unchangedForm = readySettingsForm({})
  assert.deepEqual(
    await writePluginSettings(
      unchangedForm.form,
      unchangedForm.form.getSnapshot(),
      DEFAULT_PLUGIN_SETTINGS,
      DEFAULT_PLUGIN_SETTINGS,
    ),
    { kind: 'unchanged' },
  )
  assert.equal(unchangedForm.mutations.length, 0)

  const successful = readySettingsForm({ ...DEFAULT_PLUGIN_SETTINGS })
  assert.deepEqual(
    await writePluginSettings(successful.form, successful.form.getSnapshot(), DEFAULT_PLUGIN_SETTINGS, changed),
    { kind: 'accepted' },
  )
  assert.equal(successful.mutations.length, 1)
  assert.equal(successful.mutations[0].revision, 7)
  assert.deepEqual(successful.mutations[0].ops, [
    { op: 'set', path: ['embedInProviderCards'], value: false },
    { op: 'set', path: ['collapseInProviderCards'], value: false },
    { op: 'set', path: ['maxTokens'], value: 32 },
  ])
  assert.equal(successful.form.getSnapshot().revision, 8)
  assert.deepEqual(successful.form.getSnapshot().value, changed)

  const noRevision = readySettingsForm({}, { revision: undefined })
  assert.equal(
    (await writePluginSettings(noRevision.form, noRevision.form.getSnapshot(), DEFAULT_PLUGIN_SETTINGS, changed)).kind,
    'accepted',
  )
  assert.equal(noRevision.mutations[0].revision, undefined)

  const refused = readySettingsForm({ ...DEFAULT_PLUGIN_SETTINGS, maxTokens: 48 }, { mutate: async () => false })
  const rejected = await writePluginSettings(refused.form, refused.form.getSnapshot(), DEFAULT_PLUGIN_SETTINGS, changed)
  assert.equal(rejected.kind, 'rejected')
  assert.equal(
    rejected.snapshot.value.maxTokens,
    48,
    "a refusal returns DSH's latest accepted values for draft recovery",
  )
  assert.equal(refused.mutations.length, 1)

  const broken = readySettingsForm(
    { ...DEFAULT_PLUGIN_SETTINGS },
    {
      mutate: async () => {
        throw new Error('  save\u0000 conflict  ')
      },
    },
  )
  assert.deepEqual(
    await writePluginSettings(broken.form, broken.form.getSnapshot(), DEFAULT_PLUGIN_SETTINGS, changed),
    { kind: 'failed', detail: 'save conflict' },
  )
})

test('settings page and standalone workbench are wired through official client surfaces without host-dom sniffing', () => {
  const source = readFileSync(new URL('../src/client/index.ts', import.meta.url), 'utf8')
  const settingsFieldSource = readFileSync(new URL('../src/client/settings-field.ts', import.meta.url), 'utf8')
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const inlineStyles = normalizeWhitespace(stylesheet)
  assert.match(source, /export const inject = \['slots', 'locale', 'configForms'\] as const/)
  assert.match(source, /ctx\.slots\.inject\(SETTINGS_SECTION_SLOT, \(\) =>\s*ctx\.slots\.register\(\s*\{/)
  assert.match(source, /id: SETTINGS_SECTION_ID/)
  assert.match(source, /label: \(\) => t\('settingsNav'\)/)
  assert.match(source, /writePluginSettings\(form, snapshot, saved, candidate\)/)
  assert.match(source, /form\.mutate\(operations, snapshot\.revision\)/)
  for (const field of ['timeoutMs', 'retryDelayMs', 'maxTokens', 'concurrency'])
    assert.ok(source.includes(`key: '${field}'`) || source.includes(`'${field}'`), field)
  for (const marker of [
    'dmr-setting-embed',
    'dmr-setting-collapse',
    'dmr-setting-collapse-hint',
    'settingsModeLegend',
    'settingsParamsLegend',
    'settingsSave',
    'settingsReset',
    'StandaloneWorkbench',
    'dmr-standalone-provider',
    'targetProviderId: selectedProviderId',
  ]) {
    assert.ok(source.includes(marker), marker)
  }
  for (const marker of ['aria-invalid', 'dmr-setting-error-', 'dmr-settingHelp']) {
    assert.ok(settingsFieldSource.includes(marker), marker)
  }
  for (const key of [
    'settingsNav',
    'settingsTitle',
    'embedLabel',
    'embedHint',
    'embedOnNote',
    'embedOffNote',
    'collapseLabel',
    'collapseHint',
    'expandPanel',
    'collapsePanel',
    'collapseWarning',
    'collapseExpandHint',
    'embedToggleAria',
    'timeoutLabel',
    'retryDelayLabel',
    'maxTokensLabel',
    'concurrencyLabel',
    'settingsSaved',
    'settingsRejected',
    'settingsReadOnly',
    'settingsUnavailable',
    'settingsInvalid',
    'standaloneHeading',
    'standaloneHint',
    'standaloneProvider',
    'standaloneEmpty',
  ]) {
    assert.equal(typeof dictionaries.zh[key], 'string', key)
    assert.equal(typeof dictionaries.en[key], 'string', key)
  }
  assert.match(dictionaries.zh.embedHint, /关闭并保存后隐藏内嵌入口/)
  assert.match(dictionaries.en.embedHint, /Turn it off and save to hide the embedded entry/)
  assert.match(dictionaries.zh.settingsRejected, /DSH 拒绝了设置更改/)
  assert.match(dictionaries.en.settingsRejected, /DSH rejected the settings change/)
  for (const denied of [
    'rowCardOpen',
    'closest(',
    'parentElement',
    'MutationObserver',
    'querySelector(',
    'getElementsByClassName',
    'document.body',
  ]) {
    assert.equal(source.includes(denied), false, `embedded visibility must not probe or patch host DOM (${denied})`)
  }
  for (const rule of [
    '.dmr-settingsGrid { display: flex; flex-direction: column; gap: 12px; }',
    '.dmr-settingField { display: grid; grid-template-columns: minmax(156px, 0.9fr) minmax(112px, 140px) minmax(0, 2fr);',
    '.dmr-settingField .dmr-input { width: 100%; flex: none; min-width: 0; }',
    '.dmr-settingHelp { display: flex; flex-direction: column; gap: 2px; min-width: 0; padding-top: 8px; }',
    '.dmr-settingLabel { padding-top: 7px;',
    '.dmr-fieldset',
    '.dmr-fieldError',
    '.dmr-standaloneSelect:focus-visible',
    '.dmr-settingField { grid-template-columns: minmax(0, 1fr); gap: 6px; }',
    '.dmr-settingLabel, .dmr-settingHelp { padding-top: 0; }',
  ]) {
    assert.ok(inlineStyles.includes(rule), rule)
  }
  assert.equal(stylesheet.includes('repeat(4'), false, 'check parameters must stack as rows, not side-by-side columns')
  assert.ok(
    normalizeWhitespace(settingsFieldSource).includes("h( 'div', { className: 'dmr-settingHelp' },"),
    'hint and validation error share the explanation column',
  )
})

test('provider cards map only configured directory rows to their own provider id', () => {
  assert.equal(providerCardTarget(null), null)
  assert.equal(providerCardTarget(undefined), null)
  assert.equal(providerCardTarget({ configured: false, provider: { provider: 'relay' } }), null)
  assert.equal(providerCardTarget({ configured: 'yes', provider: { provider: 'relay' } }), null)
  assert.equal(providerCardTarget({ configured: true }), null)
  assert.equal(providerCardTarget({ configured: true, provider: { provider: '' } }), null)
  assert.equal(providerCardTarget({ configured: true, provider: { provider: 42 } }), null)
  assert.equal(
    providerCardTarget({
      configured: true,
      provider: { provider: 'relay', displayName: 'Relay', active: true },
      keyConfigured: false,
    }),
    'relay',
  )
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
  assert.deepEqual(
    filterModels(models, '').map(model => model.id),
    ['a', 'b', 'c'],
  )
  assert.deepEqual(
    filterModels(models, '  ALPHA ').map(model => model.id),
    ['a'],
  )
  assert.deepEqual(
    filterModels(models, 'embedding').map(model => model.id),
    ['b'],
  )
  assert.deepEqual(
    filterModels(models, 'VISION').map(model => model.id),
    ['c'],
  )
  assert.deepEqual(filterModels(models, 'zzz'), [])
})

test('normalizeProviders drops malformed, duplicate, and non-editable rows and models without inventing capabilities', () => {
  const providers = normalizeProviders([
    null,
    { id: '' },
    {
      id: 'p',
      name: 'Provider P',
      savable: true,
      namespace: 'llm-pi-ai',
      models: [
        { id: 'm1', name: 'M1' },
        { id: 'm1', name: 'duplicate' },
        { id: '' },
        null,
        { id: 'embedding-1', name: 'Embed', description: 'vec', nonChat: true },
      ],
    },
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
  assert.deepEqual(
    [
      ...availableModelIds(
        new Map([
          ['a', { status: 'unavailable' }],
          ['b', { status: 'inconclusive' }],
          ['c', { status: 'skipped' }],
        ]),
      ),
    ],
    [],
  )
})

test('catalog membership comparison detects added, removed, and reordered models', () => {
  const models = (...ids) => ids.map(id => ({ id }))
  assert.equal(catalogMembershipChanged(models('a', 'b'), models('a', 'b')), false)
  assert.equal(catalogMembershipChanged(models('a', 'b'), models('a', 'b', 'c')), true)
  assert.equal(catalogMembershipChanged(models('a', 'b'), models('a')), true)
  assert.equal(catalogMembershipChanged(models('a', 'b'), models('b', 'a')), true)
  assert.equal(catalogMembershipChanged(models(), models('a')), true)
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
  assert.equal(dictionaries.zh.saveConfirmTitle, '确认保存到提供商')
  assert.equal(dictionaries.en.saveConfirmTitle, 'Confirm save to provider')
  assert.match(dictionaries.zh.saveConfirmRemoved, /将移除/)
  assert.match(dictionaries.en.saveConfirmAppend, /keep unchecked models/)
  assert.match(dictionaries.zh.saveUndo, /撤销本次保存/)
  assert.equal(dictionaries.zh.statusMismatch, '回复不符')
  assert.equal(dictionaries.en.statusMismatch, 'Reply mismatch')
  assert.equal(
    saveFailureText('MODEL_NOT_AVAILABLE', 'english', key => dictionaries.zh[key] ?? key),
    dictionaries.zh.saveErrorNotInCatalog,
  )
  assert.equal(diffSavedSelection(['alpha'], ['alpha']).unchanged, true)
  assert.deepEqual(diffSavedSelection(['alpha', 'beta'], ['beta', 'gamma']), {
    added: ['gamma'],
    removed: ['alpha'],
    unchanged: false,
  })
  assert.deepEqual(idsForSaveMode('append', ['alpha', 'beta'], ['beta', 'gamma']), ['alpha', 'beta', 'gamma'])
  assert.deepEqual(idsForSaveMode('replace', ['alpha'], ['gamma']), ['gamma'])
  assert.deepEqual(previewIdList(['a', 'b'], 1), { text: 'a', extra: 1 })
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

  const quota = normalizeProbePayload({
    status: 'unavailable',
    code: 'QUOTA',
    providerWide: true,
    attempts: 1,
    latencyMs: 30,
    detail: '  no\u0000 credit  ',
    extra: 'ignored',
  })
  assert.equal(quota.providerWide, true)
  assert.equal(quota.detail, 'no credit')
  assert.equal('extra' in quota, false)

  const inconclusive = normalizeProbePayload({
    status: 'inconclusive',
    code: 'TIMEOUT',
    providerWide: true,
    attempts: -3,
    latencyMs: Infinity,
    firstTokenMs: -8,
  })
  assert.equal(inconclusive.providerWide, false)
  assert.equal(inconclusive.attempts, 1)
  assert.equal(inconclusive.latencyMs, 0)
  assert.equal(inconclusive.firstTokenMs, 0)
  const missingTiming = normalizeProbePayload({ status: 'available', code: 'OK', latencyMs: 30, firstTokenMs: 'fast' })
  assert.equal('firstTokenMs' in missingTiming, false)
  for (const latencyMs of [undefined, -5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const invalidTiming = normalizeProbePayload({ status: 'available', code: 'OK', latencyMs, firstTokenMs: latencyMs })
    assert.equal(
      'latencyMs' in invalidTiming,
      false,
      `available result must not fabricate a valid total latency from ${String(latencyMs)}`,
    )
    assert.equal('firstTokenMs' in invalidTiming, false)
  }

  for (const bad of [null, {}, { status: 'ok' }, { status: 'skipped' }, { status: 'error' }]) {
    const normalized = normalizeProbePayload(bad)
    assert.equal(normalized.status, 'inconclusive')
    assert.equal(normalized.code, 'INVALID_RESPONSE')
  }
})

test('countResults tracks progress and terminal buckets', () => {
  const counts = countResults(
    new Map([
      ['a', { status: 'queued' }],
      ['b', { status: 'running' }],
      ['c', { status: 'available' }],
      ['d', { status: 'unavailable' }],
      ['e', { status: 'inconclusive' }],
      ['f', { status: 'skipped', reason: 'stopped' }],
      ['g', { status: 'mismatch' }],
    ]),
  )
  assert.deepEqual(counts, {
    total: 7,
    done: 5,
    available: 1,
    unavailable: 1,
    inconclusive: 1,
    mismatch: 1,
    skipped: 1,
  })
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
    return jsonResponse({
      ok: true,
      status: 'available',
      code: 'OK',
      providerWide: false,
      attempts: 1,
      latencyMs: 12,
      provider: body.provider,
      model: body.model,
    })
  }
  const batch = createProbeBatch({
    providerId: 'demo',
    models,
    fetchImpl,
    onUpdate: (id, result) => updates.push([id, result.status]),
  })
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
  assert.deepEqual(
    new Set(requests.map(request => JSON.parse(request.options.body).model)),
    new Set(models.map(model => model.id)),
  )
})

test('a model-specific unavailability does not stop the rest of the batch', async () => {
  const fetchImpl = async (_url, options) => {
    const { model } = JSON.parse(options.body)
    if (model === 'missing') {
      return jsonResponse({
        ok: true,
        status: 'unavailable',
        code: 'UNKNOWN_MODEL',
        providerWide: false,
        attempts: 1,
        latencyMs: 20,
        detail: 'no such model',
      })
    }
    if (model === 'limited') {
      return jsonResponse({
        ok: true,
        status: 'inconclusive',
        code: 'RATE_LIMIT',
        providerWide: false,
        attempts: 2,
        latencyMs: 900,
        detail: 'slow down',
      })
    }
    return jsonResponse({ ok: true, status: 'available', code: 'OK', providerWide: false, attempts: 1, latencyMs: 30 })
  }
  const batch = createProbeBatch({
    providerId: 'demo',
    models: [{ id: 'good' }, { id: 'missing' }, { id: 'limited' }, { id: 'good2' }],
    fetchImpl,
  })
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
  const fetchImpl = (_url, options) => {
    const { model } = JSON.parse(options.body)
    calls.push(model)
    if (model === 'quota') {
      return Promise.resolve(
        jsonResponse({
          ok: true,
          status: 'unavailable',
          code: 'QUOTA',
          providerWide: true,
          attempts: 1,
          latencyMs: 25,
          detail: 'insufficient balance',
        }),
      )
    }
    return new Promise((_resolve, reject) => {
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
  assert.equal(
    updates.some(([id, status]) => id === 'queued-2' && status === 'running'),
    false,
  )
})

test('user cancellation aborts active fetches and never reports them as available', async () => {
  const calls = []
  const fetchImpl = (_url, options) => {
    calls.push(JSON.parse(options.body).model)
    return new Promise((_resolve, reject) => {
      const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
      if (options.signal.aborted) abort()
      else options.signal.addEventListener('abort', abort, { once: true })
    })
  }
  const batch = createProbeBatch({
    providerId: 'demo',
    models: ['a', 'b', 'c', 'd'].map(id => ({ id })),
    fetchImpl,
    concurrency: 2,
  })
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
  const fetchImpl = async (_url, options) => {
    const { model } = JSON.parse(options.body)
    if (model === 'offline') throw new TypeError('Failed to fetch')
    if (model === 'rejected')
      return jsonResponse({ ok: false, error: { code: 'PROVIDER_NOT_FOUND', message: 'Provider vanished.' } }, 404)
    if (model === 'garbled')
      return {
        ok: true,
        status: 200,
        async json() {
          throw new SyntaxError('bad json')
        },
      }
    if (model === 'weird') return jsonResponse({ ok: true, status: 'something-new' })
    return jsonResponse({ ok: true, status: 'available', code: 'OK', attempts: 1, latencyMs: 15 })
  }
  const batch = createProbeBatch({
    providerId: 'demo',
    models: ['offline', 'rejected', 'garbled', 'weird', 'healthy'].map(id => ({ id })),
    fetchImpl,
  })
  const final = await batch.promise
  assert.equal(batch.stopKind, null)
  assert.equal(final.get('healthy').status, 'available')
  assert.deepEqual(
    [final.get('offline').status, final.get('offline').code, final.get('offline').detail],
    ['inconclusive', 'REQUEST_FAILED', 'Failed to fetch'],
  )
  assert.deepEqual(
    [final.get('rejected').status, final.get('rejected').code, final.get('rejected').detail],
    ['inconclusive', 'PROVIDER_NOT_FOUND', 'Provider vanished.'],
  )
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
  assert.equal(
    reasonForCode({ code: 'UNKNOWN_MODEL', detail: 'secret-ish raw' }, t),
    dictionaries.zh.reasonModelMissing,
  )
  assert.equal(reasonForCode({ code: 'HTTP_404' }, t), dictionaries.zh.reasonModelMissing)
  assert.equal(
    reasonForCode({ code: 'INVALID_REQUEST', detail: 'bad max_tokens' }, t),
    '上游拒绝了探测请求：bad max_tokens',
  )
  assert.equal(
    reasonForCode({ code: 'REQUEST_FAILED', detail: 'Failed to fetch' }, t),
    '插件接口请求失败：Failed to fetch',
  )
  assert.equal(reasonForCode({ code: 'PI_AI_ERROR', detail: 'upstream reset' }, t), 'upstream reset')
  assert.equal(reasonForCode({ code: 'MYSTERY' }, t), '未能判定（MYSTERY）。')
  assert.equal(
    reasonForCode({ status: 'unavailable', code: 'UNKNOWN', providerWide: false }, t),
    dictionaries.zh.reasonModelMissing,
  )
})

test('describeResult shows tiered first-token latency, total latency, retries, and token usage only when meaningful', () => {
  const t = (key, params = {}) => dictionaries.zh[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.equal(
    describeResult({ status: 'available', code: 'OK', latencyMs: 842, attempts: 1 }, t),
    '总耗时 842 ms（快）',
  )
  assert.equal(
    describeResult(
      {
        status: 'available',
        code: 'OK',
        firstTokenMs: 320,
        latencyMs: 1200,
        attempts: 2,
        usage: { inputTokens: 8, outputTokens: 1, totalTokens: 9 },
      },
      t,
    ),
    '首字延迟 320 ms（快） · 总耗时 1200 ms（一般） · 经过 2 次尝试 · 9 tokens',
  )
  assert.equal(
    describeResult(
      {
        status: 'available',
        code: 'OK',
        firstTokenMs: 0,
        latencyMs: 300,
        attempts: 1,
        usage: { inputTokens: 5, outputTokens: 1 },
      },
      t,
    ),
    '首字延迟 0 ms（快） · 总耗时 300 ms（快） · 6 tokens',
  )
  assert.equal(
    describeResult(
      { status: 'unavailable', code: 'CONTENT_REFUSED', providerWide: false, latencyMs: 300, attempts: 1 },
      t,
    ),
    dictionaries.zh.reasonContentRefused,
  )
  assert.equal(
    describeResult(
      { status: 'unavailable', code: 'UNEXPECTED_CONTENT', providerWide: false, latencyMs: 300, attempts: 1 },
      t,
    ),
    dictionaries.zh.reasonUnexpectedContent,
  )
  assert.equal(describeResult({ status: 'skipped', reason: 'stopped' }, t), dictionaries.zh.skippedStopped)
  assert.equal(describeResult({ status: 'skipped', reason: 'cancelled' }, t), dictionaries.zh.skippedCancelled)
  assert.equal(
    describeResult({ status: 'unavailable', code: 'UNKNOWN_MODEL', providerWide: false }, t),
    dictionaries.zh.reasonModelMissing,
  )
  assert.equal(describeResult({ status: 'queued' }, t), '')
  assert.equal(describeResult({ status: 'running' }, t), '')
  assert.equal(describeResult({ status: 'unselected' }, t), '')
})

test('latency tiers classify fast, medium, and slow observations without coloring invalid values', () => {
  assert.deepEqual(LATENCY_TIER_LIMITS, { fastMaxMs: 1000, mediumMaxMs: 3000 })
  for (const [ms, expected] of [
    [0, 'fast'],
    [999, 'fast'],
    [1000, 'fast'],
    [1001, 'medium'],
    [3000, 'medium'],
    [3001, 'slow'],
    [60000, 'slow'],
  ]) {
    assert.equal(latencyTier(ms), expected, `latencyTier(${ms})`)
  }
  for (const invalid of [undefined, -1, -0.5, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    assert.equal(latencyTier(invalid), null, `latencyTier(${String(invalid)})`)
  }
  const t = (key, params = {}) => dictionaries.zh[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.deepEqual(
    describeResultParts(
      { status: 'available', code: 'OK', firstTokenMs: 1000, latencyMs: 3001, attempts: 1, usage: { totalTokens: 9 } },
      t,
    ),
    [
      { key: 'firstTokenMs', text: '首字延迟 1000 ms（快）', tier: 'fast' },
      { key: 'latencyMs', text: '总耗时 3001 ms（偏慢）', tier: 'slow' },
      { key: 'tokens', text: '9 tokens' },
    ],
  )
  assert.deepEqual(
    describeResultParts({ status: 'available', code: 'OK', attempts: 1 }, t),
    [],
    'missing total latency is not fabricated as a fast zero',
  )
  assert.deepEqual(
    describeResultParts(
      normalizeProbePayload({ status: 'available', code: 'OK', latencyMs: -1, firstTokenMs: Infinity }),
      t,
    ),
    [],
    'invalid available timing is neither displayed nor colored as fast',
  )
  assert.deepEqual(
    describeResultParts(
      { status: 'available', code: 'OK', firstTokenMs: -1, latencyMs: Number.POSITIVE_INFINITY, attempts: 1 },
      t,
    ),
    [
      { key: 'firstTokenMs', text: '首字延迟 -1 ms' },
      { key: 'latencyMs', text: '总耗时 Infinity ms' },
    ],
    'invalid observations stay readable without receiving a speed tier',
  )
  assert.deepEqual(
    describeResultParts({ status: 'unavailable', code: 'QUOTA', latencyMs: 3001 }, t),
    [{ key: 'reason', text: dictionaries.zh.reasonQuota }],
    'failed probes are not latency-color coded',
  )
})

test('result rows attach latency tier classes to matching parts and keep DSH theme token colors', () => {
  const source = readFileSync(new URL('../src/client/model-row.ts', import.meta.url), 'utf8')
  const stylesheet = readFileSync(new URL('../src/client/styles.css', import.meta.url), 'utf8')
  const inlineStyles = normalizeWhitespace(stylesheet)
  assert.match(source, /const detailParts = outcome === null \? \[\] : describeResultParts\(outcome, t\)/)
  assert.equal(
    (source.match(/className: `dmr-latency dmr-latency--\$\{part\.tier\}`/g) ?? []).length,
    1,
    'only tiered result parts receive a latency color class',
  )
  assert.match(
    source,
    /part\.tier === undefined\s*\?\s*part\.text\s*:\s*h\(\s*'span',\s*\{\s*className: `dmr-latency dmr-latency--\$\{part\.tier\}`\s*\},\s*part\.text,?\s*\)/,
  )
  assert.equal(dictionaries.zh.latencyFast, '快')
  assert.equal(dictionaries.zh.latencyMedium, '一般')
  assert.equal(dictionaries.zh.latencySlow, '偏慢')
  assert.equal(dictionaries.zh.latencyTierText, '{latency}（{tier}）')
  assert.equal(dictionaries.en.latencyFast, 'fast')
  assert.equal(dictionaries.en.latencyMedium, 'medium')
  assert.equal(dictionaries.en.latencySlow, 'slow')
  assert.equal(dictionaries.en.latencyTierText, '{latency} ({tier})')
  assert.equal(inlineStyles.includes('.dmr-latency { font-weight: 500; }'), true)
  for (const [tier, token] of [
    ['fast', 'success'],
    ['medium', 'warn'],
    ['slow', 'error'],
  ]) {
    assert.ok(
      inlineStyles.includes(
        `.dmr-latency--${tier} { color: color-mix(in srgb, var(--dsw-alias-state-${token}-primary) 60%, var(--dsw-alias-label-primary)); }`,
      ),
      `${tier} uses the ${token} theme token with primary-label contrast`,
    )
  }
})

test('English result text reports the same latency metrics and content failures', () => {
  const t = (key, params = {}) => dictionaries.en[key].replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ''))
  assert.equal(
    describeResult({ status: 'available', code: 'OK', firstTokenMs: 125, latencyMs: 410, attempts: 1 }, t),
    'First token 125 ms (fast) · Total 410 ms (fast)',
  )
  assert.equal(
    describeResult({ status: 'available', code: 'OK', firstTokenMs: 320, latencyMs: 1200, attempts: 1 }, t),
    'First token 320 ms (fast) · Total 1200 ms (medium)',
  )
  assert.equal(
    describeResult({ status: 'available', code: 'OK', firstTokenMs: 3001, latencyMs: 5200, attempts: 1 }, t),
    'First token 3001 ms (slow) · Total 5200 ms (slow)',
  )
  assert.match(describeResult({ status: 'unavailable', code: 'CONTENT_REFUSED', providerWide: false }, t), /refused/)
  assert.match(
    describeResult({ status: 'unavailable', code: 'UNEXPECTED_CONTENT', providerWide: false }, t),
    /ROLLCALL_OK/,
  )
})
