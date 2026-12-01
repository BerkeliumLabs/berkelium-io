# App Features

Berkelium IO organizes local AI engine management into seven focused views.

## Dashboard (`/`)

The Dashboard provides a high-level view of your local runtime:

- Active `litert-lm serve` status and quick start/stop controls
- Resource and token usage summary
- Recent model and API activity

## Models (`/models`)

Manage your local `.litertlm` model registry:

- Pull models from Hugging Face with real-time progress and log streaming
- Import local `.litertlm` files from disk
- Remove models you no longer need
- Inspect and configure hardware backends (`cpu`, `gpu`, `npu`)

## Chat (`/chat`)

An interactive streaming chat interface backed by your local `litert-lm serve` instance, with support for switching between loaded models.

## Embeddings (`/embeddings`)

Generate vector embeddings locally and inspect pairwise cosine similarity across inputs.

## Analytics (`/analytics`)

Track local inference usage captured by the Rust HTTP proxy:

- Prompt, completion, and total token counts
- Request latency and throughput
- Per-model usage breakdown

## Logs (`/logs`)

Live-tailed output from `litert-lm` CLI commands and `litert-lm serve --verbose`, with filtering, search, auto-scroll controls, and `.log` export.

## Settings (`/settings`)

Configure the engine and runtime environment:

- `litert-lm` CLI installation status and upgrade controls
- `uv` / Python `>= 3.10` runtime path detection
- Local server port (`127.0.0.1:9379` by default)
- Default hardware backend, token limits, and speculative decoding (`~/.litert-lm/config.json`)
- Hugging Face token for gated model repositories
