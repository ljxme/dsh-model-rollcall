import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { Readable } from 'node:stream'
import { isLikelyNonChatModel, readCatalog } from '../lib/catalog.js'
import { HttpError, MAX_BODY_BYTES, readJsonBody, sendJson, validateProbeRequest } from '../lib/http.js'
import { createRouteHandlers } from '../lib/routes.js'
import { EXPECTED_REPLY } from '../lib/probe.js'
import { ROUTES, Config, apply, inject, name } from '../index.js'

test('non-chat heuristic skips obvious embedding and media utility models without hiding multimodal chat models', () => {
  for (const id of ['text-embedding-3-small', 'qwen3-embedding', 'bge-reranker-v2-m3', 'rerank-v1', 'whisper-1', 'tts-1', 'gpt-4o-mini-tts', 'dall-e-3', 'omni-moderation-latest', 'gemini-2.5-flash-veo']) {
    assert.equal(isLikelyNonChatModel(id), true, id)
  }
  for (const id of ['gpt-4o', 'gpt-4o-audio-preview', 'gemini-2.5-flash-image-preview', 'deepseek-chat', 'claude-sonnet-4', 'my-embedded-chat', 'llama-3.2-11b-vision-instruct']) {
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
      if (id === 'broken') throw Object.assign(new Error('catalog failed with Bearer abc.def.ghi'), { code: 'DISCOVERY_FAILED' })
      return []
    },
  }
  const catalog = await readCatalog(llm)
  assert.equal(catalog.length, 3)
  assert.equal(catalog[0].id, 'alpha')
  assert.deepEqual(catalog[0].models.map(model => model.id), ['alpha-chat', 'text-embedding-3-small'])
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
  assert.deepEqual(await readJsonBody(request([Buffer.from('{"provider":"p",'), Buffer.from('"model":"m"}')])), { provider: 'p', model: 'm' })
  await assert.rejects(() => readJsonBody(request(['{}'], 'text/plain')), error => error instanceof HttpError && error.status === 415)
  await assert.rejects(() => readJsonBody(request(['{bad'])), error => error instanceof HttpError && error.status === 400 && error.code === 'INVALID_JSON')
  await assert.rejects(() => readJsonBody(request(['[]'])), error => error instanceof HttpError && error.status === 400 && error.code === 'INVALID_BODY')
  await assert.rejects(() => readJsonBody(request([Buffer.alloc(MAX_BODY_BYTES), Buffer.from('x')])), error => error instanceof HttpError && error.status === 413)
})

test('validateProbeRequest trims identifiers and rejects missing, oversized, or control-character inputs', () => {
  assert.deepEqual(validateProbeRequest({ provider: ' demo ', model: ' model-x ' }), { ok: true, provider: 'demo', model: 'model-x' })
  for (const body of [null, [], 'x', { provider: 'p' }, { provider: 1, model: 'm' }, { provider: '', model: 'm' }, { provider: 'p', model: '   ' }, { provider: 'p', model: 'm'.repeat(257) }, { provider: 'p\n', model: 'm' }, { provider: 'p', model: 'm\u0000' }]) {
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

function fakeLlm() {
  const calls = []
  return {
    calls,
    listProviders: () => [{ id: 'demo', name: 'Demo' }],
    async listModels(id) {
      if (id !== 'demo') throw new Error('unknown provider')
      return [{ id: 'good', name: 'Good' }, { id: 'bad', name: 'Bad' }, { id: 'limited', name: 'Limited' }]
    },
    stream(options) {
      calls.push(options)
      const events = options.model === 'good'
        ? [
          { type: 'usage', usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 } },
          { type: 'text-delta', index: 0, text: EXPECTED_REPLY },
          { type: 'finish', reason: { kind: 'stop' } },
        ]
        : [{ type: 'finish', reason: { kind: 'error', failure: options.model === 'bad' ? { code: 'UNKNOWN_MODEL', message: 'model vanished' } : { code: 'QUOTA', message: 'insufficient balance' } } }]
      return (async function* () { for (const event of events) yield event })()
    },
  }
}

async function postJson(url, body, headers = {}) {
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) })
}

test('catalog route returns a non-cacheable, sanitized model catalog for GET only', async () => {
  const routes = createRouteHandlers({ llm: fakeLlm() })
  await withServer(routes.catalog, async (origin) => {
    const response = await fetch(`${origin}/catalog`)
    assert.equal(response.status, 200)
    assert.match(response.headers.get('content-type'), /^application\/json; charset=utf-8/)
    assert.equal(response.headers.get('cache-control'), 'no-store')
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff')
    const payload = await response.json()
    assert.equal(payload.ok, true)
    assert.deepEqual(payload.providers[0].models.map(model => model.id), ['good', 'bad', 'limited'])
    const wrongMethod = await postJson(`${origin}/catalog`, {})
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'GET')
    assert.equal((await wrongMethod.json()).error.code, 'METHOD_NOT_ALLOWED')
  })
})

test('probe route validates method, media type, JSON, and field shapes before touching the provider', async () => {
  const llm = fakeLlm()
  const routes = createRouteHandlers({ llm, probeOptions: { sleep: async () => {} } })
  await withServer(routes.probe, async (origin) => {
    const wrongMethod = await fetch(`${origin}/probe`)
    assert.equal(wrongMethod.status, 405)
    assert.equal(wrongMethod.headers.get('allow'), 'POST')
    assert.equal((await wrongMethod.json()).error.code, 'METHOD_NOT_ALLOWED')

    const wrongType = await fetch(`${origin}/probe`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: '{}' })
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
  const routes = createRouteHandlers({ llm, probeOptions: { maxTokens: 7 } })
  await withServer(routes.probe, async (origin) => {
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
  const routes = createRouteHandlers({ llm, config })
  await withServer(async (req, res) => {
    if (req.url === '/catalog') return routes.catalog(req, res)
    return routes.probe(req, res)
  }, async (origin) => {
    const catalog = await (await fetch(`${origin}/catalog`)).json()
    assert.deepEqual(catalog.limits, { concurrency: 5, maxTokens: 9, timeoutMs: 5_000 })
    const probe = await (await postJson(`${origin}/probe`, { provider: 'demo', model: 'good' })).json()
    assert.equal(probe.status, 'available')
    assert.equal(llm.calls.length, 1)
    assert.equal(llm.calls[0].maxTokens, 9)
  })
})

test('probe route reports model-specific and provider-wide failures as ordinary verdicts', async () => {
  const llm = fakeLlm()
  const routes = createRouteHandlers({ llm, probeOptions: { sleep: async () => {} } })
  await withServer(routes.probe, async (origin) => {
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
  const started = new Promise(resolve => { startedResolve = resolve })
  const llm = {
    listProviders: () => [{ id: 'demo', name: 'Demo' }],
    stream(options) {
      upstreamSignal = options.signal
      startedResolve()
      return (async function* () {
        await new Promise((resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })), { once: true })
        })
      })()
    },
  }
  const routes = createRouteHandlers({ llm, probeOptions: { timeoutMs: 5000, sleep: async () => {} } })
  await withServer(routes.probe, async (origin) => {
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
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(upstreamSignal.aborted, true)
  })
})

test('sendJson is a no-op once a response is already ended or destroyed', () => {
  let touched = false
  const res = { writableEnded: true, destroyed: false, writeHead() { touched = true } }
  sendJson(res, 200, { ok: true })
  assert.equal(touched, false)
})

test('Host entry registers both exact routes on webServer and disposes them in reverse order', () => {
  assert.equal(name, 'dsh-model-rollcall')
  assert.deepEqual(inject, ['llm'])
  assert.equal(ROUTES.catalog, '/dsh-model-rollcall/catalog')
  assert.equal(ROUTES.probe, '/dsh-model-rollcall/probe')

  const registrations = []
  let disposeEffect
  const ctx = {
    llm: fakeLlm(),
    inject(names, callback) {
      assert.deepEqual(names, ['webServer'])
      callback({
        webServer: {
          register(route) {
            registrations.push(route)
            return () => { route.disposed = true }
          },
        },
        effect(factory) {
          disposeEffect = factory()
        },
      })
    },
  }
  apply(ctx)
  assert.deepEqual(registrations.map(route => [route.kind, route.path]), [['exact', ROUTES.catalog], ['exact', ROUTES.probe]])
  assert.equal(typeof registrations[0].handler, 'function')
  assert.equal(typeof registrations[1].handler, 'function')
  assert.equal(typeof disposeEffect, 'function')
  disposeEffect()
  assert.equal(registrations.every(route => route.disposed === true), true)
})
