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
  validateSaveRequest,
} from './http.js'
import { type LlmProbeService, type ProbeOptions, probeModel } from './probe.js'
import {
  editableProviderIds,
  editableProviderNamespaces,
  type ModelSaveFailure,
  type ModelSaveLlmService,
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
}

export interface RouteHandlers {
  catalog(req: RouteRequest, res: RouteResponse): Promise<void>
  probe(req: RouteRequest, res: RouteResponse): Promise<void>
  refresh(req: RouteRequest, res: RouteResponse): Promise<void>
  save(req: RouteRequest, res: RouteResponse): Promise<void>
}

const REFRESH_ERROR_STATUS: Record<ModelDiscoveryFailureCode, number> = {
  SETTINGS_UNAVAILABLE: 503,
  MODEL_LIST_UNSUPPORTED: 409,
  DISCOVERY_UNAVAILABLE: 501,
  DISCOVERY_EMPTY: 502,
  DISCOVERY_FAILED: 502,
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

export function createRouteHandlers({
  llm,
  config = DEFAULT_CONFIG,
  probeOptions = {},
  settings,
}: RouteHandlerOptions): RouteHandlers {
  const getSettings = (): SettingsService | undefined => {
    if (settings === undefined) return undefined
    try {
      return settings()
    } catch {
      return undefined
    }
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
        })
        if (result.ok) sendJson(res, 200, result)
        else sendJson(res, SAVE_ERROR_STATUS[result.code], errorPayload(result.code, result.message))
      } catch {
        try {
          sendJson(res, 500, errorPayload('SAVE_FAILED', 'The model list could not be saved.'))
        } catch {
          // The peer may already have closed the connection.
        }
      }
    },
  }
}
