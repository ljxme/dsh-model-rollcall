import { readCatalog } from "./catalog.js";
import { DEFAULT_CONFIG, readConfig } from "./config.js";
import { discoverProviderModels } from "./discover.js";
import {
  HttpError,
  readJsonBody,
  sendJson,
  validateProbeRequest,
  validateRefreshRequest,
  validateSaveRequest
} from "./http.js";
import { probeModel } from "./probe.js";
import {
  editableProviderIds,
  editableProviderNamespaces,
  saveProviderModels
} from "./save.js";
const REFRESH_ERROR_STATUS = {
  SETTINGS_UNAVAILABLE: 503,
  MODEL_LIST_UNSUPPORTED: 409,
  DISCOVERY_UNAVAILABLE: 501,
  DISCOVERY_EMPTY: 502,
  DISCOVERY_FAILED: 502
};
const SAVE_ERROR_STATUS = {
  SETTINGS_UNAVAILABLE: 503,
  MODEL_LIST_UNSUPPORTED: 409,
  CATALOG_UNAVAILABLE: 502,
  MODEL_NOT_AVAILABLE: 400,
  EMPTY_SELECTION: 400,
  SETTINGS_CONFLICT: 409,
  SAVE_REJECTED: 422
};
function errorPayload(code, message) {
  return { ok: false, error: { code, message } };
}
function createRouteHandlers({
  llm,
  config = DEFAULT_CONFIG,
  probeOptions = {},
  settings
}) {
  const getSettings = () => {
    if (settings === void 0) return void 0;
    try {
      return settings();
    } catch {
      return void 0;
    }
  };
  return {
    async catalog(req, res) {
      if (req.method !== "GET") {
        sendJson(res, 405, errorPayload("METHOD_NOT_ALLOWED", "Use GET for the model catalog."), { allow: "GET" });
        return;
      }
      try {
        const namespaces = editableProviderNamespaces(llm, getSettings());
        const providers = await readCatalog(llm, new Set(namespaces.keys()));
        const currentConfig = readConfig(config);
        sendJson(res, 200, {
          ok: true,
          providers: providers.map((provider) => ({
            ...provider,
            savable: true,
            ...namespaces.has(provider.id) ? { namespace: namespaces.get(provider.id) } : {}
          })),
          limits: {
            concurrency: currentConfig.concurrency,
            maxTokens: currentConfig.maxTokens,
            timeoutMs: currentConfig.timeoutMs
          }
        });
      } catch {
        sendJson(res, 500, errorPayload("CATALOG_FAILED", "Could not read the configured model catalog."));
      }
    },
    async probe(req, res) {
      if (req.method !== "POST") {
        sendJson(res, 405, errorPayload("METHOD_NOT_ALLOWED", "Use POST to probe a model."), { allow: "POST" });
        return;
      }
      const controller = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on?.("close", onClose);
      try {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: "close" } : {}
            );
            return;
          }
          throw error;
        }
        const validated = validateProbeRequest(body);
        if (!validated.ok) {
          sendJson(res, 400, errorPayload("BAD_REQUEST", validated.message));
          return;
        }
        const registered = llm.listProviders().some((provider) => provider.id === validated.provider);
        if (!registered) {
          sendJson(
            res,
            404,
            errorPayload("PROVIDER_NOT_FOUND", `Provider "${validated.provider}" is not currently configured.`)
          );
          return;
        }
        if (!editableProviderIds(llm, getSettings()).has(validated.provider)) {
          sendJson(
            res,
            409,
            errorPayload(
              "PROVIDER_NOT_EDITABLE",
              "Model Rollcall only checks providers whose model list is editable through DSH settings."
            )
          );
          return;
        }
        const currentConfig = readConfig(config);
        const result = await probeModel({
          llm,
          provider: validated.provider,
          model: validated.model,
          signal: controller.signal,
          timeoutMs: currentConfig.timeoutMs,
          retryDelayMs: currentConfig.retryDelayMs,
          maxTokens: currentConfig.maxTokens,
          ...probeOptions
        });
        sendJson(res, 200, result);
      } catch {
        try {
          sendJson(res, 500, errorPayload("INTERNAL", "The probe could not be completed."));
        } catch {
        }
      } finally {
        res.off?.("close", onClose);
      }
    },
    async refresh(req, res) {
      if (req.method !== "POST") {
        sendJson(res, 405, errorPayload("METHOD_NOT_ALLOWED", "Use POST to refresh the full model catalog."), {
          allow: "POST"
        });
        return;
      }
      const controller = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) controller.abort();
      };
      res.on?.("close", onClose);
      try {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: "close" } : {}
            );
            return;
          }
          throw error;
        }
        const validated = validateRefreshRequest(body);
        if (!validated.ok) {
          sendJson(res, 400, errorPayload("BAD_REQUEST", validated.message));
          return;
        }
        if (!llm.listProviders().some((provider) => provider.id === validated.provider)) {
          sendJson(
            res,
            404,
            errorPayload("PROVIDER_NOT_FOUND", `Provider "${validated.provider}" is not currently configured.`)
          );
          return;
        }
        const result = await discoverProviderModels({
          llm,
          settings: getSettings(),
          providerId: validated.provider,
          signal: controller.signal
        });
        if (controller.signal.aborted) return;
        if (result.ok) sendJson(res, 200, result);
        else sendJson(res, REFRESH_ERROR_STATUS[result.code], errorPayload(result.code, result.message));
      } catch {
        try {
          sendJson(res, 500, errorPayload("REFRESH_FAILED", "The full model catalog could not be refreshed."));
        } catch {
        }
      } finally {
        res.off?.("close", onClose);
      }
    },
    async save(req, res) {
      if (req.method !== "POST") {
        sendJson(res, 405, errorPayload("METHOD_NOT_ALLOWED", "Use POST to save a provider model list."), {
          allow: "POST"
        });
        return;
      }
      try {
        let body;
        try {
          body = await readJsonBody(req);
        } catch (error) {
          if (error instanceof HttpError) {
            sendJson(
              res,
              error.status,
              errorPayload(error.code, error.message),
              error.status === 413 ? { connection: "close" } : {}
            );
            return;
          }
          throw error;
        }
        const validated = validateSaveRequest(body);
        if (!validated.ok) {
          sendJson(res, 400, errorPayload("BAD_REQUEST", validated.message));
          return;
        }
        const result = await saveProviderModels({
          llm,
          settings: getSettings(),
          providerId: validated.provider,
          modelIds: validated.models
        });
        if (result.ok) sendJson(res, 200, result);
        else sendJson(res, SAVE_ERROR_STATUS[result.code], errorPayload(result.code, result.message));
      } catch {
        try {
          sendJson(res, 500, errorPayload("SAVE_FAILED", "The model list could not be saved."));
        } catch {
        }
      }
    }
  };
}
export {
  createRouteHandlers
};
