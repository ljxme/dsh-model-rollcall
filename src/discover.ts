import { type CatalogModel, isLikelyNonChatModel } from './catalog.js'
import { hasControlCharacters } from './http.js'
import { sanitizeDetail } from './probe.js'
import {
  type EditableProvider,
  locateEditableProvider,
  type ModelSaveLlmService,
  type SettingsService,
} from './save.js'

export interface LlmModelDiscoveryRequest {
  provider?: string
  baseURL?: string
  api?: string
}

export interface ModelDiscoveryLlmService extends ModelSaveLlmService {
  discoverModels?(
    settingsNs: string,
    request: LlmModelDiscoveryRequest,
    signal?: AbortSignal,
  ): Promise<readonly unknown[]>
}

export interface ModelDiscoveryRequest {
  llm: ModelDiscoveryLlmService
  settings: SettingsService | undefined
  providerId: string
  signal?: AbortSignal
}

export type ModelDiscoveryFailureCode =
  'SETTINGS_UNAVAILABLE' | 'MODEL_LIST_UNSUPPORTED' | 'DISCOVERY_UNAVAILABLE' | 'DISCOVERY_EMPTY' | 'DISCOVERY_FAILED'

export type ModelDiscoveryResult =
  | { ok: true; provider: string; models: CatalogModel[] }
  | { ok: false; code: ModelDiscoveryFailureCode; message: string }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function profileAt(target: EditableProvider): Record<string, unknown> | undefined {
  let current: unknown = target.descriptor.value
  for (const key of target.settingsPath) {
    if (!isRecord(current)) return undefined
    current = current[key]
  }
  return isRecord(current) ? current : undefined
}

function discoveryRequest(providerId: string, target: EditableProvider): LlmModelDiscoveryRequest {
  const request: LlmModelDiscoveryRequest = { provider: providerId }
  const profile = profileAt(target)
  if (profile === undefined) return request
  if (typeof profile.baseURL === 'string' && profile.baseURL.trim().length > 0) request.baseURL = profile.baseURL.trim()
  if (typeof profile.api === 'string' && profile.api.trim().length > 0) request.api = profile.api.trim()
  return request
}

function failureMessage(error: unknown): { code: string; message: string } {
  if (error === null || typeof error !== 'object')
    return { code: 'UNKNOWN', message: sanitizeDetail(String(error ?? ''), 300) }
  const source = error as { code?: unknown; message?: unknown }
  return {
    code: typeof source.code === 'string' ? source.code.trim().toUpperCase() : 'UNKNOWN',
    message: sanitizeDetail(source.message ?? '', 300),
  }
}

function normalizeDiscoveredModels(found: unknown): CatalogModel[] {
  if (!Array.isArray(found)) return []
  const models: CatalogModel[] = []
  const seen = new Set<string>()
  for (const raw of found) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || raw.id.length === 0 || raw.id.length > 256 || seen.has(raw.id))
      continue
    if (hasControlCharacters(raw.id)) continue
    seen.add(raw.id)
    const name = sanitizeDetail(raw.name, 160)
    const description = sanitizeDetail(raw.description, 240)
    models.push({
      id: raw.id,
      name: name || raw.id,
      ...(description ? { description } : {}),
      nonChat: isLikelyNonChatModel(raw.id),
    })
  }
  return models
}

export async function discoverProviderModels({
  llm,
  settings,
  providerId,
  signal,
}: ModelDiscoveryRequest): Promise<ModelDiscoveryResult> {
  if (settings === undefined) {
    return {
      ok: false,
      code: 'SETTINGS_UNAVAILABLE',
      message: 'The DSH settings service is unavailable in this profile.',
    }
  }
  if (typeof llm.discoverModels !== 'function') {
    return { ok: false, code: 'DISCOVERY_UNAVAILABLE', message: 'Model discovery is unavailable in this DSH version.' }
  }
  let target: EditableProvider | undefined
  try {
    target = locateEditableProvider(providerId, llm, settings)
  } catch {
    return { ok: false, code: 'SETTINGS_UNAVAILABLE', message: 'The DSH settings service could not be read.' }
  }
  if (target === undefined) {
    return {
      ok: false,
      code: 'MODEL_LIST_UNSUPPORTED',
      message: 'This provider does not expose an editable model list through DSH settings.',
    }
  }
  let found: readonly unknown[]
  try {
    found = await llm.discoverModels(target.entry.settingsNs, discoveryRequest(providerId, target), signal)
  } catch (error: unknown) {
    const failure = failureMessage(error)
    if (failure.code === 'NO_DISCOVERY' || failure.code === 'DISCOVERY_UNSUPPORTED') {
      return {
        ok: false,
        code: 'DISCOVERY_UNAVAILABLE',
        message: failure.message || 'This provider does not support full model discovery.',
      }
    }
    return {
      ok: false,
      code: 'DISCOVERY_FAILED',
      message: failure.message || 'The provider did not return its model catalog.',
    }
  }
  const models = normalizeDiscoveredModels(found)
  if (models.length === 0) {
    return { ok: false, code: 'DISCOVERY_EMPTY', message: 'The provider did not advertise any models.' }
  }
  return { ok: true, provider: providerId, models }
}
