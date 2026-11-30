# Berkelium IO

**Berkelium IO** is a lightweight, low-resource desktop control plane for running AI models locally on personal PCs using Google AI Edge's **LiteRT-LM** engine (`litert-lm` CLI).

Built with **Tauri v2**, **Rust**, **React 19**, **TypeScript**, and **shadcn/ui**, Berkelium IO manages the `litert-lm` CLI lifecycle, model downloads, hardware backend configuration, local OpenAI-compatible serving, and usage analytics from a single native desktop app.

## Core Architecture

- **CLI Lifecycle & Installation (Rust)**: Detects `litert-lm` (and `uv` / Python 3.10+) on the host system, installs or upgrades `litert-lm` on demand, and manages `~/.litert-lm/config.json` (hardware backends `cpu`/`gpu`/`npu`, token limits, speculative decoding).
- **Engine Orchestration (Rust)**: Spawns and supervises `litert-lm` commands (`list`, `pull`, `import`, `rm`, `serve`) as managed child processes with clean shutdown on app exit and real-time event streaming to the UI.
- **Local API & Usage Analytics (Rust + SQLite)**: Optionally proxies the local `litert-lm serve` OpenAI-compatible endpoints (`/v1/models`, `/v1/chat/completions`, `/v1/embeddings`) through Tauri to record token usage, latency, and model activity for both in-app and external client traffic.
- **Desktop GUI (React + Tailwind v4 + shadcn/ui)**:
  - `/` **Dashboard**: Overview of active server status, resource/usage summary, and recent activity.
  - `/models`: Browse, pull, import, configure, and remove `.litertlm` models.
  - `/chat`: Interactive local chat against the running `litert-lm` server.
  - `/embeddings`: Local embedding generation and inspection.
  - `/analytics`: Token consumption, latency, and per-model usage charts.
  - `/settings`: CLI installation status, `uv`/Python environment, hardware backend defaults, and Hugging Face token configuration.

## Prerequisites

- **Node.js** & **pnpm**
- **Rust** toolchain (`rustup`, `cargo`) + Tauri v2 system prerequisites
- **LiteRT-LM CLI** (`litert-lm`, requires Python >= 3.10 or `uv`; Berkelium IO is designed to manage this installation automatically)

## Development

```sh
# Install frontend dependencies
pnpm install

# Run frontend only (Vite dev server)
pnpm dev

# Run full Tauri desktop app in development
pnpm tauri dev

# Typecheck & build frontend
pnpm build

# Build production desktop bundle
pnpm tauri build
```

## UI Components

This frontend uses `shadcn/ui` (`radix-nova` style) with Tailwind CSS v4. Configuration lives in `components.json`, tokens in `src/index.css`, and generated primitives in `src/components/ui/`.

```sh
pnpm dlx shadcn@latest add button card dialog
```
