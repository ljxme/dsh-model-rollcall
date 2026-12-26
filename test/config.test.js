import assert from 'node:assert/strict'
import test from 'node:test'
import * as entry from '../index.js'
import {
  Config,
  DEFAULT_COLLAPSE_IN_PROVIDER_CARDS,
  DEFAULT_CONCURRENCY,
  DEFAULT_CONFIG,
  DEFAULT_EMBED_IN_PROVIDER_CARDS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_RETRY_DELAY_MS,
  DEFAULT_TIMEOUT_MS,
  readConfig,
} from '../lib/config.js'

const defaults = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS,
  collapseInProviderCards: DEFAULT_COLLAPSE_IN_PROVIDER_CARDS,
})
const fieldNames = Object.keys(defaults)
const volatileWrite = Symbol.for('cosmokit.volatile.write')

test('Config provides documented defaults as live DSH-compatible volatile fields', () => {
  const live = Config({})
  assert.deepEqual(readConfig(live), defaults)
  assert.deepEqual(readConfig(live), {
    timeoutMs: 30_000,
    retryDelayMs: 750,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
  for (const field of fieldNames) {
    assert.equal(typeof live[field].get, 'function', `${field} exposes a stable live reference`)
    assert.equal(
      volatileWrite in live[field],
      true,
      `${field} carries the protocol marker DSH uses to detect volatile config`,
    )
    assert.equal(Config.dict[field].meta.volatile, true, `${field} is included by DSH settings.describe`)
  }
  assert.equal(DEFAULT_EMBED_IN_PROVIDER_CARDS, true)
  assert.equal(DEFAULT_COLLAPSE_IN_PROVIDER_CARDS, true)
  assert.deepEqual(readConfig(), defaults)
  assert.deepEqual(readConfig(DEFAULT_CONFIG), defaults)
  assert.deepEqual(DEFAULT_CONFIG, defaults)
  assert.equal(Object.isFrozen(DEFAULT_CONFIG), true)
  assert.equal(entry.Config, Config)
})

test('Config accepts partial overrides and keeps every unspecified default', () => {
  assert.deepEqual(readConfig(Config({ timeoutMs: 45_000 })), {
    timeoutMs: 45_000,
    retryDelayMs: 750,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
  assert.deepEqual(readConfig(Config({ retryDelayMs: 0, concurrency: 1 })), {
    timeoutMs: 30_000,
    retryDelayMs: 0,
    maxTokens: 16,
    concurrency: 1,
    embedInProviderCards: true,
    collapseInProviderCards: true,
  })
  assert.deepEqual(readConfig(Config({ maxTokens: 4_096, concurrency: 16, embedInProviderCards: false })), {
    timeoutMs: 30_000,
    retryDelayMs: 750,
    maxTokens: 4_096,
    concurrency: 16,
    embedInProviderCards: false,
    collapseInProviderCards: true,
  })
  assert.deepEqual(readConfig(Config({ collapseInProviderCards: false })), {
    timeoutMs: 30_000,
    retryDelayMs: 750,
    maxTokens: 16,
    concurrency: 3,
    embedInProviderCards: true,
    collapseInProviderCards: false,
  })
})

test('readConfig takes a fresh snapshot so in-place volatile updates reach later operations', () => {
  let current = { ...defaults }
  const source = Object.fromEntries(fieldNames.map(field => [field, { get: () => current[field] }]))
  assert.deepEqual(readConfig(source), defaults)
  const first = readConfig(source)
  current = {
    timeoutMs: 12_000,
    retryDelayMs: 0,
    maxTokens: 64,
    concurrency: 8,
    embedInProviderCards: false,
    collapseInProviderCards: false,
  }
  assert.deepEqual(readConfig(source), current)
  assert.deepEqual(first, defaults, 'an earlier request snapshot is not mutated by a later live update')
  assert.deepEqual(DEFAULT_CONFIG, defaults, 'updates never alter the exported defaults')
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
    { embedInProviderCards: 'yes' },
    { embedInProviderCards: 0 },
    { collapseInProviderCards: 'yes' },
    { collapseInProviderCards: 0 },
  ]
  for (const config of invalid) {
    assert.throws(() => Config(config), TypeError, JSON.stringify(config))
  }
})
