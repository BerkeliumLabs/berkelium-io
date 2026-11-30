/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import { isEmbeddingModelId, reconcileChatModels } from "../chat-models.ts"
import type { ModelInfo } from "../tauri-commands.ts"

const LOCAL_MODELS: ModelInfo[] = [
  {
    id: "litert-community/embeddinggemma-2-740m-litert-lm",
    name: "EmbeddingGemma 2 (740M)",
    size: "485 MB",
    modified: null,
    capability: "embedding",
    backend: "cpu",
    source: "both",
  },
  {
    id: "litert-community/gemma-4-E2B-it-litert-lm",
    name: "Gemma 4 E2B Instruct",
    size: "2.58 GB",
    modified: null,
    capability: "multimodal",
    backend: "gpu",
    source: "both",
  },
]

describe("chat-models", () => {
  it("excludes embedding-capable and embedding-named models from proxy /v1/models", () => {
    const result = reconcileChatModels(
      [
        "litert-community/embeddinggemma-2-740m-litert-lm",
        "litert-community/gemma-4-E2B-it-litert-lm",
        "custom-embed-v1",
        "local-qwen-chat",
      ],
      LOCAL_MODELS
    )

    assert.deepEqual(
      result.map((m) => m.id),
      ["litert-community/gemma-4-E2B-it-litert-lm", "local-qwen-chat"]
    )
    assert.equal(result[0]?.label, "Gemma 4 E2B Instruct")
    assert.equal(result[0]?.capability, "multimodal")
    assert.equal(result[1]?.capability, "unknown")
  })

  it("returns empty array when only embedding models are installed (SC-003)", () => {
    const onlyEmbedding = LOCAL_MODELS.filter((m) => m.capability === "embedding")
    const result = reconcileChatModels(
      ["litert-community/embeddinggemma-2-740m-litert-lm"],
      onlyEmbedding
    )
    assert.deepEqual(result, [])
  })

  it("falls back to non-embedding localModels when proxy returns empty list", () => {
    const result = reconcileChatModels([], LOCAL_MODELS)
    assert.deepEqual(
      result.map((m) => m.id),
      ["litert-community/gemma-4-E2B-it-litert-lm"]
    )
  })

  it("detects embedding keywords case-insensitively", () => {
    assert.equal(isEmbeddingModelId("text-EMBEDDING-3-small"), true)
    assert.equal(isEmbeddingModelId("gemma-4-E2B-it"), false)
  })
})
