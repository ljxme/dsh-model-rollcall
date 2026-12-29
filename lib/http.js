const MAX_BODY_BYTES = 16 * 1024;
class HttpError extends Error {
  status;
  code;
  constructor(status, code, message) {
    super(message);
    this.name = "HttpError";
    this.status = status;
    this.code = code;
  }
}
function hasControlCharacters(value) {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 31 || code === 127) return true;
  }
  return false;
}
function sendJson(res, status, payload, extraHeaders = {}) {
  if (res.writableEnded || res.destroyed) return;
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "content-length": Buffer.byteLength(body),
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    ...extraHeaders
  });
  res.end(body);
}
async function readJsonBody(req, limit = MAX_BODY_BYTES) {
  const rawContentType = req.headers?.["content-type"] ?? "";
  const contentType = (Array.isArray(rawContentType) ? rawContentType[0] ?? "" : rawContentType).split(";")[0]?.trim().toLowerCase() ?? "";
  if (contentType !== "application/json") {
    throw new HttpError(415, "UNSUPPORTED_MEDIA_TYPE", "Expected Content-Type: application/json.");
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buffer.byteLength;
    if (total > limit) throw new HttpError(413, "PAYLOAD_TOO_LARGE", "Request body is too large.");
    chunks.push(buffer);
  }
  let body;
  try {
    body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "INVALID_JSON", "Request body is not valid JSON.");
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    throw new HttpError(400, "INVALID_BODY", "Request body must be a JSON object.");
  }
  return body;
}
function validateProbeRequest(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const { provider, model } = body;
  if (typeof provider !== "string" || typeof model !== "string") {
    return { ok: false, message: "Both provider and model must be strings." };
  }
  if (hasControlCharacters(provider) || hasControlCharacters(model)) {
    return { ok: false, message: "provider and model must not contain control characters." };
  }
  const normalizedProvider = provider.trim();
  const normalizedModel = model.trim();
  if (normalizedProvider.length === 0 || normalizedProvider.length > 128) {
    return { ok: false, message: "provider must contain between 1 and 128 characters." };
  }
  if (normalizedModel.length === 0 || normalizedModel.length > 256) {
    return { ok: false, message: "model must contain between 1 and 256 characters." };
  }
  return { ok: true, provider: normalizedProvider, model: normalizedModel };
}
function validateRefreshRequest(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const { provider } = body;
  if (typeof provider !== "string") return { ok: false, message: "provider must be a string." };
  if (hasControlCharacters(provider)) return { ok: false, message: "provider must not contain control characters." };
  const normalizedProvider = provider.trim();
  if (normalizedProvider.length === 0 || normalizedProvider.length > 128) {
    return { ok: false, message: "provider must contain between 1 and 128 characters." };
  }
  return { ok: true, provider: normalizedProvider };
}
function validateSaveRequest(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const { provider, models } = body;
  if (typeof provider !== "string" || !Array.isArray(models)) {
    return { ok: false, message: "provider must be a string and models must be an array of strings." };
  }
  if (hasControlCharacters(provider)) return { ok: false, message: "provider must not contain control characters." };
  const normalizedProvider = provider.trim();
  if (normalizedProvider.length === 0 || normalizedProvider.length > 128) {
    return { ok: false, message: "provider must contain between 1 and 128 characters." };
  }
  if (models.length > 512) return { ok: false, message: "models must contain at most 512 entries." };
  const selected = [];
  const seen = /* @__PURE__ */ new Set();
  for (const model of models) {
    if (typeof model !== "string") return { ok: false, message: "Every selected model must be a string." };
    if (hasControlCharacters(model)) return { ok: false, message: "Model IDs must not contain control characters." };
    const normalized = model.trim();
    if (normalized.length === 0 || normalized.length > 256)
      return { ok: false, message: "Each model ID must contain between 1 and 256 characters." };
    if (!seen.has(normalized)) {
      seen.add(normalized);
      selected.push(normalized);
    }
  }
  return { ok: true, provider: normalizedProvider, models: selected };
}
const UNDO_TOKEN = /^[a-f0-9]{32}$/;
function validateRestoreRequest(body) {
  if (body === null || typeof body !== "object" || Array.isArray(body)) {
    return { ok: false, message: "Request body must be a JSON object." };
  }
  const { provider, undoToken } = body;
  if (typeof provider !== "string" || typeof undoToken !== "string") {
    return { ok: false, message: "provider and undoToken must be strings." };
  }
  if (hasControlCharacters(provider) || hasControlCharacters(undoToken)) {
    return { ok: false, message: "provider and undoToken must not contain control characters." };
  }
  const normalizedProvider = provider.trim();
  if (normalizedProvider.length === 0 || normalizedProvider.length > 128) {
    return { ok: false, message: "provider must contain between 1 and 128 characters." };
  }
  if (!UNDO_TOKEN.test(undoToken)) return { ok: false, message: "undoToken is not a valid undo token." };
  return { ok: true, provider: normalizedProvider, undoToken };
}
export {
  HttpError,
  MAX_BODY_BYTES,
  hasControlCharacters,
  readJsonBody,
  sendJson,
  validateProbeRequest,
  validateRefreshRequest,
  validateRestoreRequest,
  validateSaveRequest
};
