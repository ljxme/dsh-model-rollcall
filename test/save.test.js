import assert from 'node:assert/strict'
import test from 'node:test'
import { validateSaveRequest } from '../lib/http.js'
import { editableProviderIds, planModelListSave, restoreProviderModels, saveProviderModels } from '../lib/save.js'

function fakeSettings(descriptors, mutate) {
  const calls = { describe: [], mutate: [] }
  return {
    calls,
    describe(options) {
      calls.describe.push(options)
      return structuredClone(descriptors)
    },
    async mutate(ns, operations, revision) {
      calls.mutate.push({ ns, operations: structuredClone(operations), revision })
      if (mutate !== undefined) return mutate(ns, operations, revision)
    },
  }
}

function fakeLlm(_providers, directory, models) {
  return {
    listProviders: () => [{ id: 'unused', name: 'Unused' }],
    listConfigurableProviders: () => directory,
    async listModels(provider) {
      if (!Object.hasOwn(models, provider)) throw new Error('catalog failed')
      return models[provider]
    },
  }
}

test('saving a pi-ai dict provider replaces only its models path with minimal explicit entries in catalog order using the read revision', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [
    {
      ns: 'llm-pi-ai',
      revision: 7,
      value: {
        providers: {
          relay: { baseURL: 'https://relay.invalid', apiKeyEnv: '[redacted]', models: [] },
          other: { models: [{ id: 'untouched' }] },
        },
      },
    },
  ]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }, { id: 'beta' }, { id: 'gamma' }, { id: 'alpha' }] })
  const result = await saveProviderModels({ llm, settings, providerId: 'relay', modelIds: ['gamma', 'alpha', 'gamma'] })
  assert.deepEqual(result, {
    ok: true,
    provider: 'relay',
    namespace: 'llm-pi-ai',
    models: ['alpha', 'gamma'],
    count: 2,
  })
  assert.deepEqual(settings.calls.describe, [{ redactSecrets: true }])
  assert.deepEqual(settings.calls.mutate, [
    {
      ns: 'llm-pi-ai',
      revision: 7,
      operations: [{ op: 'set', path: ['providers', 'relay', 'models'], value: [{ id: 'alpha' }, { id: 'gamma' }] }],
    },
  ])
})

test('saving preserves tuned fields of retained entries and does not touch other providers or credentials', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const alpha = {
    id: 'alpha',
    name: 'Relay Alpha',
    contextWindow: 128000,
    maxTokens: 8192,
    input: ['text', 'image'],
    compat: { supportsTemperature: false },
  }
  const beta = { id: 'beta', name: 'Relay Beta', input: ['text'] }
  const gamma = { id: 'gamma', name: 'Relay Gamma' }
  const descriptors = [
    {
      ns: 'llm-pi-ai',
      revision: 11,
      value: {
        providers: {
          relay: { apiKeyEnv: '[redacted]', models: [alpha, beta, gamma] },
          other: { apiKeyEnv: '[redacted]', models: [{ id: 'other-model', name: 'Other' }] },
        },
      },
    },
  ]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }, { id: 'beta' }, { id: 'gamma' }] })
  const result = await saveProviderModels({ llm, settings, providerId: 'relay', modelIds: ['gamma', 'alpha'] })
  assert.equal(result.ok, true)
  assert.deepEqual(settings.calls.mutate[0].operations, [
    {
      op: 'set',
      path: ['providers', 'relay', 'models'],
      value: [alpha, gamma],
    },
  ])
  assert.equal(JSON.stringify(settings.calls.mutate[0]).includes('other-model'), false)
  assert.equal(JSON.stringify(settings.calls.mutate[0]).includes('[redacted]'), false)
  assert.equal(JSON.stringify(settings.calls.mutate[0]).includes('beta'), false)
  assert.notEqual(
    settings.calls.mutate[0].operations[0].value[0],
    alpha,
    'stored rows are detached from the descriptor snapshot',
  )
})

test('saving folds kept pi-ai modelOverrides into explicit entries and removes the incompatible override map', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [
    {
      ns: 'llm-pi-ai',
      revision: 3,
      value: {
        providers: {
          relay: {
            models: [],
            modelOverrides: {
              alpha: { name: 'Alpha Tuned', maxTokens: 4096 },
              dropped: { name: 'Dropped Tune' },
            },
          },
        },
      },
    },
  ]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }, { id: 'beta' }] })
  const plan = await planModelListSave({ llm, settings, providerId: 'relay', modelIds: ['alpha', 'beta'] })
  assert.equal(plan.ok, true)
  assert.deepEqual(plan.operations, [
    {
      op: 'set',
      path: ['providers', 'relay', 'models'],
      value: [{ name: 'Alpha Tuned', maxTokens: 4096, id: 'alpha' }, { id: 'beta' }],
    },
    { op: 'unset', path: ['providers', 'relay', 'modelOverrides'] },
  ])
})

test('saving standalone provider rows and DeepSeek API uses each provider profile models path', async () => {
  const directory = [
    { provider: 'custom-row', settingsNs: 'custom-row', settingsPath: [] },
    { provider: 'deepseek-official', settingsNs: 'llm-deepseek-api-key', settingsPath: [] },
  ]
  const model = { id: 'deepseek-chat', name: 'DeepSeek Chat', inputModalities: ['text'] }
  const descriptors = [
    {
      ns: 'custom-row',
      revision: 2,
      value: { provider: 'custom-row', models: [{ id: 'row-a', name: 'Row A' }, { id: 'row-b' }] },
    },
    {
      ns: 'llm-deepseek-api-key',
      revision: 9,
      value: {
        apiKeyEnv: '[redacted]',
        baseURL: 'https://api.deepseek.invalid',
        models: [model, { id: 'deepseek-reasoner', name: 'DeepSeek Reasoner' }],
      },
    },
  ]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, {
    'custom-row': [{ id: 'row-a' }, { id: 'row-b' }],
    'deepseek-official': [{ id: 'deepseek-chat' }, { id: 'deepseek-reasoner' }],
  })
  assert.deepEqual([...editableProviderIds(llm, settings)], ['custom-row', 'deepseek-official'])
  const row = await saveProviderModels({ llm, settings, providerId: 'custom-row', modelIds: ['row-b'] })
  assert.deepEqual(row.models, ['row-b'])
  assert.deepEqual(settings.calls.mutate.at(-1), {
    ns: 'custom-row',
    revision: 2,
    operations: [{ op: 'set', path: ['models'], value: [{ id: 'row-b' }] }],
  })
  const api = await saveProviderModels({ llm, settings, providerId: 'deepseek-official', modelIds: ['deepseek-chat'] })
  assert.deepEqual(api.models, ['deepseek-chat'])
  assert.deepEqual(settings.calls.mutate.at(-1), {
    ns: 'llm-deepseek-api-key',
    revision: 9,
    operations: [{ op: 'set', path: ['models'], value: [model] }],
  })
  assert.equal(JSON.stringify(settings.calls.mutate.at(-1)).includes('apiKeyEnv'), false)
})

test('providers without an editable models field are not offered for saving', async () => {
  const directory = [{ provider: 'deepseek-account', settingsNs: 'llm-deepseek-account', settingsPath: [] }]
  const descriptors = [{ ns: 'llm-deepseek-account', revision: 4, value: { modelOverrides: {}, maxTokens: 1234 } }]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { 'deepseek-account': [{ id: 'deepseek-chat' }] })
  assert.deepEqual([...editableProviderIds(llm, settings)], [])
  const result = await saveProviderModels({
    llm,
    settings,
    providerId: 'deepseek-account',
    modelIds: ['deepseek-chat'],
  })
  assert.equal(result.ok, false)
  assert.equal(result.code, 'MODEL_LIST_UNSUPPORTED')
  assert.equal(settings.calls.mutate.length, 0)
  assert.deepEqual([...editableProviderIds(llm, undefined)], [])
  const unavailable = await saveProviderModels({
    llm,
    settings: undefined,
    providerId: 'deepseek-account',
    modelIds: ['deepseek-chat'],
  })
  assert.equal(unavailable.code, 'SETTINGS_UNAVAILABLE')
})

test('save rejects empty selections, unknown models, unavailable catalogs, and never mutates on rejected plans', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [{ ns: 'llm-pi-ai', revision: 1, value: { providers: { relay: { models: [] } } } }]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }] })
  const empty = await saveProviderModels({ llm, settings, providerId: 'relay', modelIds: [] })
  assert.equal(empty.code, 'EMPTY_SELECTION')
  assert.match(empty.message, /DSH cannot save an empty model list/)
  assert.equal(
    (await saveProviderModels({ llm, settings, providerId: 'relay', modelIds: ['alpha', 'forged'] })).code,
    'MODEL_NOT_AVAILABLE',
  )
  assert.equal(
    (await saveProviderModels({ llm, settings, providerId: 'unknown', modelIds: ['alpha'] })).code,
    'MODEL_LIST_UNSUPPORTED',
  )
  const broken = await saveProviderModels({
    llm: {
      ...llm,
      listModels: async () => {
        throw new Error('down')
      },
    },
    settings,
    providerId: 'relay',
    modelIds: ['alpha'],
  })
  assert.equal(broken.code, 'CATALOG_UNAVAILABLE')
  assert.equal(settings.calls.mutate.length, 0)
})

test('save reports revision conflicts and sanitizes settings rejections', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [{ ns: 'llm-pi-ai', revision: 5, value: { providers: { relay: { models: [] } } } }]
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }] })
  const conflict = await saveProviderModels({
    llm,
    settings: fakeSettings(descriptors, async () => {
      throw Object.assign(new Error('stale'), { code: 'SETTINGS_CONFLICT' })
    }),
    providerId: 'relay',
    modelIds: ['alpha'],
  })
  assert.equal(conflict.code, 'SETTINGS_CONFLICT')
  assert.match(conflict.message, /changed after they were read/)
  const rejected = await saveProviderModels({
    llm,
    settings: fakeSettings(descriptors, async () => {
      throw Object.assign(new Error('Invalid model list with sk-abcdefghijklmnop'), { code: 'SETTINGS_REJECTED' })
    }),
    providerId: 'relay',
    modelIds: ['alpha'],
  })
  assert.equal(rejected.code, 'SAVE_REJECTED')
  assert.match(rejected.message, /Invalid model list/)
  assert.equal(rejected.message.includes('abcdefghijklmnop'), false)
})

test('editable discovery reads the provider directory and settings once across editable, managed, and malformed entries', () => {
  const directory = [
    { provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] },
    { provider: 'other', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'other'] },
    { provider: 'workbuddy', settingsNs: 'include:workbuddy', settingsPath: [] },
    { provider: 'broken', settingsNs: 'missing', settingsPath: [] },
    { provider: 'malformed', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 42] },
    null,
  ]
  const descriptors = [
    { ns: 'llm-pi-ai', revision: 2, value: { providers: { relay: { models: [] }, other: { models: [{ id: 'm' }] } } } },
    { ns: 'include:workbuddy', revision: 1, value: { regions: { cn: { enabledModelIds: ['m'] } } } },
  ]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, {})
  assert.deepEqual([...editableProviderIds(llm, settings)], ['relay', 'other'])
  assert.equal(settings.calls.describe.length, 1)
})

test('validateSaveRequest accepts only bounded provider and model id arrays', () => {
  assert.deepEqual(validateSaveRequest({ provider: ' relay ', models: [' alpha ', 'beta', 'alpha'] }), {
    ok: true,
    provider: 'relay',
    models: ['alpha', 'beta'],
  })
  for (const body of [
    null,
    [],
    'x',
    {},
    { provider: 'p' },
    { provider: 'p', models: 'm' },
    { provider: '', models: ['m'] },
    { provider: 'p', models: [1] },
    { provider: 'p', models: [''] },
    { provider: 'p', models: ['\t'] },
    { provider: 'p', models: ['m'.repeat(257)] },
    { provider: 'p', models: ['m\n'] },
    { provider: 'p', models: Array.from({ length: 513 }, (_, i) => `m${i}`) },
  ]) {
    assert.equal(validateSaveRequest(body).ok, false, JSON.stringify(body).slice(0, 100))
  }
})

test('save admits models confirmed by discovery and keeps tuned rows for ids already saved', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const alpha = { id: 'alpha', name: 'Tuned Alpha', maxTokens: 1024 }
  const descriptors = [{ ns: 'llm-pi-ai', revision: 4, value: { providers: { relay: { models: [alpha] } } } }]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }] })
  const result = await saveProviderModels({
    llm,
    settings,
    providerId: 'relay',
    modelIds: ['beta', 'alpha'],
    includePrevious: true,
    admitMissing: async missing => {
      assert.deepEqual(missing, ['beta'])
      return {
        ok: true,
        models: [
          { id: 'beta', name: 'Beta' },
          { id: 'beta', name: 'Duplicate' },
        ],
      }
    },
  })
  assert.equal(result.ok, true)
  assert.deepEqual(result.models, ['alpha', 'beta'])
  assert.deepEqual(result.previous, { models: [alpha] })
  assert.deepEqual(settings.calls.mutate[0].operations, [
    { op: 'set', path: ['providers', 'relay', 'models'], value: [alpha, { id: 'beta', name: 'Beta' }] },
  ])
})

test('save still rejects an id discovery does not confirm and does not mutate', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [{ ns: 'llm-pi-ai', revision: 1, value: { providers: { relay: { models: [{ id: 'alpha' }] } } } }]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'alpha' }] })
  const rejected = await saveProviderModels({
    llm,
    settings,
    providerId: 'relay',
    modelIds: ['alpha', 'forged'],
    admitMissing: async () => ({ ok: true, models: [] }),
  })
  assert.equal(rejected.code, 'MODEL_NOT_AVAILABLE')
  const failed = await saveProviderModels({
    llm,
    settings,
    providerId: 'relay',
    modelIds: ['alpha', 'forged'],
    admitMissing: async () => {
      throw new Error('discovery down')
    },
  })
  assert.equal(failed.code, 'MODEL_NOT_AVAILABLE')
  assert.equal(settings.calls.mutate.length, 0)
})

test('restore writes the captured rows and overrides back with the current revision', async () => {
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const previous = [{ id: 'alpha', name: 'Tuned Alpha' }]
  const overrides = { alpha: { name: 'Tuned Alpha' } }
  const descriptors = [{ ns: 'llm-pi-ai', revision: 8, value: { providers: { relay: { models: [{ id: 'beta' }] } } } }]
  const settings = fakeSettings(descriptors)
  const llm = fakeLlm([], directory, { relay: [{ id: 'beta' }] })
  const restored = await restoreProviderModels({
    llm,
    settings,
    providerId: 'relay',
    snapshot: { models: previous, modelOverrides: overrides },
  })
  assert.deepEqual(restored, {
    ok: true,
    provider: 'relay',
    namespace: 'llm-pi-ai',
    models: ['alpha'],
    count: 1,
  })
  assert.deepEqual(settings.calls.mutate, [
    {
      ns: 'llm-pi-ai',
      revision: 8,
      operations: [
        { op: 'set', path: ['providers', 'relay', 'models'], value: previous },
        { op: 'set', path: ['providers', 'relay', 'modelOverrides'], value: overrides },
      ],
    },
  ])
})
