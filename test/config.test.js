import test from 'node:test'
import assert from 'node:assert/strict'
import { Config, DEFAULT_CONFIG, DEFAULT_CONCURRENCY, DEFAULT_MAX_TOKENS, DEFAULT_RETRY_DELAY_MS, DEFAULT_TIMEOUT_MS } from '../lib/config.js'
import * as entry from '../index.js'

test('Config provides documented defaults and is exported from the Host entry', () => {
  assert.deepEqual(Config({}), {
    timeoutMs: DEFAULT_TIMEOUT_MS,
    retryDelayMs: DEFAULT_RETRY_DELAY_MS,
    maxTokens: DEFAULT_MAX_TOKENS,
    concurrency: DEFAULT_CONCURRENCY,
  })
  assert.deepEqual(Config({}), { timeoutMs: 30_000, retryDelayMs: 750, maxTokens: 16, concurrency: 3 })
  assert.deepEqual(DEFAULT_CONFIG, Config({}))
  assert.equal(Object.isFrozen(DEFAULT_CONFIG), true)
  assert.equal(entry.Config, Config)
})

test('Config accepts partial overrides and keeps every unspecified default', () => {
  assert.deepEqual(Config({ timeoutMs: 45_000 }), { timeoutMs: 45_000, retryDelayMs: 750, maxTokens: 16, concurrency: 3 })
  assert.deepEqual(Config({ retryDelayMs: 0, concurrency: 1 }), { timeoutMs: 30_000, retryDelayMs: 0, maxTokens: 16, concurrency: 1 })
  assert.deepEqual(Config({ maxTokens: 4_096, concurrency: 16 }), { timeoutMs: 30_000, retryDelayMs: 750, maxTokens: 4_096, concurrency: 16 })
})

test('Config rejects invalid types, non-integers, and out-of-range deployment values', () => {
  const invalid = [
    { timeoutMs: 999 },
    { timeoutMs: 600_001 },
    { timeoutMs: '30000' },
    { retryDelayMs: -1 },
    { retryDelayMs: 60_001 },
    { maxTokens: 0 },
    { maxTokens: 4_097 },
    { maxTokens: 1.5 },
    { concurrency: 0 },
    { concurrency: 17 },
    { concurrency: 2.5 },
  ]
  for (const config of invalid) {
    assert.throws(() => Config(config), TypeError, JSON.stringify(config))
  }
})
