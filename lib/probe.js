import { DEFAULT_MAX_TOKENS, DEFAULT_RETRY_DELAY_MS, DEFAULT_TIMEOUT_MS } from "./config.js";
import {
  DEFAULT_MAX_TOKENS as DEFAULT_MAX_TOKENS2,
  DEFAULT_RETRY_DELAY_MS as DEFAULT_RETRY_DELAY_MS2,
  DEFAULT_TIMEOUT_MS as DEFAULT_TIMEOUT_MS2
} from "./config.js";
const PROBE_PROMPT = "Reply with exactly ROLLCALL_OK and nothing else.";
const EXPECTED_REPLY = "ROLLCALL_OK";
const MAX_ATTEMPTS = 2;
const OUTPUT_CAP_LIMIT = 4096;
function raisedOutputCap(current) {
  return Math.min(OUTPUT_CAP_LIMIT, Math.max(current * 8, 256));
}
const PROVIDER_WIDE_CODES = /* @__PURE__ */ new Set([
  "AUTH",
  "HTTP_401",
  "HTTP_402",
  "INVALID_CREDENTIAL",
  "MISSING_CREDENTIAL",
  "NO_CREDENTIAL_STORE",
  "ACCOUNT_TOKEN_INVALID",
  "ACCOUNT_SIGN_IN_REQUIRED",
  "QUOTA",
  "ACCOUNT_QUOTA",
  "NO_ADAPTER",
  "INVALID_CONFIG",
  "INVALID_ADAPTER",
  "REQUEST_HEADERS",
  "REQUEST_EXTENSION",
  "CLIENT_UPGRADE_REQUIRED"
]);
const MODEL_UNAVAILABLE_CODES = /* @__PURE__ */ new Set([
  "UNKNOWN_MODEL",
  "MODEL_UNSUPPORTED",
  "INVALID_MODEL_INFO",
  "INVALID_MODEL_CONTEXT",
  "INVALID_MODEL_MAX_TOKENS",
  "INVALID_MODEL_REASONING",
  "HTTP_404",
  "HTTP_410"
]);
const RETRYABLE_INCONCLUSIVE_CODES = /* @__PURE__ */ new Set([
  "RATE_LIMIT",
  "TIMEOUT",
  "SERVER",
  "TRANSPORT",
  "STREAM_CLOSED",
  "EMPTY_RESPONSE",
  "MALFORMED_RESPONSE",
  "INVALID_RESPONSE",
  "PI_AI_ERROR",
  "REGISTRATION_DISPOSED",
  "HTTP_408",
  "HTTP_425",
  "HTTP_429"
]);
const REQUEST_REJECTED_CODES = /* @__PURE__ */ new Set([
  "INVALID_REQUEST",
  "UNSUPPORTED_CONTENT",
  "UNSUPPORTED_OPTION",
  "UNSUPPORTED_REASONING_EFFORT",
  "HTTP_400",
  "HTTP_405",
  "HTTP_406",
  "HTTP_409",
  "HTTP_412",
  "HTTP_413",
  "HTTP_415",
  "HTTP_422"
]);
const EXPLICIT_MODEL_FAILURE = new RegExp(
  [
    "(?:model|模型)[^\\n]{0,72}(?:not[ _-]?found|does not exist|doesn't exist|not available|unavailable|unsupported|not supported|does not support|不存在|未找到|不支持|已下架|已下线|无可用渠道|没有可用渠道)",
    "(?:unknown|unsupported|invalid|no such|unavailable)[ _-]+(?:chat[ _-]+)?model",
    "(?:no available channel|model[_-]not[_-]found|model[_-]not[_-]available|deployment[_-]not[_-]found|无可用渠道|没有可用渠道|模型不存在|模型未找到|模型已下架|模型已下线|模型不支持|不支持该模型)"
  ].join("|"),
  "i"
);
function normalizeCode(code) {
  return typeof code === "string" && code.trim().length > 0 ? code.trim().toUpperCase() : "UNKNOWN";
}
function statusFromCode(code) {
  const match = /^HTTP_(\d{3})$/.exec(code);
  return match === null ? void 0 : Number(match[1]);
}
function failureOf(error) {
  if (error === null || typeof error !== "object") return { code: "UNKNOWN", message: String(error ?? "") };
  const value = error;
  return {
    code: typeof value.code === "string" ? value.code : "UNKNOWN",
    ...Number.isInteger(value.status) ? { status: value.status } : {},
    message: error instanceof Error ? error.message : typeof value.message === "string" ? value.message : String(error)
  };
}
function isExplicitModelFailure(message) {
  return EXPLICIT_MODEL_FAILURE.test(message);
}
function classifyFailure(failure = {}) {
  const code = normalizeCode(failure.code);
  const status = Number.isInteger(failure.status) ? failure.status : statusFromCode(code);
  const message = typeof failure.message === "string" ? failure.message : "";
  if (code === "CONTENT_REFUSED") {
    return { status: "unavailable", code, providerWide: false, retryable: false, detail: message };
  }
  if (PROVIDER_WIDE_CODES.has(code) && !(code === "AUTH" && status === 403)) {
    return { status: "unavailable", code, providerWide: true, retryable: false, detail: message };
  }
  if (status === 401 || status === 402) {
    return { status: "unavailable", code, providerWide: true, retryable: false, detail: message };
  }
  if (status === 403 || code === "AUTH" && status === 403) {
    return { status: "unavailable", code, providerWide: false, retryable: false, detail: message };
  }
  if (MODEL_UNAVAILABLE_CODES.has(code) || status === 404 || status === 410) {
    return { status: "unavailable", code, providerWide: false, retryable: false, detail: message };
  }
  if (status === 408 || status === 425 || status === 429 || status !== void 0 && status >= 500 && status <= 599) {
    return { status: "inconclusive", code, providerWide: false, retryable: true, detail: message };
  }
  if (RETRYABLE_INCONCLUSIVE_CODES.has(code)) {
    return { status: "inconclusive", code, providerWide: false, retryable: true, detail: message };
  }
  if (REQUEST_REJECTED_CODES.has(code) || status === 400 || status === 405 || status === 409 || status === 413 || status === 415 || status === 422) {
    if (isExplicitModelFailure(message)) {
      return { status: "unavailable", code, providerWide: false, retryable: false, detail: message };
    }
    return { status: "inconclusive", code, providerWide: false, retryable: false, detail: message };
  }
  if (isExplicitModelFailure(message)) {
    return { status: "unavailable", code, providerWide: false, retryable: false, detail: message };
  }
  return { status: "inconclusive", code, providerWide: false, retryable: false, detail: message };
}
function sanitizeControlCharacters(value) {
  let sanitized = "";
  for (const character of value) {
    const code = character.charCodeAt(0);
    sanitized += code <= 31 || code === 127 ? " " : character;
  }
  return sanitized;
}
function sanitizeDetail(message, maxLength = 400) {
  if (typeof message !== "string") return "";
  let text = sanitizeControlCharacters(message).replace(/\s+/g, " ").trim();
  if (text.length === 0) return "";
  text = text.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]").replace(/\b(?:sk|rk|pk|ak)-[A-Za-z0-9_-]{8,}\b/g, "[redacted]").replace(/\bAIza[0-9A-Za-z_-]{12,}\b/g, "[redacted]").replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{12,}\b/g, "[redacted]").replace(/\bgithub_pat_[A-Za-z0-9_]{12,}\b/g, "[redacted]").replace(/\b(?:xoxb|xoxp|xoxa|xoxr|xoxs)-[A-Za-z0-9-]{8,}\b/g, "[redacted]").replace(/([?&](?:api[_-]?key|key|token|access[_-]?token|auth|password)=)[^&\s#]+/gi, "$1[redacted]");
  return text.length > maxLength ? `${text.slice(0, Math.max(0, maxLength - 1))}…` : text;
}
function normalizeUsage(value) {
  if (value === null || typeof value !== "object") return void 0;
  const source = value;
  const normalized = {};
  for (const field of [
    "inputTokens",
    "outputTokens",
    "totalTokens",
    "cacheReadTokens",
    "cacheWriteTokens",
    "reasoningTokens"
  ]) {
    const number = source[field];
    if (typeof number === "number" && Number.isFinite(number) && number >= 0) normalized[field] = Math.round(number);
  }
  return Object.keys(normalized).length === 0 ? void 0 : normalized;
}
function addUsage(total, addition) {
  if (addition === void 0) return total;
  const next = { ...total };
  for (const [field, value] of Object.entries(addition)) {
    next[field] = (next[field] ?? 0) + value;
  }
  return next;
}
function defaultNow() {
  return performance.now();
}
function abortableSleep(delayMs, signal) {
  if (signal?.aborted) return Promise.reject(Object.assign(new Error("Probe cancelled"), { name: "AbortError" }));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(Object.assign(new Error("Probe cancelled"), { name: "AbortError" }));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, delayMs);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}
function normalizeProbeReply(text) {
  return typeof text === "string" ? text.normalize("NFC").trim() : "";
}
async function attemptProbe({
  llm,
  provider,
  model,
  maxTokens,
  signal,
  timeoutMs,
  now
}) {
  if (signal?.aborted) {
    return {
      status: "inconclusive",
      code: "ABORTED",
      providerWide: false,
      retryable: false,
      detail: "Probe cancelled."
    };
  }
  const controller = new AbortController();
  let timedOut = false;
  let usage;
  const onAbort = () => {
    controller.abort(signal?.reason);
  };
  signal?.addEventListener("abort", onAbort, { once: true });
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error("Probe timed out"));
  }, timeoutMs);
  const started = now();
  let firstTokenMs;
  const textByIndex = /* @__PURE__ */ new Map();
  const recordVisibleText = (text) => {
    if (firstTokenMs === void 0 && text.trim().length > 0) {
      firstTokenMs = Math.max(0, Math.round(now() - started));
    }
  };
  const timing = () => firstTokenMs === void 0 ? {} : { firstTokenMs };
  try {
    const stream = llm.stream({
      provider,
      model,
      messages: [{ role: "user", content: [{ type: "text", text: PROBE_PROMPT }] }],
      maxTokens,
      signal: controller.signal
    });
    let finish;
    for await (const chunk of stream) {
      if (chunk === null || typeof chunk !== "object") continue;
      if (chunk.type === "usage") usage = normalizeUsage(chunk.usage) ?? usage;
      if (chunk.type === "text-delta" && typeof chunk.index === "number" && Number.isInteger(chunk.index) && chunk.index >= 0 && typeof chunk.text === "string" && chunk.text.length > 0) {
        textByIndex.set(chunk.index, `${textByIndex.get(chunk.index) ?? ""}${chunk.text}`);
        recordVisibleText(chunk.text);
      }
      if (chunk.type === "block-end" && typeof chunk.index === "number" && Number.isInteger(chunk.index) && chunk.index >= 0 && chunk.block !== null && typeof chunk.block === "object" && chunk.block.type === "text" && typeof chunk.block.text === "string" && chunk.block.text.length > 0) {
        textByIndex.set(chunk.index, chunk.block.text);
        recordVisibleText(chunk.block.text);
      }
      if (chunk.type === "finish") {
        finish = chunk;
        break;
      }
    }
    if (timedOut) {
      return {
        status: "inconclusive",
        code: "TIMEOUT",
        providerWide: false,
        retryable: true,
        detail: `No complete response within ${Math.round(now() - started)} ms.`,
        usage,
        ...timing()
      };
    }
    if (signal?.aborted) {
      return {
        status: "inconclusive",
        code: "ABORTED",
        providerWide: false,
        retryable: false,
        detail: "Probe cancelled.",
        usage,
        ...timing()
      };
    }
    if (finish === void 0) {
      return {
        status: "inconclusive",
        code: "STREAM_CLOSED",
        providerWide: false,
        retryable: true,
        detail: "The response stream ended without a terminal status.",
        usage,
        ...timing()
      };
    }
    const reason = finish.reason;
    if (reason === null || typeof reason !== "object" || typeof reason.kind !== "string" || reason.kind.length === 0) {
      return {
        status: "inconclusive",
        code: "MALFORMED_RESPONSE",
        providerWide: false,
        retryable: true,
        detail: "The response ended with a malformed terminal status.",
        usage,
        ...timing()
      };
    }
    if (reason.kind === "error" || reason.kind === "aborted") {
      return { ...classifyFailure(reason.failure), usage, finish: reason.kind, ...timing() };
    }
    const reply = normalizeProbeReply(
      [...textByIndex.entries()].sort(([left], [right]) => left - right).map(([, text]) => text).join("")
    );
    if (reply.length === 0) {
      return {
        status: "inconclusive",
        code: "EMPTY_RESPONSE",
        providerWide: false,
        retryable: true,
        detail: "The model completed without visible assistant text.",
        usage,
        finish: reason.kind,
        ...timing()
      };
    }
    if (reply !== EXPECTED_REPLY) {
      return {
        status: "mismatch",
        code: "UNEXPECTED_CONTENT",
        providerWide: false,
        retryable: false,
        detail: `Expected the complete visible reply to be ${EXPECTED_REPLY}.`,
        usage,
        finish: reason.kind,
        ...timing()
      };
    }
    return {
      status: "available",
      code: "OK",
      providerWide: false,
      retryable: false,
      finish: reason.kind,
      usage,
      ...timing()
    };
  } catch (error) {
    if (timedOut) {
      return {
        status: "inconclusive",
        code: "TIMEOUT",
        providerWide: false,
        retryable: true,
        detail: `No complete response within ${Math.round(now() - started)} ms.`,
        usage,
        ...timing()
      };
    }
    if (signal?.aborted) {
      return {
        status: "inconclusive",
        code: "ABORTED",
        providerWide: false,
        retryable: false,
        detail: "Probe cancelled.",
        usage,
        ...timing()
      };
    }
    return { ...classifyFailure(failureOf(error)), usage, ...timing() };
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
async function probeModel({
  llm,
  provider,
  model,
  signal,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  maxTokens = DEFAULT_MAX_TOKENS,
  sleep = abortableSleep,
  now = defaultNow
}) {
  if (llm === void 0 || llm === null || typeof llm.stream !== "function") {
    throw new TypeError("probeModel requires an LLM service with stream()");
  }
  const started = now();
  let attempts = 0;
  let attemptMaxTokens = maxTokens;
  let last;
  let usage;
  for (; ; ) {
    attempts += 1;
    last = await attemptProbe({ llm, provider, model, maxTokens: attemptMaxTokens, signal, timeoutMs, now });
    usage = addUsage(usage, normalizeUsage(last.usage));
    const nextCap = raisedOutputCap(attemptMaxTokens);
    const raiseCap = last.finish === "max-tokens" && (last.code === "EMPTY_RESPONSE" || last.code === "UNEXPECTED_CONTENT") && nextCap > attemptMaxTokens;
    if (last.status === "available" || last.providerWide || attempts >= MAX_ATTEMPTS || signal?.aborted || !last.retryable && !raiseCap)
      break;
    if (raiseCap) attemptMaxTokens = nextCap;
    try {
      await sleep(retryDelayMs, signal);
    } catch {
      last = {
        status: "inconclusive",
        code: "ABORTED",
        providerWide: false,
        retryable: false,
        detail: "Probe cancelled."
      };
      break;
    }
  }
  if (signal?.aborted && last.status !== "available" && last.code !== "ABORTED") {
    last = {
      status: "inconclusive",
      code: "ABORTED",
      providerWide: false,
      retryable: false,
      detail: "Probe cancelled."
    };
  }
  const detail = sanitizeDetail(last.detail);
  return {
    ok: true,
    provider,
    model,
    status: last.status,
    code: last.code,
    providerWide: last.providerWide,
    attempts,
    latencyMs: Math.max(0, Math.round(now() - started)),
    ...last.firstTokenMs === void 0 ? {} : { firstTokenMs: last.firstTokenMs },
    ...last.finish === void 0 ? {} : { finish: last.finish },
    ...detail.length === 0 ? {} : { detail },
    ...usage === void 0 ? {} : { usage }
  };
}
export {
  DEFAULT_MAX_TOKENS2 as DEFAULT_MAX_TOKENS,
  DEFAULT_RETRY_DELAY_MS2 as DEFAULT_RETRY_DELAY_MS,
  DEFAULT_TIMEOUT_MS2 as DEFAULT_TIMEOUT_MS,
  EXPECTED_REPLY,
  PROBE_PROMPT,
  classifyFailure,
  normalizeProbeReply,
  probeModel,
  sanitizeDetail
};
