export interface SimilarityMatrixResult {
  matrix: (number | null)[][]
  hasDimensionMismatch: boolean
  hasZeroNorm: boolean
}

export interface VectorPreview {
  slice: number[]
  truncated: boolean
  remaining: number
}

/** Computes the Euclidean (L2) norm of a numeric vector. */
export function computeL2Norm(values: readonly number[]): number {
  let sumSq = 0
  for (let i = 0; i < values.length; i++) {
    const v = values[i]
    sumSq += v * v
  }
  return Math.sqrt(sumSq)
}

/** Computes minimum and maximum values in a single pass without spread stack limits. */
export function computeMinMax(
  values: readonly number[]
): { min: number; max: number } | null {
  if (values.length === 0) return null
  let min = values[0]
  let max = values[0]
  for (let i = 1; i < values.length; i++) {
    const v = values[i]
    if (v < min) min = v
    if (v > max) max = v
  }
  return { min, max }
}

/**
 * Computes cosine similarity in `[-1, 1]` between two vectors, returning `null`
 * if either vector is empty, zero-norm, or has mismatched dimensions.
 */
export function computeCosineSimilarity(
  a: readonly number[],
  b: readonly number[]
): number | null {
  if (a.length === 0 || a.length !== b.length) {
    return null
  }
  let dot = 0
  let normASq = 0
  let normBSq = 0
  for (let i = 0; i < a.length; i++) {
    const va = a[i]
    const vb = b[i]
    dot += va * vb
    normASq += va * va
    normBSq += vb * vb
  }
  const denom = Math.sqrt(normASq) * Math.sqrt(normBSq)
  if (denom === 0 || !Number.isFinite(denom)) {
    return null
  }
  const raw = dot / denom
  if (raw > 1) return 1
  if (raw < -1) return -1
  return raw
}

/** Computes a symmetric N×N pairwise cosine similarity matrix for a batch of vectors. */
export function computeSimilarityMatrix(
  vectors: readonly (readonly number[])[]
): SimilarityMatrixResult {
  const n = vectors.length
  const matrix: (number | null)[][] = Array.from({ length: n }, () =>
    Array<number | null>(n).fill(null)
  )
  let hasDimensionMismatch = false
  let hasZeroNorm = false

  const expectedDim = vectors[0]?.length ?? 0
  const norms = vectors.map((v) => computeL2Norm(v))

  for (let i = 0; i < n; i++) {
    if (vectors[i].length !== expectedDim) {
      hasDimensionMismatch = true
    }
    if (norms[i] === 0) {
      hasZeroNorm = true
    }
    matrix[i][i] = norms[i] === 0 || vectors[i].length === 0 ? null : 1
    for (let j = i + 1; j < n; j++) {
      if (vectors[i].length !== vectors[j].length) {
        hasDimensionMismatch = true
      }
      const sim = computeCosineSimilarity(vectors[i], vectors[j])
      matrix[i][j] = sim
      matrix[j][i] = sim
    }
  }

  return { matrix, hasDimensionMismatch, hasZeroNorm }
}

/** Returns a non-mutating leading slice of vector components for compact preview. */
export function formatVectorPreview(
  values: readonly number[],
  limit = 12
): VectorPreview {
  const safeLimit = Math.max(0, limit)
  const slice = values.slice(0, safeLimit)
  return {
    slice,
    truncated: values.length > safeLimit,
    remaining: Math.max(0, values.length - safeLimit),
  }
}

/** Formats a similarity score to fixed decimals, or `"N/A"` when unavailable. */
export function formatScore(value: number | null, digits = 4): string {
  if (value === null || !Number.isFinite(value)) {
    return "N/A"
  }
  return value.toFixed(digits)
}
