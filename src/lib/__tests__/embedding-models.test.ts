/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import { reconcileEmbeddingModels } from "../embedding-models.ts"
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
  {
    id: "custom-vector-v1",
    name: "Custom Vector Model",
    size: "120 MB",
    modified: null,
    capability: "embedding",
    backend: "cpu",
    source: "cli",
  },
]

describe("embedding-models", () => {
  it("keeps only embedding-capable and embedding-named models from /v1/models", () => {
    const result = reconcileEmbeddingModels(
      [
        "  litert-community/embeddinggemma-2-740m-litert-lm  ",
        "litert-community/gemma-4-E2B-it-litert-lm",
        "text-embed-small",
        "litert-community/embeddinggemma-2-740m-litert-lm",
        "custom-vector-v1",
      ],
      LOCAL_MODELS
    )

    assert.deepEqual(
      result.map((m) => m.id),
      [
        "litert-community/embeddinggemma-2-740m-litert-lm",
        "text-embed-small",
        "custom-vector-v1",
      ]
    )
    assert.equal(result[0]?.label, "EmbeddingGemma 2 (740M)")
    assert.equal(result[0]?.size, "485 MB")
    assert.equal(result[1]?.label, "text-embed-small")
    assert.equal(result[1]?.size, null)
  })

  it("returns empty array when only chat/multimodal models are installed", () => {
    const chatOnly = LOCAL_MODELS.filter((m) => m.capability !== "embedding")
    const result = reconcileEmbeddingModels(
      ["litert-community/gemma-4-E2B-it-litert-lm"],
      chatOnly
    )
    assert.deepEqual(result, [])
  })

  it("falls back to embedding localModels when proxy /v1/models is empty", () => {
    const result = reconcileEmbeddingModels([], LOCAL_MODELS)
    assert.deepEqual(
      result.map((m) => m.id),
      [
        "litert-community/embeddinggemma-2-740m-litert-lm",
        "custom-vector-v1",
      ]
    )
  })
})
