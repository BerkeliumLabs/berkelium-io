# Berkelium IO

**Berkelium IO** is a lightweight, low-resource CLI and embedded web control plane (`cargo berkelium`) for running AI models locally on personal PCs using Google AI Edge's **LiteRT-LM** engine (`litert-lm` CLI).

Built with **Rust**, **Axum**, **rust-embed**, **React 19**, **TypeScript**, and **shadcn/ui**, Berkelium IO manages the `litert-lm` CLI lifecycle, model downloads, hardware backend configuration, local OpenAI-compatible serving, and usage analytics from a single standalone binary.

## Installation

### Quick Install (`cargo-binstall` — prebuilt binaries, no C++ compiler needed)

```sh
cargo binstall berkelium-io
```

### Install from crates.io (`cargo install`)

```sh
cargo install berkelium-io
```

Pre-built frontend assets (`dist/`) are bundled inside the crate, so **Node.js is not required** to install or run `berkelium-io`.

> **Build-Time Note:** `berkelium-io` compiles embedded DuckDB (`duckdb` with `bundled`) from C++ source during `cargo install`, which typically takes **3–6 minutes** and requires a C++ toolchain. Use `cargo binstall berkelium-io` or download a prebuilt archive from [GitHub Releases](https://github.com/BerkeliumLabs/berkelium-io/releases/latest) to skip compiling from source.

### Usage

```sh
# Launch the Control-Plane server and open the embedded web GUI (default: http://127.0.0.1:4173)
cargo berkelium

# Choose a custom or ephemeral port, or skip opening the browser
cargo berkelium --ui-port 0 --no-open

# Run headless (inference proxy + litert-lm serve without opening a browser)
cargo berkelium serve

# Direct model management CLI commands
cargo berkelium list
cargo berkelium pull litert-community/gemma-4-E2B-it-litert-lm --file gemma-4-E2B-it.litertlm
cargo berkelium rm <model_id>
```

### Verifying GitHub Release Downloads

Every release includes a `SHA256SUMS.txt` file. Verify your download before extracting:

```sh
sha256sum -c SHA256SUMS.txt --ignore-missing
```

## Core Architecture

- **CLI Lifecycle & Installation (Rust)**: Detects `litert-lm` (and `uv` / Python 3.10+) on the host system, installs or upgrades `litert-lm` on demand, and manages `~/.litert-lm/config.json` (hardware backends `cpu`/`gpu`/`npu`, token limits, speculative decoding).
- **Engine Orchestration (Rust)**: Spawns and supervises `litert-lm` commands (`list`, `pull`, `import`, `rm`, `serve`) as managed child processes with clean shutdown on app exit and real-time event streaming to the UI.
- **Local API & Usage Analytics (Rust + DuckDB)**: Proxies the local `litert-lm serve` OpenAI-compatible endpoints (`/v1/models`, `/v1/chat/completions`, `/v1/embeddings`) on a dedicated listener to record token usage, latency, and model activity for both in-app and external client traffic.
- **Embedded Web GUI (React + Tailwind v4 + shadcn/ui)**:
  - `/` **Dashboard**: Overview of active server status, resource/usage summary, and recent activity.
  - `/models`: Browse, pull, import, configure, and remove `.litertlm` models.
  - `/chat`: Interactive local chat against the running `litert-lm` server.
  - `/embeddings`: Local embedding generation and inspection.
  - `/analytics`: Token consumption, latency, and per-model usage charts.
  - `/settings`: CLI installation status, `uv`/Python environment, hardware backend defaults, and Hugging Face token configuration.

## Prerequisites

- **Node.js** & **pnpm** (development only; not required for `cargo install`)
- **Rust** toolchain (`rustup`, `cargo`) + C++ build tools (for bundled DuckDB)
- **LiteRT-LM CLI** (`litert-lm`, requires Python >= 3.10 or `uv`; Berkelium IO is designed to manage this installation automatically)

## Development

### Repository Layout

- `Cargo.toml` / `rust/` — Rust CLI (`cargo-berkelium`), Control-Plane HTTP/SSE server (`rust/server.rs`), `EventBus` (`rust/events.rs`), OpenAI-compatible inference proxy (`rust/proxy.rs`), DuckDB analytics (`rust/analytics.rs`), and `litert-lm` process orchestration.
- `src/` — React 19 + TypeScript + Tailwind CSS v4 frontend (`src/lib/api-client.ts` + `src/lib/commands.ts`).
- `dist/` — Production Vite bundle embedded into the Rust binary via `rust-embed` (gitignored for normal commits, included in crate packaging).

### Two-Terminal Dev Workflow

Run the Rust backend and Vite HMR dev server side-by-side:

```sh
# Install frontend dependencies (first time)
pnpm install

# Terminal 1: Start the Rust Control-Plane server on :4173 without opening a browser
cargo run -- berkelium --no-open

# Terminal 2: Start Vite HMR on :1420 (proxies /api/* and /api/events SSE to :4173)
pnpm dev
```

Open `http://localhost:1420` in your browser. The Control-Plane server (`127.0.0.1:4173`) runs on a separate listener from the inference proxy (`proxy_port`, default `9379`), so changing `proxy_port` or restarting the proxy in Settings never drops the UI or SSE connection.

### Building, Testing & Local Install

```sh
# Frontend typecheck, unit tests, and production bundle (updates dist/ for rust-embed)
npx tsc --noEmit
pnpm test
pnpm build

# Rust check and tests (use --release when benchmarking the 100k-row DuckDB query test)
cargo check
cargo test
cargo test --release

# Install locally as `cargo berkelium`
cargo install --path .
```

### Packaging for crates.io

`dist/` is gitignored during development but packed into the `.crate` archive via `include` in `Cargo.toml`. Always build the frontend before packaging or publishing:

```sh
pnpm install --frozen-lockfile
pnpm build
cargo package --list --allow-dirty
cargo publish --allow-dirty
```

## UI Components

This frontend uses `shadcn/ui` (`radix-nova` style) with Tailwind CSS v4. Configuration lives in `components.json`, tokens in `src/index.css`, and generated primitives in `src/components/ui/`.

```sh
pnpm dlx shadcn@latest add button card dialog
```

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for the planned initial release (`0.1.0`) and upcoming release notes.

## License

Licensed under the [MIT License](LICENSE) — Copyright (c) 2026 Berkelium Labs.
