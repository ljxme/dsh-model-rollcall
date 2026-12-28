import { randomBytes } from 'node:crypto'
import { type CatalogLlmService, readCatalog } from './catalog.js'
import { type ConfigSource, DEFAULT_CONFIG, readConfig } from './config.js'
import { discoverProviderModels, type ModelDiscoveryFailureCode, type ModelDiscoveryLlmService } from './discover.js'
import {
  HttpError,
  type JsonResponse,
  type RequestWithHeaders,
  readJsonBody,
  sendJson,
  validateProbeRequest,
  validateRefreshRequest,
  validateRestoreRequest,
  validateSaveRequest,
} from './http.js'
import { type LlmProbeService, type ProbeOptions, probeModel } from './probe.js'
import {
  editableProviderIds,
  editableProviderNamespaces,
  type ModelListSnapshot,
  type ModelSaveFailure,
  type ModelSaveLlmService,
  restoreProviderModels,
  type SettingsService,
  saveProviderModels,
} from './save.js'

export interface RouteRequest extends RequestWithHeaders {
  method?: string
}

export interface RouteResponse extends JsonResponse {
  on?(event: string, listener: (...args: unknown[]) => void): unknown
  off?(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface RouteLlmService
  extends CatalogLlmService,
    LlmProbeService,
    ModelSaveLlmService,
    ModelDiscoveryLlmService {}

export type ProbeOverrides = Partial<Pick<ProbeOptions, 'timeoutMs' | 'retryDelayMs' | 'maxTokens' | 'sleep' | 'now'>>

export interface RouteHandlerOptions {
  llm: RouteLlmService
  config?: ConfigSource
  probeOptions?: ProbeOverrides
  settings?: () => SettingsService | undefined
  /** How long a save undo token stays valid. Defaults to 30 minutes. */
  undoTtlMs?: number
  now?: () => number
}

export interface RouteHandlers {
  catalog(req: RouteRequest, res: RouteResponse): Promise<void>
  probe(req: RouteRequest, res: RouteResponse): Promise<void>
  refresh(req: RouteRequest, res: RouteResponse): Promise<void>
  save(req: RouteRequest, res: RouteResponse): Promise<void>
  restore(req: RouteRequest, res: RouteResponse): Promise<void>
}

const REFRESH_ERROR_STATUS: Record<ModelDiscoveryFailureCode, number> = {
  SETTINGS_UNAVAILABLE: 503,
  MODEL_LIST_UNSUPPORTED: 409,
  DISCOVERY_UNAVAILABLE: 501,
  DISCOVERY_EMPTY: 502,
  DISCOVERY_FAILED: 502,
}

const UNDO_TTL_MS = 30 * 60 * 1000
const UNDO_LIMIT = 32

interface UndoRecord {
  providerId: string
  snapshot: ModelListSnapshot
  expiresAt: number
}

const SAVE_ERROR_STATUS: Record<ModelSaveFailure['code'], number> = {
  SETTINGS_UNAVAILABLE: 503,
  MODEL_LIST_UNSUPPORTED: 409,
  CATALOG_UNAVAILABLE: 502,
  MODEL_NOT_AVAILABLE: 400,
  EMPTY_SELECTION: 400,
  SETTINGS_CONFLICT: 409,
  SAVE_REJECTED: 422,
}

function errorPayload(code: string, message: string): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } }
}

function snapshotCanUndo(snapshot: ModelListSnapshot | undefined): snapshot is ModelListSnapshot {
  if (snapshot === undefined) return false
  if (snapshot.modelOverrides !== undefined) return true
  return snapshot.models.some(
    row => row !== null && typeof row === 'object' && typeof (row as { id?: unknown }).id === 'string',
  )
}

export function createRouteHandlers({
  llm,
  config = DEFAULT_CONFIG,
  probeOptions = {},
  settings,
  undoTtlMs = UNDO_TTL_MS,
  now = Date.now,
}: RouteHandlerOptions): RouteHandlers {
  const undoRecords = new Map<string, UndoRecord>()
  const getSettings = (): SettingsService | undefined => {
    if (settings === undefined) return undefined
    try {
      return settings()
    } catch {
      return undefined
    }
  }
  const pruneUndo = (): void => {
    const current = now()
    for (const [token, record] of undoRecords) {
      if (record.expiresAt <= current) undoRecords.delete(token)
    }
    while (undoRecords.size > UNDO_LIMIT) {
      const oldest = undoRecords.keys().next().value
      if (oldest === undefined) break
      undoRecords.delete(oldest)
    }
  }
  const storeUndo = (providerId: string, snapshot: ModelListSnapshot | undefined): string | undefined => {
    if (!snapshotCanUndo(snapshot)) return undefined
    pruneUndo()
    const token = randomBytes(16).toString('hex')
    undoRecords.set(token, { providerId, snapshot, expiresAt: now() + undoTtlMs })
    return token
  }
  const admitMissing = (providerId: string) => async (missingIds: readonly string[]) => {
    const discovered = await discoverProviderModels({ llm, settings: getSettings(), providerId })
    if (!discovered.ok) {
      return {
        ok: false as const,
        code: 'MODEL_NOT_AVAILABLE' as const,
        message: 'A selected model is not in the saved catalog, and provider discovery could not confirm it.',
      }
    }
    const byId = new Map(discovered.models.map(model => [model.id, model]))
    const models = []
    for (const id of missingIds) {
      const model = byId.get(id)
      if (model === undefined) {
        return {
          ok: false as const,
          code: 'MODEL_NOT_AVAILABLE' as const,
          message: 'A selected model is not in the current catalog for this provider.',
        }
      }
      models.push({ id: model.id, ...(model.name !== model.id ? { name: model.name } : {}) })
    }
    return { ok: true as const, models }
  }
  return {
    async catalog(req, res) {
      if (req.method !== 'GET') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use GET for the model catalog.'), { allow: 'GET' })
        return
      }
      try {
        const namespaces = editableProviderNamespaces(llm, getSettings())
        const providers = await readCatalog(llm, new Set(namespaces.keys()))
        const currentConfig = readConfig(config)
        sendJson(res, 200, {
          ok: true,
          providers: providers.map(provider => ({
            ...provider,
            savable: true,
            ...(namespaces.has(provider.id) ? { namespace: namespaces.get(provider.id) } : {}),
          })),
          limits: {
            concurrency: currentConfig.concurrency,
            maxTokens: currentConfig.maxTokens,
            timeoutMs: currentConfig.timeoutMs,
          },
        })
      } catch {
        sendJson(res, 500, errorPayload('CATALOG_FAILED', 'Could not read the configured model catalog.'))
      }
    },

    async probe(req, res) {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use POST to probe a model.'), { allow: 'POST' })
        return
      }
      const controller = new AbortController()
      const onClose = (): void => {
        if (!res.writableEnded) controller.abort()
      }
      res.on?.('close', onClose)
      try {
        let body: Record<string, unknown>
        try {
          body = await readJsonBody(req)
        } catch (error: unknown) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: 'close' } : {},
            )
            return
          }
          throw error
        }
        const validated = validateProbeRequest(body)
        if (!validated.ok) {
          sendJson(res, 400, errorPayload('BAD_REQUEST', validated.message))
          return
        }
        const registered = llm.listProviders().some(provider => provider.id === validated.provider)
        if (!registered) {
          sendJson(
            res,
            404,
            errorPayload('PROVIDER_NOT_FOUND', `Provider "${validated.provider}" is not currently configured.`),
          )
          return
        }
        if (!editableProviderIds(llm, getSettings()).has(validated.provider)) {
          sendJson(
            res,
            409,
            errorPayload(
              'PROVIDER_NOT_EDITABLE',
              'Model Rollcall only checks providers whose model list is editable through DSH settings.',
            ),
          )
          return
        }
        const currentConfig = readConfig(config)
        const result = await probeModel({
          llm,
          provider: validated.provider,
          model: validated.model,
          signal: controller.signal,
          timeoutMs: currentConfig.timeoutMs,
          retryDelayMs: currentConfig.retryDelayMs,
          maxTokens: currentConfig.maxTokens,
          ...probeOptions,
        })
        sendJson(res, 200, result)
      } catch {
        try {
          sendJson(res, 500, errorPayload('INTERNAL', 'The probe could not be completed.'))
        } catch {
          // The peer may already have closed the connection.
        }
      } finally {
        res.off?.('close', onClose)
      }
    },

    async refresh(req, res) {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use POST to refresh the full model catalog.'), {
          allow: 'POST',
        })
        return
      }
      const controller = new AbortController()
      const onClose = (): void => {
        if (!res.writableEnded) controller.abort()
      }
      res.on?.('close', onClose)
      try {
        let body: Record<string, unknown>
        try {
          body = await readJsonBody(req)
        } catch (error: unknown) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: 'close' } : {},
            )
            return
          }
          throw error
        }
        const validated = validateRefreshRequest(body)
        if (!validated.ok) {
          sendJson(res, 400, errorPayload('BAD_REQUEST', validated.message))
          return
        }
        if (!llm.listProviders().some(provider => provider.id === validated.provider)) {
          sendJson(
            res,
            404,
            errorPayload('PROVIDER_NOT_FOUND', `Provider "${validated.provider}" is not currently configured.`),
          )
          return
        }
        const result = await discoverProviderModels({
          llm,
          settings: getSettings(),
          providerId: validated.provider,
          signal: controller.signal,
        })
        if (controller.signal.aborted) return
        if (result.ok) sendJson(res, 200, result)
        else sendJson(res, REFRESH_ERROR_STATUS[result.code], errorPayload(result.code, result.message))
      } catch {
        try {
          sendJson(res, 500, errorPayload('REFRESH_FAILED', 'The full model catalog could not be refreshed.'))
        } catch {
          // The peer may already have closed the connection.
        }
      } finally {
        res.off?.('close', onClose)
      }
    },

    async save(req, res) {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use POST to save a provider model list.'), {
          allow: 'POST',
        })
        return
      }
      try {
        let body: Record<string, unknown>
        try {
          body = await readJsonBody(req)
        } catch (error: unknown) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: 'close' } : {},
            )
            return
          }
          throw error
        }
        const validated = validateSaveRequest(body)
        if (!validated.ok) {
          sendJson(res, 400, errorPayload('BAD_REQUEST', validated.message))
          return
        }
        const result = await saveProviderModels({
          llm,
          settings: getSettings(),
          providerId: validated.provider,
          modelIds: validated.models,
          admitMissing: admitMissing(validated.provider),
          includePrevious: true,
        })
        if (result.ok) {
          const undoToken = storeUndo(result.provider, result.previous)
          sendJson(res, 200, {
            ok: true,
            provider: result.provider,
            namespace: result.namespace,
            models: result.models,
            count: result.count,
            ...(undoToken === undefined ? {} : { undoToken }),
          })
        } else sendJson(res, SAVE_ERROR_STATUS[result.code], errorPayload(result.code, result.message))
      } catch {
        try {
          sendJson(res, 500, errorPayload('SAVE_FAILED', 'The model list could not be saved.'))
        } catch {
          // The peer may already have closed the connection.
        }
      }
    },

    async restore(req, res) {
      if (req.method !== 'POST') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use POST to restore a provider model list.'), {
          allow: 'POST',
        })
        return
      }
      try {
        let body: Record<string, unknown>
        try {
          body = await readJsonBody(req)
        } catch (error: unknown) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: 'close' } : {},
            )
            return
          }
          throw error
        }
        const validated = validateRestoreRequest(body)
        if (!validated.ok) {
          sendJson(res, 400, errorPayload('BAD_REQUEST', validated.message))
          return
        }
        const record = undoRecords.get(validated.undoToken)
        if (record === undefined || record.providerId !== validated.provider) {
          sendJson(res, 404, errorPayload('UNDO_NOT_FOUND', 'This save can no longer be undone.'))
          return
        }
        if (record.expiresAt <= now()) {
          undoRecords.delete(validated.undoToken)
          sendJson(res, 409, errorPayload('UNDO_EXPIRED', 'This save can no longer be undone.'))
          return
        }
        undoRecords.delete(validated.undoToken)
        const result = await restoreProviderModels({
          llm,
          settings: getSettings(),
          providerId: validated.provider,
          snapshot: record.snapshot,
        })
        if (!result.ok) {
          undoRecords.set(validated.undoToken, record)
          sendJson(res, SAVE_ERROR_STATUS[result.code], errorPayload(result.code, result.message))
          return
        }
        sendJson(res, 200, result)
      } catch {
        try {
          sendJson(res, 500, errorPayload('RESTORE_FAILED', 'The previous model list could not be restored.'))
        } catch {
          // The peer may already have closed the connection.
        }
      }
    },
  }
}
