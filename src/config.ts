import z from '@deepseek-ai/schemastery'

export const DEFAULT_TIMEOUT_MS = 30_000
export const DEFAULT_RETRY_DELAY_MS = 750
export const DEFAULT_MAX_TOKENS = 16
export const DEFAULT_CONCURRENCY = 3
export const DEFAULT_EMBED_IN_PROVIDER_CARDS = true

export interface Config {
  /** Maximum duration of one probe attempt, in milliseconds. */
  timeoutMs: number
  /** Delay before the single retry of an inconclusive probe, in milliseconds. */
  retryDelayMs: number
  /** Output token cap sent with every minimal generation request. */
  maxTokens: number
  /** Maximum number of model probes the browser UI runs in parallel. */
  concurrency: number
  /** Whether the rollcall surface is integrated into provider cards instead of only the standalone page. */
  embedInProviderCards: boolean
}

export const Config: z<Config> = z.object({
  timeoutMs: z.number().step(1).min(1_000).max(600_000).default(DEFAULT_TIMEOUT_MS),
  retryDelayMs: z.number().step(1).min(0).max(60_000).default(DEFAULT_RETRY_DELAY_MS),
  maxTokens: z.number().step(1).min(1).max(4_096).default(DEFAULT_MAX_TOKENS),
  concurrency: z.number().step(1).min(1).max(16).default(DEFAULT_CONCURRENCY),
  embedInProviderCards: z.boolean().default(DEFAULT_EMBED_IN_PROVIDER_CARDS),
})

export const DEFAULT_CONFIG: Readonly<Config> = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS,
})
