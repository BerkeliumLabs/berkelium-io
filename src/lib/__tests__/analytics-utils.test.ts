import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  formatBytes,
  formatCompactNumber,
  formatLatencyMs,
  formatPercent,
  getDateRangeForPreset,
  toLocalDateString,
} from "../analytics-utils.ts"

describe("analytics-utils", () => {
  it("computes preset date bounds relative to a reference date", () => {
    const ref = new Date(2026, 10, 30, 14, 30, 0) // 2026-11-30
    assert.equal(toLocalDateString(ref), "2026-11-30")
    assert.deepEqual(getDateRangeForPreset("today", ref), {
      start_date: "2026-11-30",
      end_date: "2026-11-30",
    })
    assert.deepEqual(getDateRangeForPreset("7d", ref), {
      start_date: "2026-11-24",
      end_date: "2026-11-30",
    })
    assert.deepEqual(getDateRangeForPreset("30d", ref), {
      start_date: "2026-11-01",
      end_date: "2026-11-30",
    })
  })

  it("formats bytes, latencies, compact numbers, and percentages", () => {
    assert.equal(formatBytes(null), "N/A")
    assert.equal(formatBytes(512 * 1024 * 1024), "512 MB")
    assert.equal(formatBytes(4 * 1024 ** 3), "4.0 GB")

    assert.equal(formatLatencyMs(null), "—")
    assert.equal(formatLatencyMs(42.7), "43 ms")
    assert.equal(formatLatencyMs(1450), "1.45 s")

    assert.equal(formatCompactNumber(950), "950")
    assert.equal(formatCompactNumber(12400), "12.4k")
    assert.equal(formatCompactNumber(2_500_000), "2.5M")

    assert.equal(formatPercent(null), "N/A")
    assert.equal(formatPercent(37.46), "37.5%")
  })
})
