export interface ChatParameters {
  temperature: number
  maxTokens: number
  systemPrompt: string
}

export interface ChatMessageMetrics {
  ttftMs: number | null
  latencyMs: number
  promptTokens: number | null
  completionTokens: number | null
  totalTokens: number | null
  tokensPerSec: number | null
}

export const DEFAULT_CHAT_TEMPERATURE = 0.7
export const DEFAULT_CHAT_MAX_TOKENS = 1024

export function clampTemperature(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_CHAT_TEMPERATURE
  }
  const clamped = Math.min(2, Math.max(0, value))
  return Math.round(clamped * 100) / 100
}

export function clampMaxTokens(
  value: number,
  maxOutputCeiling: number
): number {
  const ceiling =
    Number.isFinite(maxOutputCeiling) && maxOutputCeiling >= 1
      ? Math.floor(maxOutputCeiling)
      : 2048
  if (!Number.isFinite(value)) {
    return Math.min(DEFAULT_CHAT_MAX_TOKENS, ceiling)
  }
  return Math.min(ceiling, Math.max(1, Math.round(value)))
}

export interface ComputeChatMetricsInput {
  requestStartMs: number
  firstTokenMs: number | null
  finishedAtMs: number
  promptTokens?: number | null
  completionTokens?: number | null
  totalTokens?: number | null
}

/** Computes TTFT, total latency, and NaN-safe generation speed (tokens/sec). */
export function computeChatMetrics(
  input: ComputeChatMetricsInput
): ChatMessageMetrics {
  const ttftMs =
    input.firstTokenMs != null &&
    Number.isFinite(input.firstTokenMs) &&
    input.firstTokenMs >= input.requestStartMs
      ? Math.round(input.firstTokenMs - input.requestStartMs)
      : null

  const latencyMs = Math.max(
    0,
    Math.round(input.finishedAtMs - input.requestStartMs)
  )

  const promptTokens =
    input.promptTokens != null && Number.isFinite(input.promptTokens)
      ? input.promptTokens
      : null
  const completionTokens =
    input.completionTokens != null && Number.isFinite(input.completionTokens)
      ? input.completionTokens
      : null
  const totalTokens =
    input.totalTokens != null && Number.isFinite(input.totalTokens)
      ? input.totalTokens
      : null

  let tokensPerSec: number | null = null
  if (completionTokens != null && completionTokens > 0) {
    const decodeMs =
      ttftMs != null && latencyMs > ttftMs ? latencyMs - ttftMs : latencyMs
    if (decodeMs > 0) {
      const rate = completionTokens / (decodeMs / 1000)
      if (Number.isFinite(rate)) {
        tokensPerSec = Math.round(rate * 10) / 10
      }
    }
  }

  return {
    ttftMs,
    latencyMs,
    promptTokens,
    completionTokens,
    totalTokens,
    tokensPerSec,
  }
}
