import { sanitizeDetail } from "./probe.js";
const NON_CHAT_MODEL = /(?:^|[._/-])(?:embed|embeddings?|rerank(?:er)?|moderation|whisper|tts|transcribe|transcription|dall-e|imagen|veo|sora)(?:$|[._/-])/i;
function isLikelyNonChatModel(id) {
  return typeof id === "string" && NON_CHAT_MODEL.test(id);
}
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  if (error !== null && typeof error === "object" && typeof error.message === "string") {
    return error.message;
  }
  return String(error ?? "Unknown error");
}
async function readCatalog(llm, include) {
  if (llm === void 0 || llm === null || typeof llm.listProviders !== "function" || typeof llm.listModels !== "function") {
    throw new TypeError("readCatalog requires an LLM service with listProviders() and listModels()");
  }
  const providers = llm.listProviders().filter((provider) => include === void 0 || include.has(String(provider.id)));
  return Promise.all(
    providers.map(async (provider) => {
      const id = String(provider.id);
      const name = typeof provider.name === "string" && provider.name.length > 0 ? provider.name : id;
      try {
        const listed = await llm.listModels(id);
        const unique = /* @__PURE__ */ new Map();
        for (const model of listed) {
          const modelId = String(model.id);
          if (unique.has(modelId)) continue;
          unique.set(modelId, {
            id: modelId,
            name: typeof model.name === "string" && model.name.length > 0 ? model.name : modelId,
            ...typeof model.description === "string" && model.description.length > 0 ? { description: sanitizeDetail(model.description, 240) } : {},
            nonChat: isLikelyNonChatModel(modelId)
          });
        }
        return { id, name, models: [...unique.values()] };
      } catch (error) {
        return { id, name, models: [], error: sanitizeDetail(errorMessage(error)) || "Could not read this provider." };
      }
    })
  );
}
export {
  isLikelyNonChatModel,
  readCatalog
};
