import type { ModelInfo } from "./tauri-commands.ts"

export interface ChatModelOption {
  id: string
  label: string
  capability: "chat" | "multimodal" | "unknown"
  size: string | null
}

export function isEmbeddingModelId(id: string): boolean {
  return /embed(ding)?/i.test(id)
}

/**
 * Reconciles `/v1/models` IDs with local `ModelInfo` metadata, excluding any
 * embedding-only models. Falls back to `localModels` when proxy IDs are empty.
 */
export function reconcileChatModels(
  proxyModelIds: string[],
  localModels: ModelInfo[]
): ChatModelOption[] {
  const byId = new Map<string, ModelInfo>()
  for (const model of localModels) {
    byId.set(model.id, model)
    if (model.name && !byId.has(model.name)) {
      byId.set(model.name, model)
    }
  }

  if (proxyModelIds.length === 0) {
    return localModels
      .filter(
        (model) =>
          model.capability !== "embedding" && !isEmbeddingModelId(model.id)
      )
      .map((model) => ({
        id: model.id,
        label: model.name || model.id,
        capability:
          model.capability === "multimodal"
            ? "multimodal"
            : model.capability === "chat"
              ? "chat"
              : "unknown",
        size: model.size ?? null,
      }))
  }

  const seen = new Set<string>()
  const options: ChatModelOption[] = []

  for (const rawId of proxyModelIds) {
    const id = rawId.trim()
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)

    const local = byId.get(id)
    if (local?.capability === "embedding" || isEmbeddingModelId(id)) {
      continue
    }

    options.push({
      id,
      label: local?.name || id,
      capability:
        local?.capability === "multimodal"
          ? "multimodal"
          : local?.capability === "chat"
            ? "chat"
            : "unknown",
      size: local?.size ?? null,
    })
  }

  return options
}
