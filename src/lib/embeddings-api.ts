import {
  computeL2Norm,
  computeMinMax,
  computeSimilarityMatrix,
} from "./embeddings-math.ts"

export type EmbeddingsMode = "pair" | "batch"

export interface BatchInputRow {
  id: string
  text: string
}

export interface EmbeddingVectorResult {
  index: number
  inputText: string
  values: number[]
  dimensions: number
  l2Norm: number
  min: number
  max: number
}

export interface EmbeddingRunResult {
  model: string
  vectors: EmbeddingVectorResult[]
  similarityMatrix: (number | null)[][]
  hasDimensionMismatch: boolean
  hasZeroNorm: boolean
  latencyMs: number
  promptTokens: number | null
  totalTokens: number | null
  rawResponse: unknown
  createdAt: string
}

export interface RawEmbeddingItem {
  object?: unknown
  embedding?: unknown
  index?: unknown
}

export interface RawEmbeddingsResponse {
  object?: unknown
  model?: unknown
  data?: unknown
  usage?: {
    prompt_tokens?: unknown
    total_tokens?: unknown
  } | null
}

/**
 * Collects trimmed, non-empty text inputs for either Pair or Batch mode.
 * In Pair mode, a whitespace-only Input A yields an empty array.
 */
export function prepareEmbeddingInputs(
  mode: EmbeddingsMode,
  inputA: string,
  inputB: string,
  batchRows: readonly BatchInputRow[]
): string[] {
  if (mode === "pair") {
    const trimmedA = inputA.trim()
    if (!trimmedA) return []
    const trimmedB = inputB.trim()
    return trimmedB ? [trimmedA, trimmedB] : [trimmedA]
  }

  const inputs: string[] = []
  for (const row of batchRows) {
    const trimmed = row.text.trim()
    if (trimmed) {
      inputs.push(trimmed)
    }
  }
  return inputs
}

function readOptionalFiniteInt(val: unknown): number | null {
  return typeof val === "number" && Number.isFinite(val) ? val : null
}

/**
 * Parses an OpenAI-compatible `/v1/embeddings` response, aligns `data` entries by
 * `index`, and computes per-vector stats plus the pairwise similarity matrix.
 */
export function parseEmbeddingsResponse(
  raw: unknown,
  submittedInputs: readonly string[],
  fallbackModel: string,
  latencyMs: number
): EmbeddingRunResult {
  if (!raw || typeof raw !== "object") {
    throw new Error("Invalid embeddings response: expected a JSON object.")
  }

  const body = raw as RawEmbeddingsResponse
  if (!Array.isArray(body.data) || body.data.length === 0) {
    throw new Error("Embeddings response contained an empty or missing `data` array.")
  }

  const ordered = new Array<EmbeddingVectorResult>(submittedInputs.length)
  const seenIndices = new Set<number>()

  for (let i = 0; i < body.data.length; i++) {
    const item = body.data[i] as RawEmbeddingItem
    if (!item || typeof item !== "object") {
      throw new Error(`Invalid embedding entry at position ${i}.`)
    }
    const idx =
      typeof item.index === "number" && Number.isInteger(item.index)
        ? item.index
        : i
    if (idx < 0 || idx >= submittedInputs.length) {
      throw new Error(
        `Embedding entry index ${idx} is out of bounds for ${submittedInputs.length} submitted input(s).`
      )
    }
    if (seenIndices.has(idx)) {
      throw new Error(`Duplicate embedding index ${idx} in server response.`)
    }
    seenIndices.add(idx)

    if (!Array.isArray(item.embedding)) {
      throw new Error(`Missing numeric \`embedding\` array for index ${idx}.`)
    }
    const values: number[] = []
    for (let k = 0; k < item.embedding.length; k++) {
      const n = item.embedding[k]
      if (typeof n !== "number" || !Number.isFinite(n)) {
        throw new Error(`Non-numeric embedding component at index ${idx}[${k}].`)
      }
      values.push(n)
    }

    const minMax = computeMinMax(values)
    ordered[idx] = {
      index: idx,
      inputText: submittedInputs[idx],
      values,
      dimensions: values.length,
      l2Norm: computeL2Norm(values),
      min: minMax ? minMax.min : 0,
      max: minMax ? minMax.max : 0,
    }
  }

  const vectors = ordered.filter(
    (entry): entry is EmbeddingVectorResult => entry !== undefined
  )
  if (vectors.length !== submittedInputs.length) {
    throw new Error(
      `Expected ${submittedInputs.length} embedding(s), received ${vectors.length}.`
    )
  }

  const { matrix, hasDimensionMismatch, hasZeroNorm } =
    computeSimilarityMatrix(vectors.map((v) => v.values))

  const model =
    typeof body.model === "string" && body.model.trim()
      ? body.model.trim()
      : fallbackModel

  const usage =
    body.usage && typeof body.usage === "object" ? body.usage : undefined

  return {
    model,
    vectors,
    similarityMatrix: matrix,
    hasDimensionMismatch,
    hasZeroNorm,
    latencyMs,
    promptTokens: readOptionalFiniteInt(usage?.prompt_tokens),
    totalTokens: readOptionalFiniteInt(usage?.total_tokens),
    rawResponse: raw,
    createdAt: new Date().toISOString(),
  }
}
