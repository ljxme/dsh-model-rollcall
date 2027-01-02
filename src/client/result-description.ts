import type { LatencyTier, ProbeResult, ResultPart, Translate, UiStatus } from './types.js'

export const LATENCY_TIER_LIMITS = { fastMaxMs: 1_000, mediumMaxMs: 3_000 } as const
const LATENCY_TIER_KEYS: Readonly<Record<LatencyTier, string>> = {
  fast: 'latencyFast',
  medium: 'latencyMedium',
  slow: 'latencySlow',
}

const AUTH_CODES = new Set([
  'AUTH',
  'INVALID_CREDENTIAL',
  'MISSING_CREDENTIAL',
  'NO_CREDENTIAL_STORE',
  'ACCOUNT_TOKEN_INVALID',
  'ACCOUNT_SIGN_IN_REQUIRED',
  'HTTP_401',
])
const QUOTA_CODES = new Set(['QUOTA', 'ACCOUNT_QUOTA', 'HTTP_402'])
const RATE_CODES = new Set(['RATE_LIMIT', 'HTTP_429', 'HTTP_425'])
const MISSING_MODEL_CODES = new Set([
  'UNKNOWN_MODEL',
  'MODEL_UNSUPPORTED',
  'INVALID_MODEL_INFO',
  'INVALID_MODEL_CONTEXT',
  'INVALID_MODEL_MAX_TOKENS',
  'INVALID_MODEL_REASONING',
  'HTTP_404',
  'HTTP_410',
])
const REJECTED_CODES = new Set([
  'INVALID_REQUEST',
  'UNSUPPORTED_CONTENT',
  'UNSUPPORTED_OPTION',
  'UNSUPPORTED_REASONING_EFFORT',
  'HTTP_400',
  'HTTP_405',
  'HTTP_406',
  'HTTP_409',
  'HTTP_412',
  'HTTP_413',
  'HTTP_415',
  'HTTP_422',
])

export function reasonForCode(
  result: Pick<ProbeResult, 'code' | 'detail' | 'providerWide'> & { status?: UiStatus },
  t: Translate,
): string {
  const code = typeof result.code === 'string' && result.code.length > 0 ? result.code.toUpperCase() : 'UNKNOWN'
  const detail = typeof result.detail === 'string' ? result.detail : ''
  if (code === 'CONTENT_REFUSED') return t('reasonContentRefused')
  if (code === 'UNEXPECTED_CONTENT') return t('reasonUnexpectedContent')
  if (code === 'HTTP_403' || (code === 'AUTH' && result.providerWide === false)) return t('reasonForbidden')
  if (AUTH_CODES.has(code)) return t('reasonAuth')
  if (QUOTA_CODES.has(code)) return t('reasonQuota')
  if (RATE_CODES.has(code)) return t('reasonRateLimit')
  if (code === 'TIMEOUT' || code === 'HTTP_408') return t('reasonTimeout')
  if (code === 'SERVER' || /^HTTP_5\d\d$/.test(code)) return t('reasonServer')
  if (code === 'TRANSPORT') return t('reasonTransport')
  if (code === 'STREAM_CLOSED') return t('reasonStreamClosed')
  if (code === 'EMPTY_RESPONSE' || code === 'MALFORMED_RESPONSE' || code === 'INVALID_RESPONSE')
    return t('reasonMalformed')
  if (MISSING_MODEL_CODES.has(code)) return t('reasonModelMissing')
  if (REJECTED_CODES.has(code))
    return detail.length > 0 ? t('reasonRejectedDetail', { detail }) : t('reasonRejected', { code })
  if (code === 'REQUEST_FAILED') return t('reasonRequestFailed', { detail: detail || code })
  if (code === 'ABORTED') return t('reasonCancelled')
  if (detail.length > 0) return detail
  if (result.status === 'unavailable' && result.providerWide !== true) return t('reasonModelMissing')
  return t('reasonUnknown', { code })
}

export function latencyTier(ms: number | undefined): LatencyTier | null {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null
  if (ms <= LATENCY_TIER_LIMITS.fastMaxMs) return 'fast'
  if (ms <= LATENCY_TIER_LIMITS.mediumMaxMs) return 'medium'
  return 'slow'
}

function latencyResultPart(key: 'firstTokenMs' | 'latencyMs', ms: number, t: Translate): ResultPart {
  const text = t(key, { ms })
  const tier = latencyTier(ms)
  if (tier === null) return { key, text }
  return { key, text: t('latencyTierText', { latency: text, tier: t(LATENCY_TIER_KEYS[tier]) }), tier }
}

export function describeResultParts(result: ProbeResult, t: Translate): ResultPart[] {
  if (result.status === 'available') {
    const parts: ResultPart[] = []
    if (typeof result.firstTokenMs === 'number') parts.push(latencyResultPart('firstTokenMs', result.firstTokenMs, t))
    if (result.latencyMs !== undefined) parts.push(latencyResultPart('latencyMs', result.latencyMs, t))
    if ((result.attempts ?? 1) > 1)
      parts.push({ key: 'attempts', text: t('attemptsUsed', { attempts: result.attempts ?? 1 }) })
    const usage = result.usage
    if (usage !== undefined) {
      let tokens = usage.totalTokens
      if (tokens === undefined && (usage.inputTokens !== undefined || usage.outputTokens !== undefined)) {
        tokens = (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0)
      }
      if (tokens !== undefined && tokens > 0) parts.push({ key: 'tokens', text: t('tokensUsed', { tokens }) })
    }
    return parts
  }
  if (result.status === 'skipped')
    return [{ key: 'skipped', text: t(result.reason === 'stopped' ? 'skippedStopped' : 'skippedCancelled') }]
  if (result.status === 'unavailable' || result.status === 'inconclusive' || result.status === 'mismatch')
    return [{ key: 'reason', text: reasonForCode(result, t) }]
  return []
}

export function describeResult(result: ProbeResult, t: Translate): string {
  return describeResultParts(result, t)
    .map(part => part.text)
    .join(' · ')
}
