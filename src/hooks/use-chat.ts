import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useModels } from "@/hooks/use-models"
import { useProxyStatus } from "@/hooks/use-proxy-status"
import { useSettings } from "@/hooks/use-settings"
import {
  DEFAULT_CHAT_MAX_TOKENS,
  DEFAULT_CHAT_TEMPERATURE,
  clampMaxTokens,
  clampTemperature,
  computeChatMetrics,
  type ChatMessageMetrics,
  type ChatParameters,
} from "@/lib/chat-metrics"
import { reconcileChatModels, type ChatModelOption } from "@/lib/chat-models"
import {
  createThoughtSplitter,
  extractOpenAiErrorMessage,
  flushThoughtSplitter,
  parseSseStream,
  pushThoughtChunk,
} from "@/lib/chat-sse"

export type ChatMessageStatus = "streaming" | "complete" | "stopped" | "error"

export interface ChatMessage {
  id: string
  role: "user" | "assistant"
  content: string
  reasoning?: string
  isReasoningActive?: boolean
  model?: string
  status: ChatMessageStatus
  error?: string
  metrics?: ChatMessageMetrics
  createdAt: string
}

function createMessageId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `msg-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function countWords(text: string): number {
  const trimmed = text.trim()
  return trimmed ? trimmed.split(/\s+/).length : 0
}

export function useChat() {
  const { proxyStatus, proxyBaseUrl } = useProxyStatus()
  const modelsState = useModels()
  const { settings } = useSettings()

  const maxOutputCeiling = settings?.max_output_tokens ?? 2048

  const [proxyModelIds, setProxyModelIds] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [selectedModel, setSelectedModel] = useState<string>("")
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isStreaming, setIsStreaming] = useState(false)
  const [streamStatusAnnouncement, setStreamStatusAnnouncement] = useState("")
  const [parameters, setParameters] = useState<ChatParameters>({
    temperature: DEFAULT_CHAT_TEMPERATURE,
    maxTokens: clampMaxTokens(DEFAULT_CHAT_MAX_TOKENS, maxOutputCeiling),
    systemPrompt: "",
  })

  const abortControllerRef = useRef<AbortController | null>(null)
  const messagesRef = useRef<ChatMessage[]>(messages)
  messagesRef.current = messages

  // Clamp maxTokens whenever the hardware-derived settings ceiling changes.
  useEffect(() => {
    setParameters((prev) => {
      const clamped = clampMaxTokens(prev.maxTokens, maxOutputCeiling)
      return clamped === prev.maxTokens ? prev : { ...prev, maxTokens: clamped }
    })
  }, [maxOutputCeiling])

  const refreshProxyModels = useCallback(async () => {
    setLoadingModels(true)
    try {
      const res = await fetch(`${proxyBaseUrl}/models`, {
        method: "GET",
        credentials: "omit",
        headers: {
          "X-Berkelium-Client": "internal",
        },
      })
      if (!res.ok) {
        setProxyModelIds([])
        return
      }
      const data = (await res.json()) as {
        data?: Array<{ id?: unknown }>
      }
      const ids = Array.isArray(data?.data)
        ? data.data
            .map((item) => (typeof item?.id === "string" ? item.id : ""))
            .filter(Boolean)
        : []
      setProxyModelIds(ids)
    } catch {
      setProxyModelIds([])
    } finally {
      setLoadingModels(false)
    }
  }, [proxyBaseUrl])

  useEffect(() => {
    void refreshProxyModels()
  }, [refreshProxyModels, modelsState.models])

  const chatModels: ChatModelOption[] = useMemo(
    () => reconcileChatModels(proxyModelIds, modelsState.models),
    [proxyModelIds, modelsState.models]
  )

  useEffect(() => {
    if (chatModels.length === 0) {
      if (selectedModel !== "") setSelectedModel("")
      return
    }
    const stillValid = chatModels.some((m) => m.id === selectedModel)
    if (!stillValid) {
      setSelectedModel(chatModels[0].id)
    }
  }, [chatModels, selectedModel])

  // Abort any in-flight stream on unmount so no orphaned fetch leaks.
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const updateParameters = useCallback(
    (patch: Partial<ChatParameters>) => {
      setParameters((prev) => ({
        temperature:
          patch.temperature !== undefined
            ? clampTemperature(patch.temperature)
            : prev.temperature,
        maxTokens:
          patch.maxTokens !== undefined
            ? clampMaxTokens(patch.maxTokens, maxOutputCeiling)
            : prev.maxTokens,
        systemPrompt:
          patch.systemPrompt !== undefined
            ? patch.systemPrompt
            : prev.systemPrompt,
      }))
    },
    [maxOutputCeiling]
  )

  const resetParameters = useCallback(() => {
    setParameters({
      temperature: DEFAULT_CHAT_TEMPERATURE,
      maxTokens: clampMaxTokens(DEFAULT_CHAT_MAX_TOKENS, maxOutputCeiling),
      systemPrompt: "",
    })
  }, [maxOutputCeiling])

  const runCompletion = useCallback(
    async (historyForRequest: ChatMessage[], assistantId: string, modelId: string) => {
      abortControllerRef.current?.abort()
      const controller = new AbortController()
      abortControllerRef.current = controller

      setIsStreaming(true)
      setStreamStatusAnnouncement("Generating response")

      const requestStartMs = performance.now()
      let firstTokenMs: number | null = null
      let promptTokens: number | null = null
      let completionTokens: number | null = null
      let totalTokens: number | null = null
      let contentAccum = ""
      let reasoningAccum = ""
      let streamError: string | null = null
      const thoughtSplitter = createThoughtSplitter()

      const payloadMessages: Array<{ role: "system" | "user" | "assistant"; content: string }> = []
      if (parameters.systemPrompt.trim()) {
        payloadMessages.push({
          role: "system",
          content: parameters.systemPrompt.trim(),
        })
      }
      for (const msg of historyForRequest) {
        if (msg.role === "user" || (msg.role === "assistant" && msg.content)) {
          payloadMessages.push({
            role: msg.role,
            content: msg.content,
          })
        }
      }

      try {
        const res = await fetch(`${proxyBaseUrl}/chat/completions`, {
          method: "POST",
          credentials: "omit",
          signal: controller.signal,
          headers: {
            "Content-Type": "application/json",
            "X-Berkelium-Client": "internal",
          },
          body: JSON.stringify({
            model: modelId,
            stream: true,
            temperature: parameters.temperature,
            max_tokens: clampMaxTokens(parameters.maxTokens, maxOutputCeiling),
            messages: payloadMessages,
          }),
        })

        if (!res.ok) {
          const rawBody = await res.text().catch(() => "")
          throw new Error(extractOpenAiErrorMessage(rawBody, res.status))
        }

        if (!res.body) {
          throw new Error("Streaming response body was empty.")
        }

        await parseSseStream(res.body, (event) => {
          if (event.type === "delta") {
            let contentChunk = ""
            let reasoningChunk = event.reasoning ?? ""

            if (event.content) {
              const split = pushThoughtChunk(thoughtSplitter, event.content)
              contentChunk += split.content
              reasoningChunk += split.reasoning
            }

            if (
              firstTokenMs === null &&
              (contentChunk.length > 0 || reasoningChunk.length > 0)
            ) {
              firstTokenMs = performance.now()
            }

            if (contentChunk || reasoningChunk) {
              contentAccum += contentChunk
              reasoningAccum += reasoningChunk
              const reasoningActive =
                thoughtSplitter.inThought ||
                (Boolean(event.reasoning) && !contentAccum)

              setMessages((prev) =>
                prev.map((m) =>
                  m.id === assistantId
                    ? {
                        ...m,
                        content: contentAccum,
                        reasoning: reasoningAccum || undefined,
                        isReasoningActive: reasoningActive,
                      }
                    : m
                )
              )
            }
          } else if (event.type === "usage") {
            promptTokens = event.promptTokens
            completionTokens = event.completionTokens
            totalTokens = event.totalTokens
          } else if (event.type === "error") {
            streamError = event.message
          }
        })

        const flushed = flushThoughtSplitter(thoughtSplitter)
        contentAccum += flushed.content
        reasoningAccum += flushed.reasoning

        const finishedAtMs = performance.now()
        const metrics = computeChatMetrics({
          requestStartMs,
          firstTokenMs,
          finishedAtMs,
          promptTokens,
          completionTokens,
          totalTokens,
        })

        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: contentAccum,
                  reasoning: reasoningAccum || undefined,
                  isReasoningActive: false,
                  status: streamError ? "error" : "complete",
                  error: streamError ?? undefined,
                  metrics,
                }
              : m
          )
        )

        if (streamError) {
          setStreamStatusAnnouncement("Error generating response")
        } else {
          const words = countWords(contentAccum)
          setStreamStatusAnnouncement(`Response ready, ${words} words`)
        }
      } catch (err) {
        const flushed = flushThoughtSplitter(thoughtSplitter)
        contentAccum += flushed.content
        reasoningAccum += flushed.reasoning

        const finishedAtMs = performance.now()
        const metrics = computeChatMetrics({
          requestStartMs,
          firstTokenMs,
          finishedAtMs,
          promptTokens,
          completionTokens,
          totalTokens,
        })

        if (err instanceof DOMException && err.name === "AbortError") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: contentAccum,
                    reasoning: reasoningAccum || undefined,
                    isReasoningActive: false,
                    status: "stopped",
                    metrics,
                  }
                : m
            )
          )
          setStreamStatusAnnouncement("Generation stopped")
        } else {
          const errorMessage =
            err instanceof Error
              ? extractOpenAiErrorMessage(err.message)
              : "Failed to reach local proxy."
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? {
                    ...m,
                    content: contentAccum,
                    reasoning: reasoningAccum || undefined,
                    isReasoningActive: false,
                    status: "error",
                    error: errorMessage,
                    metrics,
                  }
                : m
            )
          )
          setStreamStatusAnnouncement("Error generating response")
        }
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
        setIsStreaming(false)
      }
    },
    [maxOutputCeiling, parameters, proxyBaseUrl]
  )

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim()
      if (!trimmed || !selectedModel || isStreaming) {
        return
      }

      const now = new Date().toISOString()
      const userMessage: ChatMessage = {
        id: createMessageId(),
        role: "user",
        content: trimmed,
        status: "complete",
        createdAt: now,
      }
      const assistantId = createMessageId()
      const assistantPlaceholder: ChatMessage = {
        id: assistantId,
        role: "assistant",
        content: "",
        model: selectedModel,
        status: "streaming",
        createdAt: now,
      }

      const historyForRequest = [...messagesRef.current, userMessage]
      setMessages([...historyForRequest, assistantPlaceholder])

      await runCompletion(historyForRequest, assistantId, selectedModel)
    },
    [isStreaming, runCompletion, selectedModel]
  )

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort()
  }, [])

  const newChat = useCallback(() => {
    abortControllerRef.current?.abort()
    abortControllerRef.current = null
    setIsStreaming(false)
    setMessages([])
    setStreamStatusAnnouncement("Conversation cleared")
  }, [])

  const regenerateLast = useCallback(async () => {
    if (isStreaming || !selectedModel) return
    const current = messagesRef.current
    const last = current[current.length - 1]
    if (!last || last.role !== "assistant") return

    const historyWithoutLast = current.slice(0, -1)
    const replacementId = createMessageId()
    const replacement: ChatMessage = {
      id: replacementId,
      role: "assistant",
      content: "",
      model: selectedModel,
      status: "streaming",
      createdAt: new Date().toISOString(),
    }

    setMessages([...historyWithoutLast, replacement])
    await runCompletion(historyWithoutLast, replacementId, selectedModel)
  }, [isStreaming, runCompletion, selectedModel])

  return {
    proxyStatus,
    proxyBaseUrl,
    chatModels,
    loadingModels,
    modelsChecked: modelsState.checked,
    selectedModel,
    setSelectedModel,
    messages,
    isStreaming,
    streamStatusAnnouncement,
    parameters,
    maxOutputCeiling,
    updateParameters,
    resetParameters,
    sendMessage,
    stopGeneration,
    newChat,
    regenerateLast,
    refreshProxyModels,
  }
}
