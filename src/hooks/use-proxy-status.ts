import { useEffect, useState } from "react"
import { invoke } from "@tauri-apps/api/core"
import { listen } from "@tauri-apps/api/event"

export type ProxyLifecycleState = "Stopped" | "Running" | "Error"

export interface ProxyStatus {
  state: ProxyLifecycleState
  port: number
  error: string | null
}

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

    void invoke<ProxyStatus>("get_proxy_status")
      .then((status) => {
        if (active) setProxyStatus(status)
      })
      .catch(() => {
        // Ignore outside Tauri runtime (e.g. Vite browser preview)
      })

    const unlistenPromise = listen<ProxyStatus>("proxy-status", (event) => {
      if (active) setProxyStatus(event.payload)
    })

    return () => {
      active = false
      void unlistenPromise.then((unlisten) => unlisten())
    }
  }, [])

  return {
    proxyStatus,
    proxyBaseUrl: getProxyBaseUrl(proxyStatus.port),
  }
}
