export const MAX_BODY_BYTES = 16 * 1024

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

export function sendJson(res: JsonResponse, status: number, payload: unknown, extraHeaders: Record<string, string> = {}): void {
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
  const contentType = (Array.isArray(rawContentType) ? rawContentType[0] ?? '' : rawContentType).split(';')[0]?.trim().toLowerCase() ?? ''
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

export type ProbeValidation =
  | { ok: true; provider: string; model: string }
  | { ok: false; message: string }

export function validateProbeRequest(body: unknown): ProbeValidation {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { ok: false, message: 'Request body must be a JSON object.' }
  }
  const { provider, model } = body as { provider?: unknown; model?: unknown }
  if (typeof provider !== 'string' || typeof model !== 'string') {
    return { ok: false, message: 'Both provider and model must be strings.' }
  }
  if (/[\u0000-\u001f\u007f]/.test(provider) || /[\u0000-\u001f\u007f]/.test(model)) {
    return { ok: false, message: 'provider and model must not contain control characters.' }
  }
  const normalizedProvider = provider.trim()
  const normalizedModel = model.trim()
  if (normalizedProvider.length === 0 || normalizedProvider.length > 128) {
    return { ok: false, message: 'provider must contain between 1 and 128 characters.' }
  }
  if (normalizedModel.length === 0 || normalizedModel.length > 256) {
    return { ok: false, message: 'model must contain between 1 and 256 characters.' }
  }
  return { ok: true, provider: normalizedProvider, model: normalizedModel }
}
