import assert from 'node:assert/strict'
import http from 'node:http'
import { Readable } from 'node:stream'
import test from 'node:test'
import { apply, Config, inject, name, ROUTES } from '../index.js'
import { isLikelyNonChatModel, readCatalog } from '../lib/catalog.js'
import {
  HttpError,
  MAX_BODY_BYTES,
  readJsonBody,
  sendJson,
  validateProbeRequest,
  validateSaveRequest,
} from '../lib/http.js'
import { EXPECTED_REPLY } from '../lib/probe.js'
import { createRouteHandlers } from '../lib/routes.js'

async function waitForWithTimeout(promise, message, timeoutMs = 1_000) {
  let timer
  try {
    await Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(message)), timeoutMs)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

test('non-chat heuristic skips obvious embedding and media utility models without hiding multimodal chat models', () => {
  for (const id of [
    'text-embedding-3-small',
    'qwen3-embedding',
    'bge-reranker-v2-m3',
    'rerank-v1',
    'whisper-1',
    'tts-1',
    'gpt-4o-mini-tts',
    'dall-e-3',
    'omni-moderation-latest',
    'gemini-2.5-flash-veo',
  ]) {
    assert.equal(isLikelyNonChatModel(id), true, id)
  }
  for (const id of [
    'gpt-4o',
    'gpt-4o-audio-preview',
    'gemini-2.5-flash-image-preview',
    'deepseek-chat',
    'claude-sonnet-4',
    'my-embedded-chat',
    'llama-3.2-11b-vision-instruct',
  ]) {
    assert.equal(isLikelyNonChatModel(id), false, id)
  }
  assert.equal(isLikelyNonChatModel(null), false)
})

test('readCatalog returns deduplicated routable providers, flags non-chat models, and isolates provider failures', async () => {
  const llm = {
    listProviders: () => [
      { id: 'alpha', name: 'Alpha' },
      { id: 'broken', name: 'Broken' },
      { id: '', name: '' },
    ],
    async listModels(id) {
      if (id === 'alpha') {
        return [
          { id: 'alpha-chat', name: 'Alpha Chat', description: 'Useful model sk-abcdefghijklmnop' },
          { id: 'alpha-chat', name: 'Duplicate' },
          { id: 'text-embedding-3-small', name: 'Embedding' },
        ]
      }
      if (id === 'broken')
        throw Object.assign(new Error('catalog failed with Bearer abc.def.ghi'), { code: 'DISCOVERY_FAILED' })
      return []
    },
  }
  const catalog = await readCatalog(llm)
  assert.equal(catalog.length, 3)
  assert.equal(catalog[0].id, 'alpha')
  assert.deepEqual(
    catalog[0].models.map(model => model.id),
    ['alpha-chat', 'text-embedding-3-small'],
  )
  assert.equal(catalog[0].models[0].name, 'Alpha Chat')
  assert.equal(catalog[0].models[0].nonChat, false)
  assert.equal(catalog[0].models[0].description.includes('abcdefghijklmnop'), false)
  assert.equal(catalog[0].models[1].nonChat, true)
  assert.equal(catalog[1].id, 'broken')
  assert.deepEqual(catalog[1].models, [])
  assert.match(catalog[1].error, /catalog failed/)
  assert.equal(catalog[1].error.includes('abc.def.ghi'), false)
  assert.equal(catalog[2].id, '')
  assert.equal(catalog[2].name, '')
})

test('readCatalog rejects a missing LLM service', async () => {
  await assert.rejects(() => readCatalog({}), TypeError)
})

test('readJsonBody enforces JSON media type, valid object shape, and a hard byte limit', async () => {
  function request(chunks, contentType = 'application/json; charset=utf-8') {
    const req = Readable.from(chunks)
    req.headers = { 'content-type': contentType }
    return req
  }
  assert.deepEqual(await readJsonBody(request([Buffer.from('{"provider":"p",'), Buffer.from('"model":"m"}')])), {
    provider: 'p',
    model: 'm',
  })
  await assert.rejects(
    () => readJsonBody(request(['{}'], 'text/plain')),
    error => error instanceof HttpError && error.status === 415,
  )
  await assert.rejects(
    () => readJsonBody(request(['{bad'])),
    error => error instanceof HttpError && error.status === 400 && error.code === 'INVALID_JSON',
  )
  await assert.rejects(
    () => readJsonBody(request(['[]'])),
    error => error instanceof HttpError && error.status === 400 && error.code === 'INVALID_BODY',
  )
  await assert.rejects(
    () => readJsonBody(request([Buffer.alloc(MAX_BODY_BYTES), Buffer.from('x')])),
    error => error instanceof HttpError && error.status === 413,
  )
})

test('readJsonBody accepts the largest legal save, which exceeds the old 16 KiB limit', async () => {
  function request(chunks, contentType = 'application/json; charset=utf-8') {
    const req = Readable.from(chunks)
    req.headers = { 'content-type': contentType }
    return req
  }
  const provider = '\u4e00'.repeat(128)
  const models = Array.from({ length: 512 }, (_, index) => {
    const suffix = String.fromCharCode(0x4e00 + (index % 200), 0x4e00 + Math.floor(index / 200))
    return `${'\u4e00'.repeat(254)}${suffix}`
  })
  const body = Buffer.from(JSON.stringify({ provider, models }))
  assert.ok(body.byteLength > 16 * 1024)
  assert.equal(body.byteLength, MAX_BODY_BYTES)
  const parsed = await readJsonBody(request([body]))
  const validated = validateSaveRequest(parsed)
  assert.equal(validated.ok, true)
  if (validated.ok) assert.equal(validated.models.length, 512)
  await assert.rejects(
    () => readJsonBody(request([body, Buffer.from(' ')])),
    error => error instanceof HttpError && error.status === 413 && error.code === 'PAYLOAD_TOO_LARGE',
  )
})

test('validateProbeRequest trims identifiers and rejects missing, oversized, or control-character inputs', () => {
  assert.deepEqual(validateProbeRequest({ provider: ' demo ', model: ' model-x ' }), {
    ok: true,
    provider: 'demo',
    model: 'model-x',
  })
  for (const body of [
    null,
    [],
    'x',
    { provider: 'p' },
    { provider: 1, model: 'm' },
    { provider: '', model: 'm' },
    { provider: 'p', model: '   ' },
    { provider: 'p', model: 'm'.repeat(257) },
    { provider: 'p\n', model: 'm' },
    { provider: 'p', model: 'm\u0000' },
  ]) {
    assert.equal(validateProbeRequest(body).ok, false, JSON.stringify(body))
  }
})

async function withServer(handler, run) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    return await run(`http://127.0.0.1:${port}`)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

function demoDirectory() {
  return [{ provider: 'demo', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'demo'] }]
}

function editableDemoSettings() {
  return {
    describe(options) {
      assert.deepEqual(options, { redactSecrets: true })
      return [
        {
          ns: 'llm-pi-ai',
          revision: 1,
          value: { providers: { demo: { models: ['good', 'bad', 'limited'].map(id => ({ id })) } } },
        },
      ]
    },
  }
}

function fakeLlm() {
  const calls = []
  return {
    calls,
    listProviders: () => [{ id: 'demo', name: 'Demo' }],
    listConfigurableProviders: () => demoDirectory(),
    async listModels(id) {
      if (id !== 'demo') throw new Error('unknown provider')
      return [
        { id: 'good', name: 'Good' },
        { id: 'bad', name: 'Bad' },
        { id: 'limited', name: 'Limited' },
      ]
    },
    stream(options) {
      calls.push(options)
      const events =
        options.model === 'good'
          ? [
              { type: 'usage', usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 } },
              { type: 'text-delta', index: 0, text: EXPECTED_REPLY },
              { type: 'finish', reason: { kind: 'stop' } },
            ]
          : [
              {
                type: 'finish',
                reason: {
                  kind: 'error',
                  failure:
                    options.model === 'bad'
                      ? { code: 'UNKNOWN_MODEL', message: 'model vanished' }
                      : { code: 'QUOTA', message: 'insufficient balance' },
                },
              },
            ]
      return (async function* () {
        for (const event of events) yield event
      })()
    },
  }
}

async function postJson(url, body, headers = {}) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  })
}

test('catalog route returns a non-cacheable, sanitized model catalog for GET only', async () => {
  const routes = createRouteHandlers({ llm: fakeLlm(), settings: () => editableDemoSettings() })
  await withServer(routes.catalog, async origin => {
    const response = await fetch(`${origin}/catalog`)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^application\/json; charset=utf-8/)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.providers[0].savable, true)
    assert.equal(payload.providers[0].namespace, 'llm-pi-ai')
    assert.deepEqual(
      payload.providers[0].models.map(model => model.id),
      ['good', 'bad', 'limited'],
    )
    const wrongMethod = await postJson(`${origin}/catalog`, {})
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'GET')
    assert.equal((await wrongMethod.json()).error.code, 'METHOD_NOT_ALLOWED')
  })
})

test('catalog and probe stay within providers whose model list is editable in DSH settings', async () => {
  const listed = []
  const streams = []
  const llm = {
    listProviders: () => [
      { id: 'editable', name: 'Editable' },
      { id: 'workbuddy', name: 'WorkBuddy' },
      { id: 'account', name: 'DeepSeek Account' },
    ],
    async listModels(id) {
      listed.push(id)
      return [{ id: `${id}-model`, name: 'Model' }]
    },
    listConfigurableProviders: () => [
      { provider: 'editable', settingsNs: 'include:llm-pi-ai', settingsPath: ['providers', 'editable'] },
      { provider: 'workbuddy', settingsNs: 'include:dsh-connect-workbuddy', settingsPath: [] },
      { provider: 'account', settingsNs: 'include:llm-deepseek-account', settingsPath: [] },
    ],
    stream() {
      streams.push('called')
      throw new Error('managed providers must not be streamed')
    },
  }
  const settings = {
    describe: () => [
      { ns: 'include:llm-pi-ai', revision: 1, value: { providers: { editable: { models: [] } } } },
      {
        ns: 'include:dsh-connect-workbuddy',
        revision: 1,
        value: { regions: { cn: { enabledModelIds: ['workbuddy-model'] } } },
      },
      { ns: 'include:llm-deepseek-account', revision: 1, value: { modelOverrides: {} } },
    ],
  }
  const routes = createRouteHandlers({ llm, settings: () => settings })
  await withServer(routes.catalog, async origin => {
    const response = await fetch(`${origin}/catalog`)
    assert.equal(response.status, 200)
    const payload = await response.json()
    assert.deepEqual(
      payload.providers.map(provider => provider.id),
      ['editable'],
    )
    assert.equal(payload.providers[0].savable, true)
    assert.equal(payload.providers[0].namespace, 'include:llm-pi-ai')
    assert.deepEqual(
      payload.providers[0].models.map(model => model.id),
      ['editable-model'],
    )
    assert.deepEqual(listed, ['editable'], 'managed catalogs are never read')
  })
  await withServer(routes.probe, async origin => {
    for (const provider of ['workbuddy', 'account']) {
      const response = await postJson(`${origin}/probe`, { provider, model: `${provider}-model` })
      assert.equal(response.status, 409)
      assert.equal((await response.json()).error.code, 'PROVIDER_NOT_EDITABLE')
    }
    assert.deepEqual(streams, [], 'managed providers are never probed')
  })
  const noSettings = createRouteHandlers({ llm, settings: () => undefined })
  await withServer(noSettings.catalog, async origin => {
    const payload = await (await fetch(`${origin}/catalog`)).json()
    assert.deepEqual(payload.providers, [])
  })
  await withServer(noSettings.probe, async origin => {
    const response = await postJson(`${origin}/probe`, { provider: 'editable', model: 'editable-model' })
    assert.equal(response.status, 409)
    assert.equal((await response.json()).error.code, 'PROVIDER_NOT_EDITABLE')
  })
  assert.deepEqual(streams, [])
})

test('probe route validates method, media type, JSON, and field shapes before touching the provider', async () => {
  const llm = fakeLlm()
  const routes = createRouteHandlers({
    llm,
    settings: () => editableDemoSettings(),
    probeOptions: { sleep: async () => {} },
  })
  await withServer(routes.probe, async origin => {
    const wrongMethod = await fetch(`${origin}/probe`)
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'POST')
    assert.equal((await wrongMethod.json()).error.code, 'METHOD_NOT_ALLOWED')

    const wrongType = await fetch(`${origin}/probe`, {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: '{}',
    })
    assert.equal(wrongType.status, 415)
    assert.equal((await wrongType.json()).error.code, 'UNSUPPORTED_MEDIA_TYPE')

    const invalidJson = await postJson(`${origin}/probe`, '{bad')
    assert.equal(invalidJson.status, 400)
    assert.equal((await invalidJson.json()).error.code, 'INVALID_JSON')

    const badShape = await postJson(`${origin}/probe`, { provider: 'demo' })
    assert.equal(badShape.status, 400)
    assert.equal((await badShape.json()).error.code, 'BAD_REQUEST')

    const unknownProvider = await postJson(`${origin}/probe`, { provider: 'not-configured', model: 'good' })
    assert.equal(unknownProvider.status, 404)
    assert.equal((await unknownProvider.json()).error.code, 'PROVIDER_NOT_FOUND')

    assert.equal(llm.calls.length, 0)
  })
})

test('probe route returns an available verdict with latency, usage, and no secret material', async () => {
  const llm = fakeLlm()
  const routes = createRouteHandlers({ llm, settings: () => editableDemoSettings(), probeOptions: { maxTokens: 7 } })
  await withServer(routes.probe, async origin => {
    const response = await postJson(`${origin}/probe`, { provider: 'demo', model: 'good' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.equal(payload.status, 'available')
    assert.equal(payload.code, 'OK')
    assert.equal(payload.provider, 'demo')
    assert.equal(payload.model, 'good')
    assert.equal(payload.attempts, 1)
    assert.equal(typeof payload.latencyMs, 'number')
    assert.equal(typeof payload.firstTokenMs, 'number')
    assert.ok(payload.firstTokenMs >= 0)
    assert.deepEqual(payload.usage, { inputTokens: 5, outputTokens: 1, totalTokens: 6 })
    assert.equal('detail' in payload, false)
    assert.equal(llm.calls.length, 1)
    assert.equal(llm.calls[0].maxTokens, 7)
    assert.equal(JSON.stringify(payload).includes('apiKey'), false)
  })
})

test('validated deployment Config drives catalog limits and Host probe parameters', async () => {
  const llm = fakeLlm()
  const config = Config({ maxTokens: 9, concurrency: 5, timeoutMs: 5_000 })
  const routes = createRouteHandlers({ llm, config, settings: () => editableDemoSettings() })
  await withServer(
    async (req, res) => {
      if (req.url === '/catalog') return routes.catalog(req, res)
      return routes.probe(req, res)
    },
    async origin => {
      const catalog = await (await fetch(`${origin}/catalog`)).json()
      assert.deepEqual(catalog.limits, { concurrency: 5, maxTokens: 9, timeoutMs: 5_000 })
      const probe = await (await postJson(`${origin}/probe`, { provider: 'demo', model: 'good' })).json()
      assert.equal(probe.status, 'available')
      assert.equal(llm.calls.length, 1)
      assert.equal(llm.calls[0].maxTokens, 9)
    },
  )
})

test('live volatile Config updates drive later catalog limits and probe requests without rebuilding routes', async () => {
  const llm = fakeLlm()
  const values = {
    timeoutMs: 30_000,
    retryDelayMs: 750,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  }
  const live = Object.fromEntries(Object.keys(values).map(key => [key, { get: () => values[key] }]))
  const routes = createRouteHandlers({ llm, config: live, settings: () => editableDemoSettings() })
  await withServer(
    async (req, res) => {
      if (req.url === '/catalog') return routes.catalog(req, res)
      return routes.probe(req, res)
    },
    async origin => {
      const first = await (await fetch(`${origin}/catalog`)).json()
      assert.deepEqual(first.limits, { concurrency: 3, maxTokens: 16, timeoutMs: 30_000 })
      Object.assign(values, {
        timeoutMs: 5_000,
        retryDelayMs: 0,
        maxTokens: 41,
        concurrency: 9,
        embedInProviderCards: false,
      })
      const second = await (await fetch(`${origin}/catalog`)).json()
      assert.deepEqual(second.limits, { concurrency: 9, maxTokens: 41, timeoutMs: 5_000 })
      const probe = await (await postJson(`${origin}/probe`, { provider: 'demo', model: 'good' })).json()
      assert.equal(probe.status, 'available')
      assert.equal(llm.calls.length, 1)
      assert.equal(llm.calls[0].maxTokens, 41)
    },
  )
})

test('probe route reports model-specific and provider-wide failures as ordinary verdicts', async () => {
  const llm = fakeLlm()
  const routes = createRouteHandlers({
    llm,
    settings: () => editableDemoSettings(),
    probeOptions: { sleep: async () => {} },
  })
  await withServer(routes.probe, async origin => {
    const bad = await postJson(`${origin}/probe`, { provider: 'demo', model: 'bad' })
    assert.equal(bad.status, 200)
    const badPayload = await bad.json()
    assert.equal(badPayload.status, 'unavailable')
    assert.equal(badPayload.providerWide, false)
    assert.equal(badPayload.code, 'UNKNOWN_MODEL')
    assert.equal(badPayload.detail, 'model vanished')

    const limited = await postJson(`${origin}/probe`, { provider: 'demo', model: 'limited' })
    assert.equal(limited.status, 200)
    const limitedPayload = await limited.json()
    assert.equal(limitedPayload.status, 'unavailable')
    assert.equal(limitedPayload.providerWide, true)
    assert.equal(limitedPayload.code, 'QUOTA')
    assert.equal(limitedPayload.attempts, 1)
  })
})

test('closing the HTTP response cancels the upstream probe signal', async () => {
  let upstreamSignal
  let startedResolve
  let abortedResolve
  const started = new Promise(resolve => {
    startedResolve = resolve
  })
  const aborted = new Promise(resolve => {
    abortedResolve = resolve
  })
  const llm = {
    listProviders: () => [{ id: 'demo', name: 'Demo' }],
    listConfigurableProviders: () => demoDirectory(),
    stream(options) {
      upstreamSignal = options.signal
      startedResolve()
      return (async function* () {
        await new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => {
              abortedResolve()
              reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
            },
            { once: true },
          )
        })
      })()
    },
  }
  const routes = createRouteHandlers({
    llm,
    settings: () => editableDemoSettings(),
    probeOptions: { timeoutMs: 5000, sleep: async () => {} },
  })
  await withServer(routes.probe, async origin => {
    const controller = new AbortController()
    const pending = fetch(`${origin}/probe`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'demo', model: 'slow' }),
      signal: controller.signal,
    }).catch(error => error)
    await started
    assert.equal(upstreamSignal.aborted, false)
    controller.abort()
    const settled = await pending
    assert.equal(settled.name, 'AbortError')
    await waitForWithTimeout(aborted, 'Upstream probe was not aborted after the client cancelled')
    assert.equal(upstreamSignal.aborted, true)
  })
})

test('sendJson is a no-op once a response is already ended or destroyed', () => {
  let touched = false
  const res = {
    writableEnded: true,
    destroyed: false,
    writeHead() {
      touched = true
    },
  }
  sendJson(res, 200, { ok: true })
  assert.equal(touched, false)
})

test('save route persists checked models through Settings with revision and returns safe errors', async () => {
  const base = fakeLlm()
  const directory = [{ provider: 'demo', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'demo'] }]
  const revision = 12
  const mutations = []
  const settings = {
    describe(options) {
      assert.deepEqual(options, { redactSecrets: true })
      return [{ ns: 'llm-pi-ai', revision, value: { providers: { demo: { apiKeyEnv: '[redacted]', models: [] } } } }]
    },
    async mutate(ns, operations, expectedRevision) {
      mutations.push({ ns, operations, expectedRevision })
      if (mutations.length === 2) throw Object.assign(new Error('stale'), { code: 'SETTINGS_CONFLICT' })
    },
  }
  const llm = { ...base, listConfigurableProviders: () => directory }
  const routes = createRouteHandlers({ llm, settings: () => settings })
  await withServer(
    async (req, res) => {
      const path = new URL(req.url, 'http://localhost').pathname
      return path === ROUTES.probe ? routes.probe(req, res) : routes.save(req, res)
    },
    async origin => {
      await withServer(routes.catalog, async catalogOrigin => {
        const catalog = await (await fetch(`${catalogOrigin}/catalog`)).json()
        assert.equal(catalog.providers[0].savable, true)
      })
      assert.equal((await fetch(`${origin}/save`)).status, 405)
      assert.equal(
        (await postJson(`${origin}/save`, { provider: 'demo', models: ['good', 'not-in-catalog'] })).status,
        400,
      )
      assert.equal((await postJson(`${origin}/save`, { provider: 'demo', models: [] })).status, 400)
      const saved = await postJson(`${origin}/save`, { provider: 'demo', models: ['good', 'good'] })
      assert.equal(saved.status, 200)
      assert.equal(saved.headers.get('cache-control'), 'no-store')
      assert.deepEqual(await saved.json(), {
        ok: true,
        provider: 'demo',
        namespace: 'llm-pi-ai',
        models: ['good'],
        count: 1,
      })
      assert.deepEqual(mutations, [
        {
          ns: 'llm-pi-ai',
          expectedRevision: 12,
          operations: [{ op: 'set', path: ['providers', 'demo', 'models'], value: [{ id: 'good' }] }],
        },
      ])
      const conflict = await postJson(`${origin}/save`, { provider: 'demo', models: ['good'] })
      assert.equal(conflict.status, 409)
      assert.equal((await conflict.json()).error.code, 'SETTINGS_CONFLICT')

      const discoveredDirectory = demoDirectory()
      const kept = { id: 'good', name: 'Kept' }
      let discoveredRevision = 3
      const discoveredMutations = []
      const discoveredSettings = {
        describe() {
          return [
            {
              ns: 'llm-pi-ai',
              revision: discoveredRevision,
              value: { providers: { demo: { models: [structuredClone(kept)] } } },
            },
          ]
        },
        async mutate(_ns, operations, expectedRevision) {
          discoveredMutations.push({ operations: structuredClone(operations), expectedRevision })
          discoveredRevision += 1
        },
      }
      const discoveredLlm = {
        ...base,
        listConfigurableProviders: () => discoveredDirectory,
        async listModels() {
          return [{ id: 'good', name: 'Good' }]
        },
        async discoverModels() {
          return [
            { id: 'good', name: 'Good' },
            { id: 'beta', name: 'Beta' },
          ]
        },
      }
      const discoveredRoutes = createRouteHandlers({ llm: discoveredLlm, settings: () => discoveredSettings })
      await withServer(
        async (req, res) => {
          const path = new URL(req.url, 'http://localhost').pathname
          return path.endsWith('/restore') ? discoveredRoutes.restore(req, res) : discoveredRoutes.save(req, res)
        },
        async discoveredOrigin => {
          const savedDiscovered = await postJson(`${discoveredOrigin}/save`, {
            provider: 'demo',
            models: ['good', 'beta'],
          })
          assert.equal(savedDiscovered.status, 200)
          const savedBody = await savedDiscovered.json()
          assert.deepEqual(savedBody.models, ['good', 'beta'])
          assert.match(savedBody.undoToken, /^[a-f0-9]{32}$/)
          assert.equal('previous' in savedBody, false)
          assert.deepEqual(discoveredMutations[0].operations[0].value, [kept, { id: 'beta', name: 'Beta' }])
          const restored = await postJson(`${discoveredOrigin}/restore`, {
            provider: 'demo',
            undoToken: savedBody.undoToken,
          })
          assert.equal(restored.status, 200)
          assert.deepEqual((await restored.json()).models, ['good'])
          assert.deepEqual(discoveredMutations[1].operations[0].value, [kept])
          const again = await postJson(`${discoveredOrigin}/restore`, {
            provider: 'demo',
            undoToken: savedBody.undoToken,
          })
          assert.equal(again.status, 404)
          assert.equal((await again.json()).error.code, 'UNDO_NOT_FOUND')
        },
      )
      const expiredRoutes = createRouteHandlers({
        llm: discoveredLlm,
        settings: () => discoveredSettings,
        undoTtlMs: 0,
      })
      await withServer(expiredRoutes.save, async expiredOrigin => {
        const expiredSave = await postJson(`${expiredOrigin}/save`, { provider: 'demo', models: ['good', 'beta'] })
        const expiredBody = await expiredSave.json()
        await withServer(expiredRoutes.restore, async restoreOrigin => {
          const expired = await postJson(`${restoreOrigin}/restore`, {
            provider: 'demo',
            undoToken: expiredBody.undoToken,
          })
          assert.equal(expired.status, 409)
          assert.equal((await expired.json()).error.code, 'UNDO_EXPIRED')
        })
      })
      const unsupported = createRouteHandlers({
        llm: { ...base, listConfigurableProviders: () => [] },
        settings: () => settings,
      })
      await withServer(unsupported.catalog, async catalogOrigin => {
        const catalog = await (await fetch(`${catalogOrigin}/catalog`)).json()
        assert.deepEqual(catalog.providers, [])
      })
    },
  )
})

test('Host entry registers catalog, probe, refresh, and save routes on webServer and disposes them in reverse order', () => {
  assert.equal(name, 'dsh-model-rollcall')
  assert.deepEqual(inject, ['llm'])
  assert.equal(ROUTES.catalog, '/dsh-model-rollcall/catalog')
  assert.equal(ROUTES.probe, '/dsh-model-rollcall/probe')
  assert.equal(ROUTES.refresh, '/dsh-model-rollcall/refresh')
  assert.equal(ROUTES.save, '/dsh-model-rollcall/save')
  assert.equal(ROUTES.restore, '/dsh-model-rollcall/restore')

  const registrations = []
  let disposeEffect
  let disposePresentation
  let presentationConfigured
  let presentationDisposed = false
  const owner = {}
  const ctx = {
    llm: fakeLlm(),
    fiber: owner,
    inject(names, callback) {
      if (names[0] === 'settings') {
        assert.deepEqual(names, ['settings'])
        callback({
          settings: {
            configure(presentation, instance) {
              presentationConfigured = { presentation, instance }
              return () => {
                presentationDisposed = true
              }
            },
          },
          effect(factory) {
            disposePresentation = factory()
          },
        })
        return
      }
      assert.deepEqual(names, ['webServer'])
      callback({
        webServer: {
          register(route) {
            registrations.push(route)
            return () => {
              route.disposed = true
            }
          },
        },
        effect(factory) {
          disposeEffect = factory()
        },
      })
    },
  }
  apply(ctx)
  assert.deepEqual(
    registrations.map(route => [route.kind, route.path]),
    [
      ['exact', ROUTES.catalog],
      ['exact', ROUTES.probe],
      ['exact', ROUTES.refresh],
      ['exact', ROUTES.save],
      ['exact', ROUTES.restore],
    ],
  )
  assert.equal(
    registrations.every(route => typeof route.handler === 'function'),
    true,
  )
  assert.equal(typeof disposeEffect, 'function')
  assert.deepEqual(presentationConfigured, { presentation: { auto: false }, instance: owner })
  assert.equal(typeof disposePresentation, 'function')
  disposeEffect()
  assert.equal(
    registrations.every(route => route.disposed === true),
    true,
  )
  disposePresentation()
  assert.equal(presentationDisposed, true)
})

test('Host entry resolves optional settings at request time and reports saves unavailable without it', async () => {
  const llm = fakeLlm()
  let registrations
  const ctx = {
    llm,
    get(name) {
      assert.equal(name, 'settings')
      return undefined
    },
    inject(_names, callback) {
      callback({
        webServer: {
          register(route) {
            if (registrations === undefined) registrations = new Map()
            registrations.set(route.path, route)
            return () => {}
          },
        },
        effect(factory) {
          factory()
        },
      })
    },
  }
  apply(ctx)
  const save = registrations.get(ROUTES.save)
  await withServer(save.handler, async origin => {
    const response = await postJson(`${origin}${ROUTES.save}`, { provider: 'demo', models: ['good'] })
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'SETTINGS_UNAVAILABLE')
  })
})
