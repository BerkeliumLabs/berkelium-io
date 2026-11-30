/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import {
  MAX_ERROR_TEXT_CHARS,
  MAX_SSE_LINE_BYTES,
  createThoughtSplitter,
  extractOpenAiErrorMessage,
  flushThoughtSplitter,
  parseSseStream,
  pushThoughtChunk,
  type SseEvent,
} from "../chat-sse.ts"

function streamFromChunks(chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder()
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk)
      }
      controller.close()
    },
  })
}

describe("parseSseStream", () => {
  it("handles chunk-split SSE frames, CRLF, keepalive comments, and [DONE]", async () => {
    const events: SseEvent[] = []
    const stream = streamFromChunks([
      ": keepalive\r\n\r\n",
      "da",
      'ta: {"choices":[{"delta":{"content":"Hel"}}]}\r\n\r\n',
      'data: {"choices":[{"delta":{"content":"lo","reasoning_content":"think"}}]}\n\n',
      'data: {"usage":{"prompt_tokens":12,"completion_tokens":5,"total_tokens":17}}\n\n',
      "data: [DONE]\n\n",
      'data: {"choices":[{"delta":{"content":"ignored"}}]}\n\n',
    ])

    await parseSseStream(stream, (ev) => events.push(ev))

    assert.deepEqual(events, [
      { type: "delta", content: "Hel", reasoning: undefined, finishReason: null },
      { type: "delta", content: "lo", reasoning: "think", finishReason: null },
      { type: "usage", promptTokens: 12, completionTokens: 5, totalTokens: 17 },
      { type: "done" },
    ])
  })

  it("decodes multi-byte UTF-8 characters split across Uint8Array chunks", async () => {
    const emoji = new TextEncoder().encode('data: {"choices":[{"delta":{"content":"🚀"}}]}\n\n')
    const splitAt = emoji.length - 5
    const events: SseEvent[] = []

    await parseSseStream(
      streamFromChunks([emoji.slice(0, splitAt), emoji.slice(splitAt)]),
      (ev) => events.push(ev)
    )

    assert.deepEqual(events, [
      { type: "delta", content: "🚀", reasoning: undefined, finishReason: null },
    ])
  })

  it("ignores malformed JSON lines and flushes trailing unterminated line on EOF", async () => {
    const events: SseEvent[] = []
    const stream = streamFromChunks([
      "data: {not-json}\n\n",
      'data: {"choices":[{"delta":{"content":"ok"},"finish_reason":"stop"}]}',
    ])

    await parseSseStream(stream, (ev) => events.push(ev))

    assert.deepEqual(events, [
      { type: "delta", content: "ok", reasoning: undefined, finishReason: "stop" },
    ])
  })

  it("enforces MAX_SSE_LINE_BYTES cap without throwing", async () => {
    const events: SseEvent[] = []
    const oversized = "data: " + "a".repeat(MAX_SSE_LINE_BYTES + 64) + "\n"
    const stream = streamFromChunks([
      oversized,
      'data: {"choices":[{"delta":{"content":"after"}}]}\n\n',
    ])

    await parseSseStream(stream, (ev) => events.push(ev))

    assert.equal(events.some((e) => e.type === "error"), true)
    assert.equal(
      events.some((e) => e.type === "delta" && e.content === "after"),
      true
    )
  })
})

describe("thought tag state machine", () => {
  it("extracts <thought>...</thought> across arbitrary chunk boundaries", () => {
    const state = createThoughtSplitter()
    const chunks = ["<tho", "ught>step ", "1</tho", "ught>final ", "answer"]
    let content = ""
    let reasoning = ""

    for (const chunk of chunks) {
      const out = pushThoughtChunk(state, chunk)
      content += out.content
      reasoning += out.reasoning
    }
    const tail = flushThoughtSplitter(state)
    content += tail.content
    reasoning += tail.reasoning

    assert.equal(reasoning, "step 1")
    assert.equal(content, "final answer")
  })

  it("flushes unclosed <thought> cleanly when stopped mid-reasoning", () => {
    const state = createThoughtSplitter()
    const out1 = pushThoughtChunk(state, "<thought>partial reason")
    const out2 = flushThoughtSplitter(state)

    assert.equal(out1.reasoning + out2.reasoning, "partial reason")
    assert.equal(out1.content + out2.content, "")
  })

  it("does not swallow normal '<' comparisons in prose", () => {
    const state = createThoughtSplitter()
    const out1 = pushThoughtChunk(state, "x < 5")
    const out2 = flushThoughtSplitter(state)

    assert.equal(out1.content + out2.content, "x < 5")
    assert.equal(out1.reasoning + out2.reasoning, "")
  })
})

describe("extractOpenAiErrorMessage", () => {
  it("extracts OpenAI JSON error.message and truncates oversized bodies", () => {
    const msg = extractOpenAiErrorMessage(
      JSON.stringify({ error: { message: "Model not loaded" } }),
      502
    )
    assert.equal(msg, "Model not loaded")

    const longBody = "x".repeat(MAX_ERROR_TEXT_CHARS + 100)
    const truncated = extractOpenAiErrorMessage(longBody, 504)
    assert.equal(truncated.length, MAX_ERROR_TEXT_CHARS)
    assert.equal(truncated.endsWith("..."), true)
  })
})
