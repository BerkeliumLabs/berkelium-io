import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import { useModels } from "@/hooks/use-models"
import { useProxyStatus } from "@/hooks/use-proxy-status"
import { extractOpenAiErrorMessage } from "@/lib/chat-sse"
import {
  reconcileEmbeddingModels,
  type EmbeddingModelOption,
} from "@/lib/embedding-models"
import {
  parseEmbeddingsResponse,
  prepareEmbeddingInputs,
  type BatchInputRow,
  type EmbeddingRunResult,
  type EmbeddingsMode,
} from "@/lib/embeddings-api"

function createRowId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID()
  }
  return `row-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

function createInitialBatchRows(): BatchInputRow[] {
  return [
    { id: createRowId(), text: "" },
    { id: createRowId(), text: "" },
  ]
}

export function useEmbeddings() {
  const { proxyStatus, proxyBaseUrl } = useProxyStatus()
  const modelsState = useModels()

  const [proxyModelIds, setProxyModelIds] = useState<string[]>([])
  const [loadingModels, setLoadingModels] = useState(false)
  const [selectedModel, setSelectedModel] = useState<string>("")
  const [mode, setMode] = useState<EmbeddingsMode>("pair")

  const [inputA, setInputA] = useState("")
  const [inputB, setInputB] = useState("")
  const [batchRows, setBatchRows] = useState<BatchInputRow[]>(
    createInitialBatchRows
  )

  const [isRunning, setIsRunning] = useState(false)
  const [result, setResult] = useState<EmbeddingRunResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [statusAnnouncement, setStatusAnnouncement] = useState("")

  const abortControllerRef = useRef<AbortController | null>(null)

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

  const embeddingModels: EmbeddingModelOption[] = useMemo(
    () => reconcileEmbeddingModels(proxyModelIds, modelsState.models),
    [proxyModelIds, modelsState.models]
  )

  useEffect(() => {
    if (embeddingModels.length === 0) {
      if (selectedModel !== "") setSelectedModel("")
      return
    }
    const stillValid = embeddingModels.some((m) => m.id === selectedModel)
    if (!stillValid) {
      setSelectedModel(embeddingModels[0].id)
    }
  }, [embeddingModels, selectedModel])

  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort()
      abortControllerRef.current = null
    }
  }, [])

  const preparedInputs = useMemo(
    () => prepareEmbeddingInputs(mode, inputA, inputB, batchRows),
    [mode, inputA, inputB, batchRows]
  )

  const addBatchRow = useCallback(() => {
    setBatchRows((prev) => [...prev, { id: createRowId(), text: "" }])
  }, [])

  const updateBatchRow = useCallback((id: string, text: string) => {
    setBatchRows((prev) =>
      prev.map((row) => (row.id === id ? { ...row, text } : row))
    )
  }, [])

  const removeBatchRow = useCallback((id: string) => {
    setBatchRows((prev) => {
      if (prev.length <= 1) return prev
      return prev.filter((row) => row.id !== id)
    })
  }, [])

  const clearInputs = useCallback(() => {
    if (mode === "pair") {
      setInputA("")
      setInputB("")
    } else {
      setBatchRows(createInitialBatchRows())
    }
    setError(null)
  }, [mode])

  const clearResults = useCallback(() => {
    setResult(null)
    setError(null)
    setStatusAnnouncement("Results cleared")
  }, [])

  const cancelRequest = useCallback(() => {
    if (!abortControllerRef.current) return
    abortControllerRef.current.abort()
    abortControllerRef.current = null
    setIsRunning(false)
    setStatusAnnouncement("Embedding request cancelled")
  }, [])

  const generateEmbeddings = useCallback(async () => {
    if (!selectedModel || preparedInputs.length === 0 || isRunning) {
      return
    }

    abortControllerRef.current?.abort()
    const controller = new AbortController()
    abortControllerRef.current = controller

    setIsRunning(true)
    setError(null)
    setStatusAnnouncement("Generating embeddings")

    const startedAt = performance.now()
    try {
      const res = await fetch(`${proxyBaseUrl}/embeddings`, {
        method: "POST",
        credentials: "omit",
        signal: controller.signal,
        headers: {
          "Content-Type": "application/json",
          "X-Berkelium-Client": "internal",
        },
        body: JSON.stringify({
          model: selectedModel,
          input: preparedInputs,
        }),
      })

      const rawText = await res.text()
      if (!res.ok) {
        const message = extractOpenAiErrorMessage(rawText, res.status)
        setError(message)
        setStatusAnnouncement(`Embedding request failed: ${message}`)
        return
      }

      const rawJson = JSON.parse(rawText) as unknown
      const latencyMs = performance.now() - startedAt
      const parsed = parseEmbeddingsResponse(
        rawJson,
        preparedInputs,
        selectedModel,
        latencyMs
      )

      setResult(parsed)
      const dims = parsed.vectors[0]?.dimensions ?? 0
      setStatusAnnouncement(
        `Generated ${parsed.vectors.length} embedding${parsed.vectors.length === 1 ? "" : "s"} (${dims} dimensions) in ${Math.round(parsed.latencyMs)} ms`
      )
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setStatusAnnouncement("Embedding request cancelled")
        return
      }
      const message =
        err instanceof Error ? err.message : "Failed to generate embeddings."
      setError(message)
      setStatusAnnouncement(`Embedding request failed: ${message}`)
    } finally {
      if (abortControllerRef.current === controller) {
        abortControllerRef.current = null
      }
      setIsRunning(false)
    }
  }, [isRunning, preparedInputs, proxyBaseUrl, selectedModel])

  return {
    proxyStatus,
    modelsChecked: modelsState.checked,
    embeddingModels,
    loadingModels,
    selectedModel,
    setSelectedModel,
    refreshProxyModels,
    mode,
    setMode,
    inputA,
    setInputA,
    inputB,
    setInputB,
    batchRows,
    addBatchRow,
    updateBatchRow,
    removeBatchRow,
    clearInputs,
    preparedInputs,
    isRunning,
    result,
    error,
    statusAnnouncement,
    generateEmbeddings,
    cancelRequest,
    clearResults,
  }
}
