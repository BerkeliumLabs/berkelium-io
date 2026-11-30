/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import {
  clampMaxTokens,
  clampTemperature,
  computeChatMetrics,
} from "../chat-metrics.ts"

describe("chat-metrics", () => {
  it("clamps temperature to [0.0, 2.0] and maxTokens to [1, maxOutputCeiling]", () => {
    assert.equal(clampTemperature(-0.5), 0)
    assert.equal(clampTemperature(2.7), 2)
    assert.equal(clampTemperature(Number.NaN), 0.7)
    assert.equal(clampTemperature(0.85), 0.85)

    assert.equal(clampMaxTokens(4096, 2048), 2048)
    assert.equal(clampMaxTokens(0, 2048), 1)
    assert.equal(clampMaxTokens(Number.NaN, 512), 512)
  })

  it("computes TTFT, latency, and tokens/sec safely", () => {
    const metrics = computeChatMetrics({
      requestStartMs: 1000,
      firstTokenMs: 1200,
      finishedAtMs: 2200,
      promptTokens: 20,
      completionTokens: 50,
      totalTokens: 70,
    })

    assert.equal(metrics.ttftMs, 200)
    assert.equal(metrics.latencyMs, 1200)
    assert.equal(metrics.tokensPerSec, 50)
  })

  it("handles missing usage and zero-duration streams without NaN or Infinity", () => {
    const noUsage = computeChatMetrics({
      requestStartMs: 1000,
      firstTokenMs: 1100,
      finishedAtMs: 1500,
    })
    assert.equal(noUsage.ttftMs, 100)
    assert.equal(noUsage.latencyMs, 500)
    assert.equal(noUsage.tokensPerSec, null)

    const zeroDuration = computeChatMetrics({
      requestStartMs: 1000,
      firstTokenMs: null,
      finishedAtMs: 1000,
      completionTokens: 10,
    })
    assert.equal(zeroDuration.ttftMs, null)
    assert.equal(zeroDuration.tokensPerSec, null)
  })
})
