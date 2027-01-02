export type Translate = (key: string, params?: Record<string, string | number>) => string
export type ProbeStatus = 'available' | 'unavailable' | 'inconclusive' | 'mismatch'
export type UiStatus = ProbeStatus | 'queued' | 'running' | 'skipped' | 'unselected'
export type LatencyTier = 'fast' | 'medium' | 'slow'

export interface ProbeUsage {
  [field: string]: number | undefined
  inputTokens?: number
  outputTokens?: number
  totalTokens?: number
  cacheReadTokens?: number
  cacheWriteTokens?: number
  reasoningTokens?: number
}

export interface ProbeResult {
  status: UiStatus
  code?: string
  providerWide?: boolean
  attempts?: number
  latencyMs?: number
  firstTokenMs?: number
  detail?: string
  reason?: 'stopped' | 'cancelled'
  usage?: ProbeUsage
}

export interface ResultPart {
  key: string
  text: string
  tier?: LatencyTier
}

export interface ModelInfo {
  id: string
  name: string
  description?: string
  nonChat: boolean
}

export interface SaveListDiff {
  added: string[]
  removed: string[]
  unchanged: boolean
}

export type NumericSettingKey = 'timeoutMs' | 'retryDelayMs' | 'maxTokens' | 'concurrency'
