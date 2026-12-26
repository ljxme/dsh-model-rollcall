import z from "@deepseek-ai/schemastery";
const DEFAULT_TIMEOUT_MS = 3e4;
const DEFAULT_RETRY_DELAY_MS = 750;
const DEFAULT_MAX_TOKENS = 16;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_EMBED_IN_PROVIDER_CARDS = true;
const Config = z.object({
  timeoutMs: z.number().step(1).min(1e3).max(6e5).default(DEFAULT_TIMEOUT_MS),
  retryDelayMs: z.number().step(1).min(0).max(6e4).default(DEFAULT_RETRY_DELAY_MS),
  maxTokens: z.number().step(1).min(1).max(4096).default(DEFAULT_MAX_TOKENS),
  concurrency: z.number().step(1).min(1).max(16).default(DEFAULT_CONCURRENCY),
  embedInProviderCards: z.boolean().default(DEFAULT_EMBED_IN_PROVIDER_CARDS)
});
const DEFAULT_CONFIG = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS
});
export {
  Config,
  DEFAULT_CONCURRENCY,
  DEFAULT_CONFIG,
  DEFAULT_EMBED_IN_PROVIDER_CARDS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_RETRY_DELAY_MS,
  DEFAULT_TIMEOUT_MS
};
