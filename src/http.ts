const MAX_PROVIDER_CHARS = 128
const MAX_MODEL_CHARS = 256
const MAX_SAVED_MODELS = 512
/** One UTF-16 code unit is at most three UTF-8 bytes. A surrogate pair is four bytes across two units. */
const MAX_UTF8_BYTES_PER_CODE_UNIT = 3

function maximumAcceptedSaveBytes(): number {
  const envelope = Buffer.byteLength('{"provider":"","models":[]}')
  const provider = MAX_PROVIDER_CHARS * MAX_UTF8_BYTES_PER_CODE_UNIT
  const quotedModel = Buffer.byteLength('""') + MAX_MODEL_CHARS * MAX_UTF8_BYTES_PER_CODE_UNIT
  const separators = MAX_SAVED_MODELS - 1
  return envelope + provider + MAX_SAVED_MODELS * quotedModel + separators
}

/** Largest UTF-8 JSON save that the field limits below can still accept. */
export const MAX_BODY_BYTES = maximumAcceptedSaveBytes()

export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

export interface JsonResponse {
  writableEnded: boolean
  destroyed: boolean
  writeHead(status: number, headers: Record<string, string | number>): unknown
  end(body?: string): unknown
}

export interface RequestWithHeaders extends AsyncIterable<unknown> {
  headers?: Record<string, string | string[] | undefined>
}

export function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

export function sendJson(
  res: JsonResponse,
  status: number,
  payload: unknown,
  extraHeaders: Record<string, string> = {},
): void {
  if (res.writableEnded || res.destroyed) return
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(body)
}

export async function readJsonBody(req: RequestWithHeaders, limit = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const rawContentType = req.headers?.['content-type'] ?? ''
  const contentType =
    (Array.isArray(rawContentType) ? (rawContentType[0] ?? '') : rawContentType).split(';')[0]?.trim().toLowerCase() ??
    ''
  if (contentType !== 'application/json') {
    throw new HttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Expected Content-Type: application/json.')
  }
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string | Uint8Array)
    total += buffer.byteLength
    if (total > limit) throw new HttpError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large.')
    chunks.push(buffer)
  }
  let body: unknown
  try {
    body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'INVALID_JSON', 'Request body is not valid JSON.')
  }
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new HttpError(400, 'INVALID_BODY', 'Request body must be a JSON object.')
  }
  return body as Record<string, unknown>
}

export type ProbeValidation = { ok: true; provider: string; model: string } | { ok: false; message: string }

export function validateProbeRequest(body: unknown): ProbeValidation {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object.' }
  }
  const { provider, model } = body as { provider?: unknown; model?: unknown }
  if (typeof provider !== 'string' || typeof model !== 'string') {
    return { ok: false, message: 'Both provider and model must be strings.' }
  }
  if (hasControlCharacters(provider) || hasControlCharacters(model)) {
    return { ok: false, message: 'provider and model must not contain control characters.' }
  }
  const normalizedProvider = provider.trim()
  const normalizedModel = model.trim()
  if (normalizedProvider.length === 0 || normalizedProvider.length > MAX_PROVIDER_CHARS) {
    return { ok: false, message: `provider must contain between 1 and ${MAX_PROVIDER_CHARS} characters.` }
  }
  if (normalizedModel.length === 0 || normalizedModel.length > MAX_MODEL_CHARS) {
    return { ok: false, message: `model must contain between 1 and ${MAX_MODEL_CHARS} characters.` }
  }
  return { ok: true, provider: normalizedProvider, model: normalizedModel }
}

export type RefreshValidation = { ok: true; provider: string } | { ok: false; message: string }

export function validateRefreshRequest(body: unknown): RefreshValidation {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object.' }
  }
  const { provider } = body as { provider?: unknown }
  if (typeof provider !== 'string') return { ok: false, message: 'provider must be a string.' }
  if (hasControlCharacters(provider)) return { ok: false, message: 'provider must not contain control characters.' }
  const normalizedProvider = provider.trim()
  if (normalizedProvider.length === 0 || normalizedProvider.length > MAX_PROVIDER_CHARS) {
    return { ok: false, message: `provider must contain between 1 and ${MAX_PROVIDER_CHARS} characters.` }
  }
  return { ok: true, provider: normalizedProvider }
}

export type SaveValidation = { ok: true; provider: string; models: string[] } | { ok: false; message: string }

export function validateSaveRequest(body: unknown): SaveValidation {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object.' }
  }
  const { provider, models } = body as { provider?: unknown; models?: unknown }
  if (typeof provider !== 'string' || !Array.isArray(models)) {
    return { ok: false, message: 'provider must be a string and models must be an array of strings.' }
  }
  if (hasControlCharacters(provider)) return { ok: false, message: 'provider must not contain control characters.' }
  const normalizedProvider = provider.trim()
  if (normalizedProvider.length === 0 || normalizedProvider.length > MAX_PROVIDER_CHARS) {
    return { ok: false, message: `provider must contain between 1 and ${MAX_PROVIDER_CHARS} characters.` }
  }
  if (models.length > MAX_SAVED_MODELS)
    return { ok: false, message: `models must contain at most ${MAX_SAVED_MODELS} entries.` }
  const selected: string[] = []
  const seen = new Set<string>()
  for (const model of models) {
    if (typeof model !== 'string') return { ok: false, message: 'Every selected model must be a string.' }
    if (hasControlCharacters(model)) return { ok: false, message: 'Model IDs must not contain control characters.' }
    const normalized = model.trim()
    if (normalized.length === 0 || normalized.length > MAX_MODEL_CHARS)
      return { ok: false, message: `Each model ID must contain between 1 and ${MAX_MODEL_CHARS} characters.` }
    if (!seen.has(normalized)) {
      seen.add(normalized)
      selected.push(normalized)
    }
  }
  return { ok: true, provider: normalizedProvider, models: selected }
}

const UNDO_TOKEN = /^[a-f0-9]{32}$/

export type RestoreValidation = { ok: true; provider: string; undoToken: string } | { ok: false; message: string }

export function validateRestoreRequest(body: unknown): RestoreValidation {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object.' }
  }
  const { provider, undoToken } = body as { provider?: unknown; undoToken?: unknown }
  if (typeof provider !== 'string' || typeof undoToken !== 'string') {
    return { ok: false, message: 'provider and undoToken must be strings.' }
  }
  if (hasControlCharacters(provider) || hasControlCharacters(undoToken)) {
    return { ok: false, message: 'provider and undoToken must not contain control characters.' }
  }
  const normalizedProvider = provider.trim()
  if (normalizedProvider.length === 0 || normalizedProvider.length > MAX_PROVIDER_CHARS) {
    return { ok: false, message: `provider must contain between 1 and ${MAX_PROVIDER_CHARS} characters.` }
  }
  if (!UNDO_TOKEN.test(undoToken)) return { ok: false, message: 'undoToken is not a valid undo token.' }
  return { ok: true, provider: normalizedProvider, undoToken }
}
