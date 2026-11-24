# Berkelium Roadmap

Berkelium runs Gemma 4 models on edge devices (PCs) through the LiteRT-LM runtime and exposes them as an OpenAI-compatible gateway, plus an admin UI.

## v0.1 — First release (spec: `.buddhi/specs/009-1-release-minimum-fixes/`)

Minimum needed to ship safely and be adoptable:

- Fix the build: add the missing `backend/build.py`
- Docker compose for the full stack (frontend + backend)
- Secure defaults: `REQUIRE_API_AUTH=true`, loopback `HOST`, refuse default secret/password in production
- CORS allowlist
- README with quick start and API examples, `LICENSE`, `CHANGELOG.md`, CI workflow, real `pyproject.toml` description
- Real-model smoke test on Windows, macOS, Linux

## v0.2 — Resource efficiency (core goal)

- Idle unload / TTL for the chat and embedding models
- RAM/VRAM budget check before loading a model, with a clear error or a smaller-model suggestion
- Hardware-aware model recommendation (RAM, GPU, NPU) in the catalog and models page
- Default context length (`max_num_tokens`) derived from model and device
- Run chat and embedding models side by side when memory allows
- Review `max_concurrency` default and add request batching if LiteRT-LM supports it
- Metrics: tokens per second, time to first token, memory use, queue depth

## v0.2 — Gateway features

- Per-key and per-tenant rate limits and token quotas
- `/v1/completions`, `n > 1`, `logprobs`
- Audio input / transcription endpoint (Gemma 4 audio support)
- Provider fallback to remote OpenAI-compatible APIs (the LiteLLM-style part)
- Model aliases and routing rules

## v0.2 — Operations

- Prometheus `/metrics` endpoint
- Separate readiness (`/ready`: model loaded) from liveness (`/health`)
- HTTPS / reverse-proxy guide
- Real database migrations in place of `drizzle-kit push`; backup and restore guide for SQLite and DuckDB data
- Upgrade guide between versions
- Per-request log view in the admin UI

## v0.2 — Product and packaging

- Chat playground in the dashboard to try a model without writing code
- Standalone installers (PyInstaller / desktop bundle) for non-developers
- Frontend unit tests and an end-to-end test (UI → API → model)
- Accessibility audit pass on all dashboard pages (WCAG 2.2 AA), including the full `verify-a11y` run that timed out on Windows

## Later / ideas

- Multi-model hot pool with LRU eviction
- Agent builder: run saved agents through the gateway
- Mobile / Android runtime targets
- Plugin system for tools
- Signed releases and SBOM
