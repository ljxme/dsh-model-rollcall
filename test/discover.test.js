import assert from 'node:assert/strict'
import http from 'node:http'
import test from 'node:test'
import { apply, ROUTES } from '../index.js'
import { discoverProviderModels } from '../lib/discover.js'
import { validateRefreshRequest } from '../lib/http.js'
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

function editableFixture(options = {}) {
  const calls = { describe: [], discover: [], mutate: [] }
  const directory = [{ provider: 'relay', settingsNs: 'llm-pi-ai', settingsPath: ['providers', 'relay'] }]
  const descriptors = [
    {
      ns: 'llm-pi-ai',
      revision: 5,
      value: {
        providers: {
          relay: {
            baseURL: ' https://relay.invalid/v1 ',
            api: ' openai-completions ',
            apiKeyEnv: 'RELAY_API_KEY',
            models: [{ id: 'saved' }],
            ...(options.profile ?? {}),
          },
          other: { models: [{ id: 'untouched' }] },
        },
      },
    },
  ]
  const settings =
    options.settings === undefined
      ? {
          describe(opts) {
            calls.describe.push(opts)
            return structuredClone(descriptors)
          },
          async mutate(...args) {
            calls.mutate.push(args)
          },
        }
      : options.settings
  const llm = {
    listProviders: () => [{ id: 'relay', name: 'Relay' }],
    listConfigurableProviders: () => directory,
    async listModels() {
      return [{ id: 'saved' }]
    },
    ...(options.discover === false
      ? {}
      : {
          async discoverModels(ns, request, signal) {
            calls.discover.push({ ns, request: structuredClone(request), signal })
            return options.discover === undefined
              ? [
                  { id: 'saved', name: 'Saved Chat' },
                  { id: 'new-chat', name: 'New Chat' },
                ]
              : options.discover(ns, request, signal)
          },
        }),
  }
  return { llm, settings, calls }
}

async function withServer(handler, run) {
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch(() => {
      if (!res.headersSent) res.writeHead(500)
      res.end()
    })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  try {
    return await run(`http://127.0.0.1:${server.address().port}`)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
}

function postJson(url, body) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
}

test('discovery reads the saved non-secret endpoint fields, normalizes models, and never mutates settings', async () => {
  const fixture = editableFixture({
    discover: () => [
      { id: 'saved', name: 'Saved Chat', contextWindow: 128000 },
      { id: 'new-chat', name: '  New\u0000   Chat  ', description: '  Listed   model  ' },
      { id: 'saved', name: 'Duplicate' },
      { id: 'text-embedding-3-small', name: 'Embedding' },
      { id: 'blank-name', name: '   ' },
      null,
      { id: '' },
      { id: 'bad\nid' },
      { id: 'x'.repeat(257) },
      { id: 42 },
    ],
  })
  const controller = new AbortController()
  const result = await discoverProviderModels({
    llm: fixture.llm,
    settings: fixture.settings,
    providerId: 'relay',
    signal: controller.signal,
  })
  assert.deepEqual(result, {
    ok: true,
    provider: 'relay',
    models: [
      { id: 'saved', name: 'Saved Chat', nonChat: false },
      { id: 'new-chat', name: 'New Chat', description: 'Listed model', nonChat: false },
      { id: 'text-embedding-3-small', name: 'Embedding', nonChat: true },
      { id: 'blank-name', name: 'blank-name', nonChat: false },
    ],
  })
  assert.deepEqual(fixture.calls.describe, [{ redactSecrets: true }])
  assert.deepEqual(fixture.calls.discover, [
    {
      ns: 'llm-pi-ai',
      request: { provider: 'relay', baseURL: 'https://relay.invalid/v1', api: 'openai-completions' },
      signal: controller.signal,
    },
  ])
  assert.equal('apiKey' in fixture.calls.discover[0].request, false)
  assert.equal(JSON.stringify(fixture.calls.discover).includes('RELAY_API_KEY'), false)
  assert.deepEqual(fixture.calls.mutate, [])
})

test('discovery asks only by provider when the stored profile has no endpoint overrides', async () => {
  const fixture = editableFixture({ profile: { baseURL: '   ', api: 42 } })
  const result = await discoverProviderModels({ llm: fixture.llm, settings: fixture.settings, providerId: 'relay' })
  assert.equal(result.ok, true)
  assert.deepEqual(fixture.calls.discover[0].request, { provider: 'relay' })
})

test('discovery rejects missing settings, uneditable providers, missing capability, empty catalogs, and sanitizes failures', async () => {
  const base = editableFixture()
  assert.equal(
    (await discoverProviderModels({ llm: base.llm, settings: undefined, providerId: 'relay' })).code,
    'SETTINGS_UNAVAILABLE',
  )
  assert.equal(
    (
      await discoverProviderModels({
        llm: base.llm,
        settings: {
          describe: () => {
            throw new Error('denied')
          },
        },
        providerId: 'relay',
      })
    ).code,
    'SETTINGS_UNAVAILABLE',
  )
  assert.equal(
    (await discoverProviderModels({ llm: base.llm, settings: base.settings, providerId: 'missing' })).code,
    'MODEL_LIST_UNSUPPORTED',
  )
  const noCapability = editableFixture({ discover: false })
  assert.deepEqual(
    await discoverProviderModels({ llm: noCapability.llm, settings: noCapability.settings, providerId: 'relay' }),
    {
      ok: false,
      code: 'DISCOVERY_UNAVAILABLE',
      message: 'Model discovery is unavailable in this DSH version.',
    },
  )
  for (const code of ['NO_DISCOVERY', 'DISCOVERY_UNSUPPORTED']) {
    const unsupported = editableFixture({
      discover: () => {
        throw Object.assign(new Error('protocol has no listing'), { code })
      },
    })
    assert.deepEqual(
      await discoverProviderModels({ llm: unsupported.llm, settings: unsupported.settings, providerId: 'relay' }),
      {
        ok: false,
        code: 'DISCOVERY_UNAVAILABLE',
        message: 'protocol has no listing',
      },
    )
  }
  const failed = editableFixture({
    discover: () => {
      throw Object.assign(new Error('Bearer abcdefghijklmnop sk-1234567890abcdef'), { code: 'DISCOVERY_FAILED' })
    },
  })
  const failure = await discoverProviderModels({ llm: failed.llm, settings: failed.settings, providerId: 'relay' })
  assert.equal(failure.code, 'DISCOVERY_FAILED')
  assert.equal(failure.message, 'Bearer [redacted] [redacted]')
  for (const listed of [[], [{ id: '' }, { id: 'bad\nid' }]]) {
    const empty = editableFixture({ discover: () => listed })
    assert.deepEqual(await discoverProviderModels({ llm: empty.llm, settings: empty.settings, providerId: 'relay' }), {
      ok: false,
      code: 'DISCOVERY_EMPTY',
      message: 'The provider did not advertise any models.',
    })
  }
})

test('validateRefreshRequest accepts a bounded provider identifier and rejects malformed bodies', () => {
  assert.deepEqual(validateRefreshRequest({ provider: ' relay ', ignored: true }), { ok: true, provider: 'relay' })
  for (const body of [
    null,
    [],
    'relay',
    {},
    { provider: 1 },
    { provider: '' },
    { provider: '   ' },
    { provider: 'p'.repeat(129) },
    { provider: 'a\nb' },
    { provider: 'a\u0000b' },
  ]) {
    assert.equal(validateRefreshRequest(body).ok, false, JSON.stringify(body))
  }
})

test('refresh route returns the full discovered catalog for editable registered providers without caching', async () => {
  const fixture = editableFixture()
  const routes = createRouteHandlers({ llm: fixture.llm, settings: () => fixture.settings })
  await withServer(routes.refresh, async origin => {
    const method = await fetch(`${origin}/refresh`)
    assert.equal(method.status, 405)
    assert.equal(method.headers.get('allow'), 'POST')
    assert.equal((await postJson(`${origin}/refresh`, {})).status, 400)
    const missing = await postJson(`${origin}/refresh`, { provider: 'missing' })
    assert.equal(missing.status, 404)
    assert.equal((await missing.json()).error.code, 'PROVIDER_NOT_FOUND')
    const response = await postJson(`${origin}/refresh`, { provider: ' relay ' })
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.deepEqual(await response.json(), {
      ok: true,
      provider: 'relay',
      models: [
        { id: 'saved', name: 'Saved Chat', nonChat: false },
        { id: 'new-chat', name: 'New Chat', nonChat: false },
      ],
    })
  })
  assert.equal(fixture.calls.discover.length, 1)
  assert.deepEqual(fixture.calls.mutate, [])
})

test('refresh route maps unavailable discovery, failures, and missing settings to bounded errors', async () => {
  for (const [options, status, code] of [
    [{ discover: false }, 501, 'DISCOVERY_UNAVAILABLE'],
    [{ discover: () => [] }, 502, 'DISCOVERY_EMPTY'],
    [
      {
        discover: () => {
          throw Object.assign(new Error('upstream failed'), { code: 'DISCOVERY_FAILED' })
        },
      },
      502,
      'DISCOVERY_FAILED',
    ],
  ]) {
    const fixture = editableFixture(options)
    const routes = createRouteHandlers({ llm: fixture.llm, settings: () => fixture.settings })
    await withServer(routes.refresh, async origin => {
      const response = await postJson(`${origin}/refresh`, { provider: 'relay' })
      assert.equal(response.status, status, code)
      const payload = await response.json()
      assert.equal(payload.ok, false)
      assert.equal(payload.error.code, code)
    })
  }
  const fixture = editableFixture()
  const routes = createRouteHandlers({ llm: fixture.llm, settings: () => undefined })
  await withServer(routes.refresh, async origin => {
    const response = await postJson(`${origin}/refresh`, { provider: 'relay' })
    assert.equal(response.status, 503)
    assert.equal((await response.json()).error.code, 'SETTINGS_UNAVAILABLE')
  })
  assert.equal(fixture.calls.discover.length, 0)
})

test('closing the refresh response aborts upstream discovery', async () => {
  let upstreamSignal
  let startedResolve
  let abortedResolve
  const started = new Promise(resolve => {
    startedResolve = resolve
  })
  const aborted = new Promise(resolve => {
    abortedResolve = resolve
  })
  const fixture = editableFixture({
    discover: (_ns, _request, signal) => {
      upstreamSignal = signal
      startedResolve()
      return new Promise((_resolve, reject) => {
        signal.addEventListener(
          'abort',
          () => {
            abortedResolve()
            reject(Object.assign(new Error('aborted'), { name: 'AbortError', code: 'ABORTED' }))
          },
          { once: true },
        )
      })
    },
  })
  const routes = createRouteHandlers({ llm: fixture.llm, settings: () => fixture.settings })
  await withServer(routes.refresh, async origin => {
    const controller = new AbortController()
    const pending = fetch(`${origin}/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ provider: 'relay' }),
      signal: controller.signal,
    }).catch(error => error)
    await started
    assert.equal(upstreamSignal.aborted, false)
    controller.abort()
    const settled = await pending
    assert.equal(settled.name, 'AbortError')
    await waitForWithTimeout(aborted, 'Upstream discovery was not aborted after the client closed the response')
    assert.equal(upstreamSignal.aborted, true)
  })
})

test('Host registers the refresh route alongside catalog, probe, and save', async () => {
  assert.equal(ROUTES.refresh, '/dsh-model-rollcall/refresh')
  const fixture = editableFixture()
  let registrations
  apply({
    llm: fixture.llm,
    get(name) {
      assert.equal(name, 'settings')
      return fixture.settings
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
  })
  assert.deepEqual(
    [...registrations.keys()],
    [ROUTES.catalog, ROUTES.probe, ROUTES.refresh, ROUTES.save, ROUTES.restore],
  )
  await withServer(registrations.get(ROUTES.refresh).handler, async origin => {
    const response = await postJson(`${origin}${ROUTES.refresh}`, { provider: 'relay' })
    assert.equal(response.status, 200)
    assert.equal((await response.json()).models.length, 2)
  })
})
