export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const hasBody = init?.body !== undefined
  const headers: HeadersInit = hasBody
    ? { "Content-Type": "application/json", ...init?.headers }
    : { ...init?.headers }

  const res = await fetch(path, {
    ...init,
    headers,
  })

  if (!res.ok) {
    const raw = (await res.text()).trim()
    let message = raw
    if (raw.startsWith("{")) {
      try {
        const parsed = JSON.parse(raw) as { error?: unknown; message?: unknown }
        if (typeof parsed.error === "string" && parsed.error.trim()) {
          message = parsed.error.trim()
        } else if (typeof parsed.message === "string" && parsed.message.trim()) {
          message = parsed.message.trim()
        }
      } catch {
        // Keep raw text when body is not valid JSON
      }
    }
    throw new Error(message || `HTTP ${res.status} ${res.statusText}`.trim())
  }

  if (res.status === 204 || res.headers.get("content-length") === "0") {
    return undefined as T
  }

  const text = await res.text()
  if (!text.trim()) {
    return undefined as T
  }
  return JSON.parse(text) as T
}

type Listener = (payload: unknown) => void

const listeners = new Map<string, Set<Listener>>()
let source: EventSource | null = null

function closeEventSourceIfIdle() {
  if (listeners.size === 0 && source) {
    source.close()
    source = null
  }
}

function ensureEventSource() {
  if (source && source.readyState !== EventSource.CLOSED) {
    return
  }
  source = new EventSource("/api/events")
  source.onmessage = (msg) => {
    let parsed: { event?: unknown; payload?: unknown }
    try {
      parsed = JSON.parse(msg.data) as { event?: unknown; payload?: unknown }
    } catch {
      return
    }
    if (typeof parsed.event !== "string") {
      return
    }
    const snapshot = [...(listeners.get(parsed.event) ?? [])]
    for (const fn of snapshot) {
      fn(parsed.payload)
    }
  }
  source.onerror = () => {
    if (source && source.readyState === EventSource.CLOSED) {
      source = null
      if (listeners.size > 0) {
        ensureEventSource()
      }
    }
  }
}

export function listenEvent<T>(event: string, cb: (payload: T) => void): () => void {
  ensureEventSource()
  const set = listeners.get(event) ?? new Set<Listener>()
  const wrapped = cb as Listener
  set.add(wrapped)
  listeners.set(event, set)

  return () => {
    const current = listeners.get(event)
    if (!current) return
    current.delete(wrapped)
    if (current.size === 0) {
      listeners.delete(event)
    }
    closeEventSourceIfIdle()
  }
}

export function __resetEventSourceForTest() {
  listeners.clear()
  if (source) {
    source.close()
    source = null
  }
}

const hot = (import.meta as ImportMeta & { hot?: { dispose: (cb: () => void) => void } }).hot
if (hot) {
  hot.dispose(() => {
    __resetEventSourceForTest()
  })
}
