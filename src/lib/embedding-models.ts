import { isEmbeddingModelId } from "./chat-models.ts"
import type { ModelInfo } from "./tauri-commands.ts"

export interface EmbeddingModelOption {
  id: string
  label: string
  size: string | null
}

function isEmbeddingCapable(id: string, local?: ModelInfo): boolean {
  return local?.capability === "embedding" || isEmbeddingModelId(id)
}

/**
 * Reconciles `/v1/models` IDs with local `ModelInfo` metadata, keeping only
 * embedding-capable models. Falls back to `localModels` when proxy IDs are empty.
 */
export function reconcileEmbeddingModels(
  proxyModelIds: string[],
  localModels: ModelInfo[]
): EmbeddingModelOption[] {
  const byId = new Map<string, ModelInfo>()
  for (const model of localModels) {
    byId.set(model.id, model)
    if (model.name && !byId.has(model.name)) {
      byId.set(model.name, model)
    }
  }

  if (proxyModelIds.length === 0) {
    return localModels
      .filter((model) => isEmbeddingCapable(model.id, model))
      .map((model) => ({
        id: model.id,
        label: model.name || model.id,
        size: model.size ?? null,
      }))
  }

  const seen = new Set<string>()
  const options: EmbeddingModelOption[] = []

  for (const rawId of proxyModelIds) {
    const id = rawId.trim()
    if (!id || seen.has(id)) {
      continue
    }
    seen.add(id)

    const local = byId.get(id)
    if (!isEmbeddingCapable(id, local)) {
      continue
    }

    options.push({
      id,
      label: local?.name || id,
      size: local?.size ?? null,
    })
  }

  return options
}
