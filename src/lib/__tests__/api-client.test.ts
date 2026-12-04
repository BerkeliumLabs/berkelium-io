import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import {
  __resetEventSourceForTest,
  apiRequest,
  listenEvent,
} from "../api-client.ts"

class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static instances: FakeEventSource[] = []

  url: string
  readyState = FakeEventSource.OPEN
  onmessage: ((ev: { data: string }) => void) | null = null
  onerror: (() => void) | null = null
  closed = false

  constructor(url: string) {
    this.url = url
    FakeEventSource.instances.push(this)
  }

  close() {
    this.closed = true
    this.readyState = FakeEventSource.CLOSED
  }

  emitMessage(data: string) {
    this.onmessage?.({ data })
  }
}

const originalFetch = globalThis.fetch
const originalEventSource = globalThis.EventSource

afterEach(() => {
  __resetEventSourceForTest()
  FakeEventSource.instances = []
  globalThis.fetch = originalFetch
  globalThis.EventSource = originalEventSource
})

describe("apiRequest", () => {
  it("sends JSON headers when body is present and parses JSON response", async () => {
    let capturedHeaders: Record<string, string> = {}
    globalThis.fetch = (async (_input, init) => {
      capturedHeaders = (init?.headers ?? {}) as Record<string, string>
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }) as typeof fetch

    const res = await apiRequest<{ ok: boolean }>("/api/test", {
      method: "POST",
      body: JSON.stringify({ hello: "world" }),
    })

    assert.equal(res.ok, true)
    assert.equal(capturedHeaders["Content-Type"], "application/json")
  })

  it("returns undefined on 204 No Content without parsing JSON", async () => {
    globalThis.fetch = (async () =>
      new Response(null, { status: 204 })) as typeof fetch

    const res = await apiRequest<void>("/api/logs", { method: "DELETE" })
    assert.equal(res, undefined)
  })

  it("extracts error text or JSON error message on non-2xx responses", async () => {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ error: "Port 9379 in use" }), {
        status: 400,
      })) as typeof fetch

    await assert.rejects(
      () => apiRequest("/api/settings"),
      (err: unknown) => err instanceof Error && err.message === "Port 9379 in use"
    )

    globalThis.fetch = (async () =>
      new Response("Forbidden: untrusted Origin", { status: 403 })) as typeof fetch

    await assert.rejects(
      () => apiRequest("/api/logs"),
      (err: unknown) =>
        err instanceof Error && err.message === "Forbidden: untrusted Origin"
    )
  })
})

describe("listenEvent", () => {
  it("shares a singleton EventSource, dispatches matching events, and cleans up", () => {
    globalThis.EventSource = FakeEventSource as unknown as typeof EventSource

    const receivedLogs: string[] = []
    const receivedProxy: number[] = []

    const unsub1 = listenEvent<{ line: string }>("litert-log", (p) => {
      receivedLogs.push(p.line)
    })
    const unsub2 = listenEvent<{ port: number }>("proxy-status", (p) => {
      receivedProxy.push(p.port)
    })

    assert.equal(FakeEventSource.instances.length, 1)
    const src = FakeEventSource.instances[0]
    assert.equal(src.url, "/api/events")

    src.emitMessage("not-valid-json")
    src.emitMessage(JSON.stringify({ event: "litert-log", payload: { line: "ready" } }))
    src.emitMessage(JSON.stringify({ event: "proxy-status", payload: { port: 9379 } }))

    assert.deepEqual(receivedLogs, ["ready"])
    assert.deepEqual(receivedProxy, [9379])

    unsub1()
    assert.equal(src.closed, false)
    src.emitMessage(JSON.stringify({ event: "litert-log", payload: { line: "ignored" } }))
    assert.deepEqual(receivedLogs, ["ready"])

    unsub2()
    assert.equal(src.closed, true)
  })
})
