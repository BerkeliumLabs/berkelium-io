export const MAX_SSE_LINE_BYTES = 1024 * 1024
export const MAX_ERROR_TEXT_CHARS = 500

export type SseEvent =
  | {
      type: "delta"
      content?: string
      reasoning?: string
      finishReason?: string | null
    }
  | {
      type: "usage"
      promptTokens: number
      completionTokens: number
      totalTokens: number
    }
  | { type: "done" }
  | { type: "error"; message: string }

export interface ThoughtSplitterState {
  inThought: boolean
  pending: string
}

const OPEN_TAG = "<thought>"
const CLOSE_TAG = "</thought>"

export function createThoughtSplitter(): ThoughtSplitterState {
  return { inThought: false, pending: "" }
}

/**
 * Splits a streaming text chunk into prose (`content`) and `<thought>...</thought>`
 * reasoning (`reasoning`), buffering partial tag prefixes across chunk boundaries.
 */
export function pushThoughtChunk(
  state: ThoughtSplitterState,
  chunk: string
): { content: string; reasoning: string } {
  let content = ""
  let reasoning = ""
  let buffer = state.pending + chunk
  state.pending = ""

  while (buffer.length > 0) {
    const targetTag = state.inThought ? CLOSE_TAG : OPEN_TAG
    const idx = buffer.indexOf(targetTag)

    if (idx !== -1) {
      const before = buffer.slice(0, idx)
      if (state.inThought) {
        reasoning += before
      } else {
        content += before
      }
      state.inThought = !state.inThought
      buffer = buffer.slice(idx + targetTag.length)
      continue
    }

    // Check if the tail of `buffer` is a non-empty prefix of `targetTag`.
    const maxCheck = Math.min(buffer.length, targetTag.length - 1)
    let matchLen = 0
    for (let len = maxCheck; len >= 1; len--) {
      if (targetTag.startsWith(buffer.slice(buffer.length - len))) {
        matchLen = len
        break
      }
    }

    const safe = buffer.slice(0, buffer.length - matchLen)
    if (safe.length > 0) {
      if (state.inThought) {
        reasoning += safe
      } else {
        content += safe
      }
    }
    state.pending = buffer.slice(buffer.length - matchLen)
    break
  }

  return { content, reasoning }
}

/** Flushes any buffered partial tag text when the stream ends or is stopped. */
export function flushThoughtSplitter(
  state: ThoughtSplitterState
): { content: string; reasoning: string } {
  const rest = state.pending
  state.pending = ""
  if (!rest) {
    return { content: "", reasoning: "" }
  }
  return state.inThought
    ? { content: "", reasoning: rest }
    : { content: rest, reasoning: "" }
}

function processSseLine(
  rawLine: string,
  onEvent: (event: SseEvent) => void
): boolean {
  const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine
  if (!line || line.startsWith(":")) {
    return false
  }
  if (!line.startsWith("data:")) {
    return false
  }

  const payload = line.slice(5).trim()
  if (!payload) {
    return false
  }
  if (payload === "[DONE]") {
    onEvent({ type: "done" })
    return true
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return false
  }

  if (!parsed || typeof parsed !== "object") {
    return false
  }
  const obj = parsed as Record<string, unknown>

  if (obj.error && typeof obj.error === "object") {
    const errObj = obj.error as Record<string, unknown>
    const msg =
      typeof errObj.message === "string" && errObj.message.trim()
        ? errObj.message.trim()
        : "Upstream error"
    onEvent({ type: "error", message: truncatePlainText(msg) })
    return false
  }

  const choices = Array.isArray(obj.choices) ? obj.choices : []
  const firstChoice =
    choices[0] && typeof choices[0] === "object"
      ? (choices[0] as Record<string, unknown>)
      : null

  if (firstChoice) {
    const delta =
      firstChoice.delta && typeof firstChoice.delta === "object"
        ? (firstChoice.delta as Record<string, unknown>)
        : null
    const finishReason =
      typeof firstChoice.finish_reason === "string"
        ? firstChoice.finish_reason
        : null

    const content =
      delta && typeof delta.content === "string" ? delta.content : undefined
    const reasoning =
      delta && typeof delta.reasoning_content === "string"
        ? delta.reasoning_content
        : undefined

    if (
      content !== undefined ||
      reasoning !== undefined ||
      finishReason !== null
    ) {
      onEvent({
        type: "delta",
        content,
        reasoning,
        finishReason,
      })
    }
  }

  if (obj.usage && typeof obj.usage === "object") {
    const usage = obj.usage as Record<string, unknown>
    const promptTokens =
      typeof usage.prompt_tokens === "number" && Number.isFinite(usage.prompt_tokens)
        ? usage.prompt_tokens
        : 0
    const completionTokens =
      typeof usage.completion_tokens === "number" &&
      Number.isFinite(usage.completion_tokens)
        ? usage.completion_tokens
        : 0
    const totalTokens =
      typeof usage.total_tokens === "number" && Number.isFinite(usage.total_tokens)
        ? usage.total_tokens
        : promptTokens + completionTokens
    onEvent({
      type: "usage",
      promptTokens,
      completionTokens,
      totalTokens,
    })
  }

  return false
}

/**
 * Parses an OpenAI-compatible SSE `ReadableStream<Uint8Array>` with streaming
 * UTF-8 decoding and a bounded per-line buffer (`MAX_SSE_LINE_BYTES`).
 */
export async function parseSseStream(
  stream: ReadableStream<Uint8Array>,
  onEvent: (event: SseEvent) => void
): Promise<void> {
  const reader = stream.getReader()
  const decoder = new TextDecoder("utf-8")
  let buffer = ""
  let discardingOversizedLine = false

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        break
      }
      const text = decoder.decode(value, { stream: true })
      if (!text) {
        continue
      }

      if (discardingOversizedLine) {
        const nl = text.indexOf("\n")
        if (nl === -1) {
          continue
        }
        discardingOversizedLine = false
        buffer = text.slice(nl + 1)
      } else {
        buffer += text
      }

      let nlIndex = buffer.indexOf("\n")
      while (nlIndex !== -1) {
        const line = buffer.slice(0, nlIndex)
        buffer = buffer.slice(nlIndex + 1)
        if (line.length > MAX_SSE_LINE_BYTES) {
          onEvent({
            type: "error",
            message: "SSE frame exceeded 1 MB line limit and was skipped.",
          })
        } else if (processSseLine(line, onEvent)) {
          await reader.cancel().catch(() => {})
          return
        }
        nlIndex = buffer.indexOf("\n")
      }

      if (buffer.length > MAX_SSE_LINE_BYTES) {
        buffer = ""
        discardingOversizedLine = true
        onEvent({
          type: "error",
          message: "SSE frame exceeded 1 MB line limit and was skipped.",
        })
      }
    }

    const tail = decoder.decode()
    if (!discardingOversizedLine) {
      buffer += tail
      if (buffer.trim().length > 0) {
        processSseLine(buffer, onEvent)
      }
    }
  } finally {
    reader.releaseLock()
  }
}

function truncatePlainText(raw: string): string {
  const normalized = raw.replace(/\s+/g, " ").trim()
  if (normalized.length <= MAX_ERROR_TEXT_CHARS) {
    return normalized
  }
  return `${normalized.slice(0, MAX_ERROR_TEXT_CHARS - 3)}...`
}

/** Extracts a safe, truncated plain-text error message from an HTTP error body. */
export function extractOpenAiErrorMessage(
  rawBody: string,
  statusCode?: number
): string {
  const trimmed = rawBody.trim()
  if (trimmed) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: { message?: unknown }
        message?: unknown
      }
      if (typeof parsed?.error?.message === "string" && parsed.error.message.trim()) {
        return truncatePlainText(parsed.error.message)
      }
      if (typeof parsed?.message === "string" && parsed.message.trim()) {
        return truncatePlainText(parsed.message)
      }
    } catch {
      // Fall back to plain text body below.
    }
    return truncatePlainText(trimmed)
  }

  return statusCode
    ? `Request failed with status ${statusCode}.`
    : "Request failed."
}
