import { useEffect, useState } from "react"
import { listenEvent } from "@/lib/api-client"
import {
  getProxyStatus,
  type ProxyLifecycleState,
  type ProxyStatus,
} from "@/lib/commands"

export type { ProxyLifecycleState, ProxyStatus }

const DEFAULT_PROXY_STATUS: ProxyStatus = {
  state: "Stopped",
  port: 9379,
  error: null,
}

export function getProxyBaseUrl(port = 9379): string {
  return `http://127.0.0.1:${port}/v1`
}

export function useProxyStatus() {
  const [proxyStatus, setProxyStatus] =
    useState<ProxyStatus>(DEFAULT_PROXY_STATUS)

  useEffect(() => {
    let active = true

    void getProxyStatus()
      .then((status) => {
        if (active) setProxyStatus(status)
      })
      .catch(() => {
        // Ignore when backend is unavailable (e.g. Vite-only preview)
      })

    const unlisten = listenEvent<ProxyStatus>("proxy-status", (payload) => {
      if (active) setProxyStatus(payload)
    })

    return () => {
      active = false
      unlisten()
    }
  }, [])

  return {
    proxyStatus,
    proxyBaseUrl: getProxyBaseUrl(proxyStatus.port),
  }
}
