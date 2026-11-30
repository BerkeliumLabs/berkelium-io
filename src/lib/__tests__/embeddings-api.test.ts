/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import {
  parseEmbeddingsResponse,
  prepareEmbeddingInputs,
} from "../embeddings-api.ts"

describe("embeddings-api", () => {
  it("prepares Pair and Batch inputs while filtering empty/whitespace rows", () => {
    assert.deepEqual(prepareEmbeddingInputs("pair", "  hello  ", "   ", []), [
      "hello",
    ])
    assert.deepEqual(prepareEmbeddingInputs("pair", "hello", "world", []), [
      "hello",
      "world",
    ])
    assert.deepEqual(prepareEmbeddingInputs("pair", "   ", "world", []), [])

    assert.deepEqual(
      prepareEmbeddingInputs("batch", "", "", [
        { id: "1", text: "  first  " },
        { id: "2", text: "   " },
        { id: "3", text: "second" },
      ]),
      ["first", "second"]
    )
  })

  it("aligns out-of-order data[].index entries and computes stats + matrix", () => {
    const raw = {
      object: "list",
      model: "embeddinggemma-2-740m",
      data: [
        { object: "embedding", index: 1, embedding: [0, 3] },
        { object: "embedding", index: 0, embedding: [3, 0] },
      ],
      usage: { prompt_tokens: 9, total_tokens: 9 },
    }

    const result = parseEmbeddingsResponse(
      raw,
      ["alpha", "beta"],
      "fallback-model",
      42.5
    )

    assert.equal(result.model, "embeddinggemma-2-740m")
    assert.equal(result.latencyMs, 42.5)
    assert.equal(result.promptTokens, 9)
    assert.equal(result.totalTokens, 9)
    assert.equal(result.vectors.length, 2)
    assert.equal(result.vectors[0]?.inputText, "alpha")
    assert.deepEqual(result.vectors[0]?.values, [3, 0])
    assert.equal(result.vectors[0]?.l2Norm, 3)
    assert.equal(result.vectors[1]?.inputText, "beta")
    assert.equal(result.similarityMatrix[0]?.[1], 0)
  })

  it("handles omitted usage gracefully and rejects malformed payloads", () => {
    const noUsage = parseEmbeddingsResponse(
      {
        data: [{ index: 0, embedding: [1, 0] }],
      },
      ["only"],
      "embed-1",
      15
    )
    assert.equal(noUsage.model, "embed-1")
    assert.equal(noUsage.promptTokens, null)
    assert.equal(noUsage.totalTokens, null)

    assert.throws(
      () =>
        parseEmbeddingsResponse(
          {
            data: [
              { index: 0, embedding: [1] },
              { index: 0, embedding: [2] },
            ],
          },
          ["a", "b"],
          "embed-1",
          10
        ),
      /duplicate|index/i
    )

    assert.throws(
      () => parseEmbeddingsResponse({ data: [] }, ["a"], "embed-1", 10),
      /data|empty/i
    )
  })
})
