import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyFailure,
  DEFAULT_MAX_TOKENS,
  DEFAULT_RETRY_DELAY_MS,
  DEFAULT_TIMEOUT_MS,
  EXPECTED_REPLY,
  normalizeProbeReply,
  PROBE_PROMPT,
  probeModel,
  sanitizeDetail,
} from '../lib/probe.js'

test('defaults are deliberately small and bounded', () => {
  assert.equal(DEFAULT_MAX_TOKENS, 16)
  assert.equal(DEFAULT_TIMEOUT_MS, 30_000)
  assert.equal(DEFAULT_RETRY_DELAY_MS, 750)
  assert.equal(EXPECTED_REPLY, 'ROLLCALL_OK')
  assert.equal(PROBE_PROMPT, 'Reply with exactly ROLLCALL_OK and nothing else.')
})

test('classifyFailure separates provider-wide, model-specific, transient, and ambiguous failures', () => {
  const cases = [
    [{ code: 'AUTH', status: 401, message: 'invalid key' }, 'unavailable', true, false],
    [{ code: 'AUTH', status: 403, message: 'model forbidden' }, 'unavailable', false, false],
    [{ code: 'HTTP_403', status: 403 }, 'unavailable', false, false],
    [{ code: 'MISSING_CREDENTIAL' }, 'unavailable', true, false],
    [{ code: 'INVALID_CREDENTIAL' }, 'unavailable', true, false],
    [{ code: 'ACCOUNT_SIGN_IN_REQUIRED' }, 'unavailable', true, false],
    [{ code: 'QUOTA', message: 'insufficient balance' }, 'unavailable', true, false],
    [{ code: 'ACCOUNT_QUOTA' }, 'unavailable', true, false],
    [{ code: 'HTTP_402' }, 'unavailable', true, false],
    [{ code: 'NO_ADAPTER' }, 'unavailable', true, false],
    [{ code: 'UNKNOWN_MODEL' }, 'unavailable', false, false],
    [{ code: 'MODEL_UNSUPPORTED' }, 'unavailable', false, false],
    [{ code: 'PI_AI_ERROR', status: 404 }, 'unavailable', false, false],
    [
      { code: 'INVALID_REQUEST', status: 400, message: 'Invalid model: foo does not exist' },
      'unavailable',
      false,
      false,
    ],
    [{ code: 'INVALID_REQUEST', status: 400, message: '无可用渠道' }, 'unavailable', false, false],
    [{ code: 'INVALID_REQUEST', status: 400, message: 'Invalid parameter max_tokens' }, 'inconclusive', false, false],
    [{ code: 'PI_AI_ERROR', status: 503, message: 'Service unavailable' }, 'inconclusive', false, true],
    [{ code: 'RATE_LIMIT', status: 429 }, 'inconclusive', false, true],
    [{ code: 'HTTP_429' }, 'inconclusive', false, true],
    [{ code: 'TIMEOUT' }, 'inconclusive', false, true],
    [{ code: 'SERVER', status: 500 }, 'inconclusive', false, true],
    [{ code: 'TRANSPORT' }, 'inconclusive', false, true],
    [{ code: 'EMPTY_RESPONSE' }, 'inconclusive', false, true],
    [{ code: 'MALFORMED_RESPONSE' }, 'inconclusive', false, true],
    [{ code: 'STREAM_CLOSED' }, 'inconclusive', false, true],
    [{ code: 'PI_AI_ERROR', message: 'upstream reset' }, 'inconclusive', false, true],
    [{ code: 'INVALID_REQUEST', status: 400, message: 'bad schema' }, 'inconclusive', false, false],
    [{ code: 'UNSUPPORTED_OPTION', message: 'max_tokens unsupported' }, 'inconclusive', false, false],
    [{ code: 'CONTEXT_WINDOW_EXCEEDED' }, 'inconclusive', false, false],
    [{ code: 'CONTENT_REFUSED' }, 'unavailable', false, false],
    [{ code: 'HTTP_418' }, 'inconclusive', false, false],
    [{ code: 'mystery', message: 'Something odd' }, 'inconclusive', false, false],
    [{}, 'inconclusive', false, false],
  ]
  for (const [failure, status, providerWide, retryable] of cases) {
    const result = classifyFailure(failure)
    assert.equal(result.status, status, JSON.stringify(failure))
    assert.equal(result.providerWide, providerWide, JSON.stringify(failure))
    assert.equal(result.retryable, retryable, JSON.stringify(failure))
  }
})

test('sanitizeDetail strips control characters, secrets, and excess length', () => {
  const raw =
    'Bad\u0000 key sk-abcdefghijklmnop; Authorization: Bearer abc.def.ghi; https://example.test/v1?api_key=secret123&x=1  \n done'
  const clean = sanitizeDetail(raw)
  assert.equal(clean.includes('abcdefghijklmnop'), false)
  assert.equal(clean.includes('abc.def.ghi'), false)
  assert.equal(clean.includes('secret123'), false)
  assert.match(clean, /\[redacted\]/)
  assert.match(clean, /api_key=\[redacted\]&x=1/)
  assert.equal(clean.includes('\n'), false)
  assert.equal(sanitizeDetail('x'.repeat(1000), 40).length, 40)
  assert.ok(sanitizeDetail('x'.repeat(1000), 40).endsWith('…'))
  assert.equal(sanitizeDetail(undefined), '')
})

function finiteClock(step = 0) {
  const clock = { value: 0 }
  return {
    clock,
    now: () => clock.value,
    tick: (amount = step) => {
      clock.value += amount
    },
  }
}

function terminalStream(events, tick) {
  return _options =>
    (async function* () {
      for (const event of events) {
        tick(10)
        if (event.type === 'throw') throw event.error
        yield event
      }
    })()
}

test('probeModel returns available only after matching visible text, with first-token and total latency', async () => {
  const time = finiteClock()
  const seen = []
  const llm = {
    stream(options) {
      seen.push(options)
      return terminalStream(
        [
          { type: 'usage', usage: { inputTokens: 5, outputTokens: 1, totalTokens: 6 } },
          { type: 'text-delta', index: 0, text: 'ROLL' },
          { type: 'text-delta', index: 0, text: 'CALL_OK' },
          { type: 'block-end', index: 0, block: { type: 'text', text: ` ${EXPECTED_REPLY}\n` } },
          { type: 'finish', reason: { kind: 'stop' } },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({ llm, provider: 'demo', model: 'demo-chat', now: time.now })
  assert.equal(result.ok, true)
  assert.equal(result.provider, 'demo')
  assert.equal(result.model, 'demo-chat')
  assert.equal(result.status, 'available')
  assert.equal(result.code, 'OK')
  assert.equal(result.providerWide, false)
  assert.equal(result.attempts, 1)
  assert.equal(result.firstTokenMs, 20)
  assert.equal(result.latencyMs, 50)
  assert.equal(result.finish, 'stop')
  assert.deepEqual(result.usage, { inputTokens: 5, outputTokens: 1, totalTokens: 6 })
  assert.equal(seen.length, 1)
  assert.equal(seen[0].provider, 'demo')
  assert.equal(seen[0].model, 'demo-chat')
  assert.equal(seen[0].maxTokens, DEFAULT_MAX_TOKENS)
  assert.deepEqual(seen[0].messages, [{ role: 'user', content: [{ type: 'text', text: PROBE_PROMPT }] }])
  assert.equal(seen[0].signal instanceof AbortSignal, true)
  assert.equal(seen[0].temperature, undefined)
})

test('reply normalization trims outer whitespace but remains exact and case-sensitive', () => {
  assert.equal(normalizeProbeReply(` \r\n${EXPECTED_REPLY}\t `), EXPECTED_REPLY)
  assert.notEqual(normalizeProbeReply('rollcall_ok'), EXPECTED_REPLY)
  assert.notEqual(normalizeProbeReply(`${EXPECTED_REPLY}.`), EXPECTED_REPLY)
  assert.notEqual(normalizeProbeReply(`prefix ${EXPECTED_REPLY}`), EXPECTED_REPLY)
  assert.equal(normalizeProbeReply(null), '')
})

test('a max-tokens finish counts as available only when the visible text matches', async () => {
  const time = finiteClock()
  const llm = {
    stream: terminalStream(
      [
        { type: 'text-delta', index: 0, text: EXPECTED_REPLY },
        { type: 'finish', reason: { kind: 'max-tokens', maxTokens: 16 } },
      ],
      time.tick,
    ),
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now })
  assert.equal(result.status, 'available')
  assert.equal(result.code, 'OK')
  assert.equal(result.finish, 'max-tokens')
  assert.equal(result.firstTokenMs, 10)
  assert.equal(result.latencyMs, 20)
})

test('a non-streaming adapter may supply the complete matching text block in block-end', async () => {
  const time = finiteClock()
  const llm = {
    stream: terminalStream(
      [
        { type: 'block-end', index: 0, block: { type: 'text', text: EXPECTED_REPLY } },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      time.tick,
    ),
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now })
  assert.equal(result.status, 'available')
  assert.equal(result.code, 'OK')
  assert.equal(result.firstTokenMs, 10)
  assert.equal(result.latencyMs, 20)
})

test('a transient failure is retried once and a later answer makes the model available', async () => {
  const time = finiteClock()
  const sleeps = []
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      const events =
        calls === 1
          ? [
              { type: 'usage', usage: { inputTokens: 4, outputTokens: 0, totalTokens: 4 } },
              {
                type: 'finish',
                reason: {
                  kind: 'error',
                  failure: { code: 'RATE_LIMIT', status: 429, message: 'slow down sk-abcdefghijklmnop' },
                },
              },
            ]
          : [
              { type: 'usage', usage: { inputTokens: 4, outputTokens: 1, totalTokens: 5 } },
              { type: 'text-delta', index: 0, text: EXPECTED_REPLY },
              { type: 'finish', reason: { kind: 'stop' } },
            ]
      return terminalStream(events, time.tick)(options)
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    now: time.now,
    sleep: async ms => {
      sleeps.push(ms)
      time.tick(100)
    },
  })
  assert.equal(calls, 2)
  assert.deepEqual(sleeps, [DEFAULT_RETRY_DELAY_MS])
  assert.equal(result.status, 'available')
  assert.equal(result.code, 'OK')
  assert.equal(result.attempts, 2)
  assert.equal(result.firstTokenMs, 20)
  assert.equal(result.latencyMs, 150)
  assert.deepEqual(result.usage, { inputTokens: 8, outputTokens: 1, totalTokens: 9 })
  assert.equal('detail' in result, false)
})

test('persistent transient failures are reported as inconclusive after at most two attempts', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      return terminalStream(
        [
          {
            type: 'finish',
            reason: {
              kind: 'error',
              failure: { code: 'RATE_LIMIT', status: 429, message: 'slow down sk-abcdefghijklmnop' },
            },
          },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now, sleep: async () => {} })
  assert.equal(calls, 2)
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'RATE_LIMIT')
  assert.equal(result.attempts, 2)
  assert.equal(result.providerWide, false)
  assert.equal(result.detail.includes('abcdefghijklmnop'), false)
  assert.equal('retryable' in result, false)
})

test('provider-wide auth and quota failures stop immediately and remain flagged for the UI', async () => {
  for (const failure of [
    { code: 'AUTH', status: 401, message: 'bad key' },
    { code: 'QUOTA', message: 'insufficient balance' },
    { code: 'INVALID_CREDENTIAL', message: 'bad credential' },
  ]) {
    const time = finiteClock()
    let calls = 0
    const llm = {
      stream(options) {
        calls += 1
        return terminalStream([{ type: 'finish', reason: { kind: 'error', failure } }], time.tick)(options)
      },
    }
    const result = await probeModel({
      llm,
      provider: 'p',
      model: 'm',
      now: time.now,
      sleep: async () => {
        throw new Error('must not sleep')
      },
    })
    assert.equal(calls, 1)
    assert.equal(result.status, 'unavailable')
    assert.equal(result.providerWide, true)
    assert.equal(result.attempts, 1)
  }
})

test('a model-specific error is unavailable without retry or batch-level flag', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      return terminalStream(
        [{ type: 'finish', reason: { kind: 'error', failure: { code: 'UNKNOWN_MODEL', message: 'no such model' } } }],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({ llm, provider: 'p', model: 'missing', now: time.now, sleep: async () => {} })
  assert.equal(calls, 1)
  assert.equal(result.status, 'unavailable')
  assert.equal(result.code, 'UNKNOWN_MODEL')
  assert.equal(result.providerWide, false)
})

test('thrown adapter errors are classified instead of escaping the probe', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      if (calls === 1) throw Object.assign(new Error('forbidden model'), { code: 'AUTH', status: 403 })
      return terminalStream([{ type: 'finish', reason: { kind: 'stop' } }], time.tick)(options)
    },
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now })
  assert.equal(calls, 1)
  assert.equal(result.status, 'unavailable')
  assert.equal(result.code, 'AUTH')
  assert.equal(result.providerWide, false)
  assert.equal(result.detail, 'forbidden model')
})

test('a request that never completes times out, is aborted, retried once, and reported as inconclusive', async () => {
  let calls = 0
  const signals = []
  const llm = {
    stream(options) {
      calls += 1
      signals.push(options.signal)
      return (async function* () {
        await new Promise((_resolve, reject) => {
          if (options.signal.aborted) {
            reject(Object.assign(new Error('aborted'), { name: 'AbortError' }))
            return
          }
          options.signal.addEventListener(
            'abort',
            () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
            { once: true },
          )
        })
      })()
    },
  }
  const started = performance.now()
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'slow',
    timeoutMs: 20,
    retryDelayMs: 1,
    sleep: async () => {},
  })
  const elapsed = performance.now() - started
  assert.equal(calls, 2)
  assert.equal(
    signals.every(signal => signal.aborted),
    true,
  )
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'TIMEOUT')
  assert.equal(result.attempts, 2)
  assert.equal(result.providerWide, false)
  assert.match(result.detail, /^No complete response within \d+ ms\.$/)
  assert.ok(elapsed >= 30 && elapsed < 2000, `unexpected elapsed ${elapsed}`)
})

test('external cancellation aborts the upstream signal, does not retry, and never reports available', async () => {
  let calls = 0
  const controller = new AbortController()
  const llm = {
    stream(options) {
      calls += 1
      return (async function* () {
        await new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' })),
            { once: true },
          )
          controller.abort()
        })
      })()
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    signal: controller.signal,
    sleep: async () => {
      throw new Error('must not sleep')
    },
  })
  assert.equal(calls, 1)
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'ABORTED')
  assert.equal(result.attempts, 1)
  assert.equal(result.providerWide, false)
})

test('cancellation during retry sleep stops without another attempt', async () => {
  const time = finiteClock()
  const controller = new AbortController()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      return terminalStream(
        [{ type: 'finish', reason: { kind: 'error', failure: { code: 'RATE_LIMIT' } } }],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    signal: controller.signal,
    now: time.now,
    timeoutMs: 1000,
    sleep: async () => {
      controller.abort()
      throw Object.assign(new Error('aborted'), { name: 'AbortError' })
    },
  })
  assert.equal(calls, 1)
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'ABORTED')
})

test('matching text without a terminal finish is inconclusive and retryable once', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      return terminalStream([{ type: 'text-delta', index: 0, text: EXPECTED_REPLY }], time.tick)(options)
    },
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now, sleep: async () => {} })
  assert.equal(calls, 2)
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'STREAM_CLOSED')
  assert.equal(result.attempts, 2)
  assert.equal(result.firstTokenMs, 10)
})

test('a normal finish without visible assistant text is never available', async () => {
  const scenarios = [
    [],
    [{ type: 'text-delta', index: 0, text: '   \n\t' }],
    [{ type: 'reasoning-delta', index: 0, text: EXPECTED_REPLY }],
    [{ type: 'tool-call-delta', index: 0, id: 'call-1', name: 'ping', argumentsDelta: EXPECTED_REPLY }],
    [{ type: 'block-end', index: 0, block: { type: 'reasoning', text: EXPECTED_REPLY } }],
  ]
  for (const visibleEvents of scenarios) {
    const time = finiteClock()
    let calls = 0
    const llm = {
      stream(options) {
        calls += 1
        return terminalStream([...visibleEvents, { type: 'finish', reason: { kind: 'stop' } }], time.tick)(options)
      },
    }
    const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now, sleep: async () => {} })
    assert.equal(calls, 2, JSON.stringify(visibleEvents))
    assert.equal(result.status, 'inconclusive', JSON.stringify(visibleEvents))
    assert.equal(result.code, 'EMPTY_RESPONSE')
    assert.equal(result.attempts, 2)
    assert.equal('firstTokenMs' in result, false)
    assert.equal('detail' in result, true)
  }
})

test('visible text that does not exactly match the fixed reply is a mismatch without retry or raw echo', async () => {
  for (const reply of [
    'OK',
    'rollcall_ok',
    `${EXPECTED_REPLY}!`,
    `The answer is ${EXPECTED_REPLY}`,
    'I cannot help with that.',
  ]) {
    const time = finiteClock()
    let calls = 0
    const llm = {
      stream(options) {
        calls += 1
        return terminalStream(
          [
            { type: 'reasoning-delta', index: 0, text: EXPECTED_REPLY },
            { type: 'text-delta', index: 1, text: reply },
            { type: 'finish', reason: { kind: 'stop' } },
          ],
          time.tick,
        )(options)
      },
    }
    const result = await probeModel({
      llm,
      provider: 'p',
      model: 'm',
      now: time.now,
      sleep: async () => {
        throw new Error('must not retry a wrong reply')
      },
    })
    assert.equal(calls, 1, reply)
    assert.equal(result.status, 'mismatch', reply)
    assert.equal(result.code, 'UNEXPECTED_CONTENT')
    assert.equal(result.providerWide, false)
    assert.equal(result.attempts, 1)
    assert.equal(result.firstTokenMs, 20)
    assert.equal(result.latencyMs, 30)
    assert.equal(result.finish, 'stop')
    assert.equal(
      result.detail,
      'Expected the complete visible reply to be ROLLCALL_OK.',
      'diagnostic is constant and never echoes the model output',
    )
  }
})

test('an empty or malformed response is not called available', async () => {
  const time = finiteClock()
  const llm = {
    stream: terminalStream(
      [{ type: 'finish', reason: { kind: 'error', failure: { code: 'EMPTY_RESPONSE', message: 'empty completion' } } }],
      time.tick,
    ),
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now, sleep: async () => {} })
  assert.equal(result.status, 'inconclusive')
  assert.equal(result.code, 'EMPTY_RESPONSE')
  assert.equal(result.attempts, 2)
})

test('a terminal finish without a valid reason is never treated as available', async () => {
  for (const reason of [undefined, null, {}, { kind: '' }, { kind: 42 }]) {
    const time = finiteClock()
    let calls = 0
    const llm = {
      stream(options) {
        calls += 1
        return terminalStream([{ type: 'finish', reason }], time.tick)(options)
      },
    }
    const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now, sleep: async () => {} })
    assert.equal(calls, 2)
    assert.equal(result.status, 'inconclusive')
    assert.equal(result.code, 'MALFORMED_RESPONSE')
    assert.equal(result.attempts, 2)
  }
})

test('a content refusal is unavailable rather than a successful probe', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      return terminalStream(
        [
          { type: 'text-delta', index: 0, text: 'I cannot comply.' },
          { type: 'finish', reason: { kind: 'error', failure: { code: 'CONTENT_REFUSED', message: 'refused' } } },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({ llm, provider: 'p', model: 'm', now: time.now })
  assert.equal(calls, 1)
  assert.equal(result.status, 'unavailable')
  assert.equal(result.code, 'CONTENT_REFUSED')
  assert.equal(result.providerWide, false)
  assert.equal(result.attempts, 1)
})

test('probeModel rejects a missing LLM service', async () => {
  await assert.rejects(() => probeModel({ llm: null, provider: 'p', model: 'm' }), TypeError)
})

test('a max-tokens finish retries once with a higher output cap and can then match', async () => {
  const time = finiteClock()
  const caps = []
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      caps.push(options.maxTokens)
      const text = calls === 1 ? 'ROLL' : EXPECTED_REPLY
      return terminalStream(
        [
          { type: 'text-delta', index: 0, text },
          { type: 'finish', reason: { kind: 'max-tokens' } },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    maxTokens: 16,
    now: time.now,
    sleep: async () => {},
  })
  assert.deepEqual(caps, [16, 256])
  assert.equal(result.status, 'available')
  assert.equal(result.attempts, 2)
  assert.equal(result.finish, 'max-tokens')
})

test('a max-tokens finish that still does not match stays a mismatch after the raised retry', async () => {
  const time = finiteClock()
  const caps = []
  const llm = {
    stream(options) {
      caps.push(options.maxTokens)
      return terminalStream(
        [
          { type: 'text-delta', index: 0, text: 'not the token' },
          { type: 'finish', reason: { kind: 'max-tokens' } },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    maxTokens: 16,
    now: time.now,
    sleep: async () => {},
  })
  assert.deepEqual(caps, [16, 256])
  assert.equal(result.status, 'mismatch')
  assert.equal(result.code, 'UNEXPECTED_CONTENT')
  assert.equal(result.attempts, 2)
  assert.equal(result.detail.includes('not the token'), false)
})

test('an output cap that cannot be raised does not retry a mismatched reply', async () => {
  const time = finiteClock()
  let calls = 0
  const llm = {
    stream(options) {
      calls += 1
      assert.equal(options.maxTokens, 4096)
      return terminalStream(
        [
          { type: 'text-delta', index: 0, text: 'ROLL' },
          { type: 'finish', reason: { kind: 'max-tokens' } },
        ],
        time.tick,
      )(options)
    },
  }
  const result = await probeModel({
    llm,
    provider: 'p',
    model: 'm',
    maxTokens: 4096,
    now: time.now,
    sleep: async () => {
      throw new Error('must not retry when the output cap is already at the limit')
    },
  })
  assert.equal(calls, 1)
  assert.equal(result.status, 'mismatch')
  assert.equal(result.attempts, 1)
})
