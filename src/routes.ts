import { readCatalog, type CatalogLlmService } from './catalog.js'
import { DEFAULT_CONFIG, type Config } from './config.js'
import { HttpError, readJsonBody, sendJson, validateProbeRequest, type JsonResponse, type RequestWithHeaders } from './http.js'
import { probeModel, type LlmProbeService, type ProbeOptions } from './probe.js'

export interface RouteRequest extends RequestWithHeaders {
  method?: string
}

export interface RouteResponse extends JsonResponse {
  on?(event: string, listener: (...args: unknown[]) => void): unknown
  off?(event: string, listener: (...args: unknown[]) => void): unknown
}

export interface RouteLlmService extends CatalogLlmService, LlmProbeService {}

export type ProbeOverrides = Partial<Pick<ProbeOptions, 'timeoutMs' | 'retryDelayMs' | 'maxTokens' | 'sleep' | 'now'>>

export interface RouteHandlerOptions {
  llm: RouteLlmService
  config?: Readonly<Config>
  probeOptions?: ProbeOverrides
}

export interface RouteHandlers {
  catalog(req: RouteRequest, res: RouteResponse): Promise<void>
  probe(req: RouteRequest, res: RouteResponse): Promise<void>
}

function errorPayload(code: string, message: string): { ok: false; error: { code: string; message: string } } {
  return { ok: false, error: { code, message } }
}

export function createRouteHandlers({ llm, config = DEFAULT_CONFIG, probeOptions = {} }: RouteHandlerOptions): RouteHandlers {
  return {
    async catalog(req, res) {
      if (req.method !== 'GET') {
        sendJson(res, 405, errorPayload('METHOD_NOT_ALLOWED', 'Use GET for the model catalog.'), { allow: 'GET' })
        return
      }
      try {
        const providers = await readCatalog(llm)
        sendJson(res, 200, {
          ok: true,
          providers,
          limits: { concurrency: config.concurrency, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs },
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
            sendJson(res, error.status, errorPayload(error.code, error.message), error.status === 413 ? { connection: 'close' } : {})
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
          sendJson(res, 404, errorPayload('PROVIDER_NOT_FOUND', `Provider "${validated.provider}" is not currently configured.`))
          return
        }
        const result = await probeModel({
          llm,
          provider: validated.provider,
          model: validated.model,
          signal: controller.signal,
          timeoutMs: config.timeoutMs,
          retryDelayMs: config.retryDelayMs,
          maxTokens: config.maxTokens,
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
  }
}
