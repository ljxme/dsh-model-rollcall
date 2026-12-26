import z from "@deepseek-ai/schemastery";
const DEFAULT_TIMEOUT_MS = 3e4;
const DEFAULT_RETRY_DELAY_MS = 750;
const DEFAULT_MAX_TOKENS = 16;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_EMBED_IN_PROVIDER_CARDS = true;
const DEFAULT_COLLAPSE_IN_PROVIDER_CARDS = true;
function unwrap(value) {
  if (typeof value === "object" && value !== null && typeof value.get === "function") {
    return value.get();
  }
  return value;
}
function readConfig(source = DEFAULT_CONFIG) {
  return {
    timeoutMs: unwrap(source.timeoutMs),
    retryDelayMs: unwrap(source.retryDelayMs),
    maxTokens: unwrap(source.maxTokens),
    concurrency: unwrap(source.concurrency),
    embedInProviderCards: unwrap(source.embedInProviderCards),
    collapseInProviderCards: unwrap(source.collapseInProviderCards)
  };
}
const Config = z.object({
  timeoutMs: z.number().step(1).min(1e3).max(6e5).default(DEFAULT_TIMEOUT_MS).volatile(),
  retryDelayMs: z.number().step(1).min(0).max(6e4).default(DEFAULT_RETRY_DELAY_MS).volatile(),
  maxTokens: z.number().step(1).min(1).max(4096).default(DEFAULT_MAX_TOKENS).volatile(),
  concurrency: z.number().step(1).min(1).max(16).default(DEFAULT_CONCURRENCY).volatile(),
  embedInProviderCards: z.boolean().default(DEFAULT_EMBED_IN_PROVIDER_CARDS).volatile(),
  collapseInProviderCards: z.boolean().default(DEFAULT_COLLAPSE_IN_PROVIDER_CARDS).volatile()
});
const DEFAULT_CONFIG = Object.freeze({
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  maxTokens: DEFAULT_MAX_TOKENS,
  concurrency: DEFAULT_CONCURRENCY,
  embedInProviderCards: DEFAULT_EMBED_IN_PROVIDER_CARDS,
  collapseInProviderCards: DEFAULT_COLLAPSE_IN_PROVIDER_CARDS
});
export {
  Config,
  DEFAULT_COLLAPSE_IN_PROVIDER_CARDS,
  DEFAULT_CONCURRENCY,
  DEFAULT_CONFIG,
  DEFAULT_EMBED_IN_PROVIDER_CARDS,
  DEFAULT_MAX_TOKENS,
  DEFAULT_RETRY_DELAY_MS,
  DEFAULT_TIMEOUT_MS,
  readConfig
};
