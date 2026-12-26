import { sanitizeDetail } from './probe.js'

export interface LlmModelInfo {
  id: string
  name?: string
  description?: string
}

export interface LlmProviderInfo {
  id: string
  name?: string
}

export interface CatalogLlmService {
  listProviders(): readonly LlmProviderInfo[]
  listModels(providerId: string): Promise<readonly LlmModelInfo[]>
}

export interface CatalogModel {
  id: string
  name: string
  description?: string
  nonChat: boolean
}

export interface CatalogProvider {
  id: string
  name: string
  models: CatalogModel[]
  error?: string
}

const NON_CHAT_MODEL =
  /(?:^|[._/-])(?:embed|embeddings?|rerank(?:er)?|moderation|whisper|tts|transcribe|transcription|dall-e|imagen|veo|sora)(?:$|[._/-])/i

export function isLikelyNonChatModel(id: unknown): boolean {
  return typeof id === 'string' && NON_CHAT_MODEL.test(id)
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error !== null && typeof error === 'object' && typeof (error as { message?: unknown }).message === 'string') {
    return (error as { message: string }).message
  }
  return String(error ?? 'Unknown error')
}

export async function readCatalog(llm: CatalogLlmService, include?: ReadonlySet<string>): Promise<CatalogProvider[]> {
  if (
    llm === undefined ||
    llm === null ||
    typeof llm.listProviders !== 'function' ||
    typeof llm.listModels !== 'function'
  ) {
    throw new TypeError('readCatalog requires an LLM service with listProviders() and listModels()')
  }
  const providers = llm.listProviders().filter(provider => include === undefined || include.has(String(provider.id)))
  return Promise.all(
    providers.map(async (provider): Promise<CatalogProvider> => {
      const id = String(provider.id)
      const name = typeof provider.name === 'string' && provider.name.length > 0 ? provider.name : id
      try {
        const listed = await llm.listModels(id)
        const unique = new Map<string, CatalogModel>()
        for (const model of listed) {
          const modelId = String(model.id)
          if (unique.has(modelId)) continue
          unique.set(modelId, {
            id: modelId,
            name: typeof model.name === 'string' && model.name.length > 0 ? model.name : modelId,
            ...(typeof model.description === 'string' && model.description.length > 0
              ? { description: sanitizeDetail(model.description, 240) }
              : {}),
            nonChat: isLikelyNonChatModel(modelId),
          })
        }
        return { id, name, models: [...unique.values()] }
      } catch (error: unknown) {
        return { id, name, models: [], error: sanitizeDetail(errorMessage(error)) || 'Could not read this provider.' }
      }
    }),
  )
}
