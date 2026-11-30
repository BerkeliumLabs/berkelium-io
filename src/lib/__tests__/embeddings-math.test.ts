/// <reference types="node" />
import { describe, it } from "node:test"
import assert from "node:assert/strict"

import {
  computeCosineSimilarity,
  computeL2Norm,
  computeMinMax,
  computeSimilarityMatrix,
  formatScore,
  formatVectorPreview,
} from "../embeddings-math.ts"

describe("embeddings-math", () => {
  it("computes L2 norm and min/max safely including large vectors", () => {
    assert.equal(computeL2Norm([]), 0)
    assert.equal(computeL2Norm([3, 4]), 5)
    assert.equal(computeMinMax([]), null)
    assert.deepEqual(computeMinMax([-2.5, 0, 4.25, 1]), { min: -2.5, max: 4.25 })

    // 200k elements would overflow Math.min(...arr) if spread is used
    const large = Array.from({ length: 200_000 }, (_, i) => (i === 10 ? -9 : i === 99 ? 42 : 0.1))
    assert.deepEqual(computeMinMax(large), { min: -9, max: 42 })
  })

  it("computes cosine similarity for identical, orthogonal, opposite, zero-norm, and mismatched vectors", () => {
    const identical = computeCosineSimilarity([1, 2, 3], [1, 2, 3])
    assert.ok(identical !== null && Math.abs(identical - 1) < 1e-12)

    const orthogonal = computeCosineSimilarity([1, 0, 0], [0, 1, 0])
    assert.equal(orthogonal, 0)

    const opposite = computeCosineSimilarity([2, -4], [-2, 4])
    assert.ok(opposite !== null && Math.abs(opposite + 1) < 1e-12)

    assert.equal(computeCosineSimilarity([0, 0, 0], [1, 2, 3]), null)
    assert.equal(computeCosineSimilarity([0, 0], [0, 0]), null)
    assert.equal(computeCosineSimilarity([1, 2], [1, 2, 3]), null)
    assert.equal(computeCosineSimilarity([], []), null)
  })

  it("builds symmetric N×N similarity matrix and flags mismatches or zero norms", () => {
    const res = computeSimilarityMatrix([
      [1, 0],
      [0, 1],
      [1, 1],
    ])
    assert.equal(res.hasDimensionMismatch, false)
    assert.equal(res.hasZeroNorm, false)
    assert.equal(res.matrix.length, 3)
    assert.equal(res.matrix[0]?.[0], 1)
    assert.equal(res.matrix[1]?.[1], 1)
    assert.equal(res.matrix[0]?.[1], 0)
    assert.equal(res.matrix[1]?.[0], 0)
    assert.ok(
      res.matrix[0]?.[2] !== null &&
        res.matrix[2]?.[0] !== null &&
        Math.abs(res.matrix[0][2]! - res.matrix[2][0]!) < 1e-12
    )

    const mismatched = computeSimilarityMatrix([
      [1, 0],
      [0, 0],
      [1, 0, 1],
    ])
    assert.equal(mismatched.hasDimensionMismatch, true)
    assert.equal(mismatched.hasZeroNorm, true)
    assert.equal(mismatched.matrix[1]?.[1], null)
    assert.equal(mismatched.matrix[0]?.[2], null)
  })

  it("formats vector previews without mutating input and formats scores", () => {
    const values = [1, 2, 3, 4, 5]
    const preview = formatVectorPreview(values, 3)
    assert.deepEqual(preview, { slice: [1, 2, 3], truncated: true, remaining: 2 })
    assert.deepEqual(values, [1, 2, 3, 4, 5])

    assert.equal(formatScore(0.84126, 4), "0.8413")
    assert.equal(formatScore(null), "N/A")
  })
})
