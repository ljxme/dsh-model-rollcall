import z from '@deepseek-ai/schemastery'

export const DEFAULT_TIMEOUT_MS = 30_000
export const DEFAULT_RETRY_DELAY_MS = 750
export const DEFAULT_MAX_TOKENS = 16
export const DEFAULT_CONCURRENCY = 3
export const DEFAULT_EMBED_IN_PROVIDER_CARDS = true
export const DEFAULT_COLLAPSE_IN_PROVIDER_CARDS = true

/** Current plain values consumed by one request or exposed as defaults. */
export interface ConfigValues {
  readonly timeoutMs: number
  readonly retryDelayMs: number
  readonly maxTokens: number
  readonly concurrency: number
  readonly embedInProviderCards: boolean
  /** Whether embedded provider-card panels start collapsed behind a one-line entry. */
  readonly collapseInProviderCards: boolean
}

/** Stable live reference supplied by DSH for a volatile config field. */
export interface VolatileConfigValue<T> {
  get(): T
}

/** Parsed live configuration from a DSH runtime using volatile fields. */
export interface Config {
  /** Maximum duration of one probe attempt, in milliseconds. */
  readonly timeoutMs: VolatileConfigValue<number>
  /** Delay before the single retry of an inconclusive probe, in milliseconds. */
  readonly retryDelayMs: VolatileConfigValue<number>
  /** Output token cap sent with every minimal generation request. */
  readonly maxTokens: VolatileConfigValue<number>
  /** Maximum number of model probes the browser UI runs in parallel. */
  readonly concurrency: VolatileConfigValue<number>
  /** Whether the rollcall surface is integrated into provider cards instead of only the standalone page. */
  readonly embedInProviderCards: VolatileConfigValue<boolean>
  /** Whether embedded provider-card panels start collapsed behind a one-line entry. */
  readonly collapseInProviderCards: VolatileConfigValue<boolean>
}

/** Live DSH configuration or detached plain values used by direct callers and tests. */
export type ConfigSource = Readonly<Config> | Readonly<ConfigValues>

function unwrap<T>(value: T | VolatileConfigValue<T>): T {
  if (typeof value === 'object' && value !== null && typeof (value as VolatileConfigValue<T>).get === 'function') {
    return (value as VolatileConfigValue<T>).get()
  }
  return value as T
}

/** Snapshot every field for one operation; never cache the result across requests. */
export function readConfig(source: ConfigSource = DEFAULT_CONFIG): ConfigValues {
  return {
    timeoutMs: unwrap(source.timeoutMs),
    retryDelayMs: unwrap(source.retryDelayMs),
    maxTokens: unwrap(source.maxTokens),
    concurrency: unwrap(source.concurrency),
    embedInProviderCards: unwrap(source.embedInProviderCards),
    collapseInProviderCards: unwrap(source.collapseInProviderCards),
  }
}

export const Config = z.object({
  timeoutMs: z.number().step(1).min(1_000).max(600_000).default(DEFAULT_TIMEOUT_MS).volatile(),
  retryDelayMs: z.number().step(1).min(0).max(60_000).default(DEFAULT_RETRY_DELAY_MS).volatile(),
  maxTokens: z.number().step(1).min(1).max(4_096).default(DEFAULT_MAX_TOKENS).volatile(),
  concurrency: z.number().step(1).min(1).max(16).default(DEFAULT_CONCURRENCY).volatile(),
  embedInProviderCards: z.boolean().default(DEFAULT_EMBED_IN_PROVIDER_CARDS).volatile(),
  collapseInProviderCards: z.boolean().default(DEFAULT_COLLAPSE_IN_PROVIDER_CARDS).volatile(),
})

export const DEFAULT_CONFIG: Readonly<ConfigValues> = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS,
  collapseInProviderCards: DEFAULT_COLLAPSE_IN_PROVIDER_CARDS,
})
