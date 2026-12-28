import type { CatalogLlmService, LlmModelInfo } from './catalog.js'
import { sanitizeDetail } from './probe.js'

export type SettingsPathOp = { op: 'set'; path: string[]; value: unknown } | { op: 'unset'; path: string[] }

export interface SettingsDescriptor {
  ns: string
  value?: unknown
  user?: unknown
  revision: number
}

export interface SettingsService {
  describe(options?: { redactSecrets?: boolean }): SettingsDescriptor[]
  mutate(ns: string, operations: readonly SettingsPathOp[], expectedRevision?: number): Promise<void>
}

export interface ConfigurableProviderInfo {
  provider: string
  settingsNs: string
  settingsPath: readonly string[]
}

export interface ModelSaveLlmService extends CatalogLlmService {
  listConfigurableProviders?(): readonly ConfigurableProviderInfo[]
}

export interface AdmittedModel {
  id: string
  name?: string
}

export type AdmitMissingModels = (
  missingIds: readonly string[],
) => Promise<{ ok: true; models: readonly AdmittedModel[] } | ModelSaveFailure>

/** Model rows and overrides captured before a replacement, used only for undo. */
export interface ModelListSnapshot {
  models: unknown[]
  modelOverrides?: Record<string, unknown>
}

export interface ModelSaveRequest {
  llm: ModelSaveLlmService
  settings: SettingsService | undefined
  providerId: string
  modelIds: readonly string[]
  /** Confirms ids that are absent from listModels, typically after model discovery. */
  admitMissing?: AdmitMissingModels
  /** Include the pre-write snapshot on a successful result. The HTTP route keeps it server-side. */
  includePrevious?: boolean
}

export interface ModelSavePlanSuccess {
  ok: true
  namespace: string
  revision: number
  operations: SettingsPathOp[]
  modelIds: string[]
  previous: ModelListSnapshot
}

export interface ModelSaveFailure {
  ok: false
  code:
    | 'SETTINGS_UNAVAILABLE'
    | 'MODEL_LIST_UNSUPPORTED'
    | 'CATALOG_UNAVAILABLE'
    | 'MODEL_NOT_AVAILABLE'
    | 'EMPTY_SELECTION'
    | 'SETTINGS_CONFLICT'
    | 'SAVE_REJECTED'
  message: string
}

export type ModelSavePlan = ModelSavePlanSuccess | ModelSaveFailure

export type ModelSaveResult =
  | {
      ok: true
      provider: string
      namespace: string
      models: string[]
      count: number
      previous?: ModelListSnapshot
    }
  | ModelSaveFailure

export interface EditableProvider {
  entry: ConfigurableProviderInfo
  descriptor: SettingsDescriptor
  settingsPath: string[]
  modelsPath: string[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

function admittedRow(id: string, extra: AdmittedModel | undefined): Record<string, unknown> {
  const row: Record<string, unknown> = { id }
  const name = extra?.name
  if (typeof name !== 'string') return row
  const trimmed = name.trim()
  if (trimmed.length === 0 || trimmed.length > 160 || trimmed === id || hasControlCharacters(trimmed)) return row
  row.name = trimmed
  return row
}

function getPath(root: unknown, path: readonly string[]): unknown {
  let current = root
  for (const key of path) {
    if (current === null || typeof current !== 'object' || Array.isArray(current)) return undefined
    if (!Object.hasOwn(current, key)) return undefined
    current = (current as Record<string, unknown>)[key]
  }
  return current
}

function directoryEntry(entry: unknown): ConfigurableProviderInfo | undefined {
  if (entry === null || typeof entry !== 'object') return undefined
  const candidate = entry as Partial<ConfigurableProviderInfo>
  if (typeof candidate.provider !== 'string' || candidate.provider.length === 0) return undefined
  if (typeof candidate.settingsNs !== 'string' || candidate.settingsNs.length === 0) return undefined
  if (
    !Array.isArray(candidate.settingsPath) ||
    !candidate.settingsPath.every((part: unknown) => typeof part === 'string')
  )
    return undefined
  return candidate as ConfigurableProviderInfo
}

function projectEditableProvider(
  entry: ConfigurableProviderInfo,
  descriptors: readonly SettingsDescriptor[],
): EditableProvider | undefined {
  const descriptor = descriptors.find(
    candidate => candidate !== null && typeof candidate === 'object' && candidate.ns === entry.settingsNs,
  )
  if (descriptor === undefined) return undefined
  const settingsPath = [...entry.settingsPath]
  const modelsPath = [...settingsPath, 'models']
  if (!Array.isArray(getPath(descriptor.value, modelsPath))) return undefined
  return { entry, descriptor, settingsPath, modelsPath }
}

export function locateEditableProvider(
  providerId: string,
  llm: ModelSaveLlmService,
  settings: SettingsService,
): EditableProvider | undefined {
  if (typeof llm.listConfigurableProviders !== 'function') return undefined
  const listed = llm.listConfigurableProviders()
  if (!Array.isArray(listed)) return undefined
  const address = directoryEntry(
    listed.find(candidate => candidate !== null && typeof candidate === 'object' && candidate.provider === providerId),
  )
  if (address === undefined) return undefined
  const descriptors = settings.describe({ redactSecrets: true })
  if (!Array.isArray(descriptors)) return undefined
  return projectEditableProvider(address, descriptors)
}

export function editableProviderNamespaces(
  llm: ModelSaveLlmService,
  settings: SettingsService | undefined,
): Map<string, string> {
  if (
    settings === undefined ||
    llm === null ||
    typeof llm !== 'object' ||
    typeof llm.listConfigurableProviders !== 'function'
  )
    return new Map()
  try {
    const listed = llm.listConfigurableProviders()
    if (!Array.isArray(listed)) return new Map()
    const descriptors = settings.describe({ redactSecrets: true })
    if (!Array.isArray(descriptors)) return new Map()
    const namespaces = new Map<string, string>()
    for (const entry of listed) {
      const address = directoryEntry(entry)
      if (address !== undefined && projectEditableProvider(address, descriptors) !== undefined)
        namespaces.set(address.provider, address.settingsNs)
    }
    return namespaces
  } catch {
    return new Map()
  }
}

export function editableProviderIds(llm: ModelSaveLlmService, settings: SettingsService | undefined): Set<string> {
  return new Set(editableProviderNamespaces(llm, settings).keys())
}

export async function planModelListSave({
  llm,
  settings,
  providerId,
  modelIds,
  admitMissing,
}: ModelSaveRequest): Promise<ModelSavePlan> {
  if (settings === undefined)
    return {
      ok: false,
      code: 'SETTINGS_UNAVAILABLE',
      message: 'The DSH settings service is unavailable in this profile.',
    }
  let target: EditableProvider | undefined
  try {
    target = locateEditableProvider(providerId, llm, settings)
  } catch {
    return { ok: false, code: 'SETTINGS_UNAVAILABLE', message: 'The DSH settings service could not be read.' }
  }
  if (target === undefined)
    return {
      ok: false,
      code: 'MODEL_LIST_UNSUPPORTED',
      message: 'This provider does not expose an editable model list through DSH settings.',
    }
  let catalog: readonly LlmModelInfo[]
  try {
    catalog = await llm.listModels(providerId)
  } catch {
    return { ok: false, code: 'CATALOG_UNAVAILABLE', message: 'The current model catalog could not be read.' }
  }
  const catalogIds: string[] = []
  const known = new Set<string>()
  for (const model of catalog) {
    if (
      model !== null &&
      typeof model === 'object' &&
      typeof model.id === 'string' &&
      model.id.length > 0 &&
      !known.has(model.id)
    ) {
      known.add(model.id)
      catalogIds.push(model.id)
    }
  }
  const selected = new Set(modelIds)
  if (selected.size === 0)
    return {
      ok: false,
      code: 'EMPTY_SELECTION',
      message: 'DSH cannot save an empty model list for this provider; check at least one model.',
    }
  const missing: string[] = []
  for (const id of selected) {
    if (!known.has(id)) missing.push(id)
  }
  const admitted = new Map<string, AdmittedModel>()
  if (missing.length > 0) {
    if (admitMissing === undefined)
      return {
        ok: false,
        code: 'MODEL_NOT_AVAILABLE',
        message: 'A selected model is not in the current catalog for this provider.',
      }
    let admittedResult: { ok: true; models: readonly AdmittedModel[] } | ModelSaveFailure
    try {
      admittedResult = await admitMissing(missing)
    } catch {
      return {
        ok: false,
        code: 'MODEL_NOT_AVAILABLE',
        message: 'A selected model could not be confirmed with the provider catalog.',
      }
    }
    if (!admittedResult.ok) return admittedResult
    for (const model of admittedResult.models) {
      if (typeof model.id === 'string' && model.id.length > 0 && !admitted.has(model.id)) admitted.set(model.id, model)
    }
    for (const id of missing) {
      if (!admitted.has(id))
        return {
          ok: false,
          code: 'MODEL_NOT_AVAILABLE',
          message: 'A selected model is not in the current catalog for this provider.',
        }
    }
  }
  const ordered = [...catalogIds.filter(id => selected.has(id)), ...missing.filter(id => admitted.has(id))]
  const rawModels = getPath(target.descriptor.value, target.modelsPath) as unknown[]
  const existing = new Map<string, Record<string, unknown>>()
  for (const row of rawModels) {
    if (isRecord(row) && typeof row.id === 'string' && row.id.length > 0 && !existing.has(row.id))
      existing.set(row.id, row)
  }
  const profile = getPath(target.descriptor.value, target.settingsPath)
  const rawOverrides = isRecord(profile) && isRecord(profile.modelOverrides) ? profile.modelOverrides : {}
  const rows = ordered.map((id): Record<string, unknown> => {
    const previous = existing.get(id)
    if (previous !== undefined) return structuredClone(previous)
    const override = rawOverrides[id]
    if (isRecord(override)) return { ...structuredClone(override), id }
    return admittedRow(id, admitted.get(id))
  })
  const previous: ModelListSnapshot = {
    models: structuredClone(rawModels),
    ...(Object.keys(rawOverrides).length > 0 ? { modelOverrides: structuredClone(rawOverrides) } : {}),
  }
  const operations: SettingsPathOp[] = [{ op: 'set', path: target.modelsPath, value: rows }]
  if (Object.keys(rawOverrides).length > 0)
    operations.push({ op: 'unset', path: [...target.settingsPath, 'modelOverrides'] })
  return {
    ok: true,
    namespace: target.entry.settingsNs,
    revision: target.descriptor.revision,
    operations,
    modelIds: ordered,
    previous,
  }
}

export async function saveProviderModels(input: ModelSaveRequest): Promise<ModelSaveResult> {
  const settings = input.settings
  if (settings === undefined) {
    return {
      ok: false,
      code: 'SETTINGS_UNAVAILABLE',
      message: 'The DSH settings service is unavailable in this profile.',
    }
  }
  const plan = await planModelListSave(input)
  if (!plan.ok) return plan
  try {
    await settings.mutate(plan.namespace, plan.operations, plan.revision)
  } catch (error: unknown) {
    const failure = (error ?? {}) as { code?: unknown; name?: unknown; message?: unknown }
    if (failure.code === 'SETTINGS_CONFLICT' || failure.name === 'SettingsConflictError') {
      return {
        ok: false,
        code: 'SETTINGS_CONFLICT',
        message: 'The provider settings changed after they were read. Refresh the catalog and try again.',
      }
    }
    const detail = sanitizeDetail(typeof failure.message === 'string' ? failure.message : String(error), 400)
    return { ok: false, code: 'SAVE_REJECTED', message: detail || 'DSH refused the model list update.' }
  }
  return {
    ok: true,
    provider: input.providerId,
    namespace: plan.namespace,
    models: plan.modelIds,
    count: plan.modelIds.length,
    ...(input.includePrevious === true ? { previous: plan.previous } : {}),
  }
}

export async function restoreProviderModels({
  llm,
  settings,
  providerId,
  snapshot,
}: {
  llm: ModelSaveLlmService
  settings: SettingsService | undefined
  providerId: string
  snapshot: ModelListSnapshot
}): Promise<ModelSaveResult> {
  if (settings === undefined) {
    return {
      ok: false,
      code: 'SETTINGS_UNAVAILABLE',
      message: 'The DSH settings service is unavailable in this profile.',
    }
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
  const models = structuredClone(snapshot.models)
  const operations: SettingsPathOp[] = [{ op: 'set', path: target.modelsPath, value: models }]
  if (snapshot.modelOverrides !== undefined) {
    operations.push({
      op: 'set',
      path: [...target.settingsPath, 'modelOverrides'],
      value: structuredClone(snapshot.modelOverrides),
    })
  }
  try {
    await settings.mutate(target.entry.settingsNs, operations, target.descriptor.revision)
  } catch (error: unknown) {
    const failure = (error ?? {}) as { code?: unknown; name?: unknown; message?: unknown }
    if (failure.code === 'SETTINGS_CONFLICT' || failure.name === 'SettingsConflictError') {
      return {
        ok: false,
        code: 'SETTINGS_CONFLICT',
        message: 'The provider settings changed after they were read. Refresh the catalog and try again.',
      }
    }
    const detail = sanitizeDetail(typeof failure.message === 'string' ? failure.message : String(error), 400)
    return { ok: false, code: 'SAVE_REJECTED', message: detail || 'DSH refused the model list update.' }
  }
  const ids: string[] = []
  const seen = new Set<string>()
  for (const row of models) {
    if (isRecord(row) && typeof row.id === 'string' && row.id.length > 0 && !seen.has(row.id)) {
      seen.add(row.id)
      ids.push(row.id)
    }
  }
  return { ok: true, provider: providerId, namespace: target.entry.settingsNs, models: ids, count: ids.length }
}
