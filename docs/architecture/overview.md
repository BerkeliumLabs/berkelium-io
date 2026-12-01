# System Overview

Berkelium IO is built with **Tauri v2** (Rust Edition 2024) for the native backend and **React 19 + TypeScript + Tailwind CSS v4 + shadcn/ui** for the desktop UI.

## Rust Backend (`src-tauri/`)

All `litert-lm` process execution and system state management lives in Rust rather than the frontend:

- **CLI Lifecycle & Configuration**: Detects `litert-lm` and `uv` / Python `>= 3.10` on the host, installs or upgrades `litert-lm` on demand, and manages `~/.litert-lm/config.json` (hardware backends `cpu`/`gpu`/`npu`, token limits, speculative decoding).
- **Engine Orchestration**: Spawns and supervises `litert-lm` commands (`list`, `pull`, `import`, `rm`, `serve`) as managed child processes with `CREATE_NO_WINDOW` on Windows, streaming progress and logs to the UI and cleaning up child processes on app exit.
- **Local API Proxy & Telemetry**: Sits in front of `litert-lm serve` to expose OpenAI-compatible `/v1/*` endpoints and record `prompt_tokens`, `completion_tokens`, `total_tokens`, latency, and model ID into local analytics storage without relying on fragile log scraping.

## Desktop Frontend (`src/`)

The React frontend communicates with the Rust backend over Tauri commands and events, keeping background polling minimal and resource usage low.

| View | Route | Purpose |
| --- | --- | --- |
| Dashboard | `/` | Server status, usage summary, recent activity |
| Models | `/models` | Pull, import, configure, and remove `.litertlm` models |
| Chat | `/chat` | Streaming local chat against `litert-lm serve` |
| Embeddings | `/embeddings` | Embedding generation and cosine similarity |
| Analytics | `/analytics` | Token consumption, latency, and per-model charts |
| Logs | `/logs` | Live-tailed engine logs with search and export |
| Settings | `/settings` | CLI/Python setup, backend defaults, HF token |
