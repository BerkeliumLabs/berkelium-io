# Changelog

All notable changes to Berkelium are documented in this file.

## [0.1.0] - 2026-11-24

### Added
- OpenAI-compatible inference gateway (`/v1/chat/completions`, `/v1/embeddings`, `/v1/models`) powered by LiteRT-LM for Gemma 4 (`gemma-4-e2b-it`, `gemma-4-e4b-it`, `embeddinggemma-2-740m`).
- Streaming, tool calling, structured JSON output, reasoning, and multimodal (image/video) support.
- Next.js admin dashboard with BetterAuth, multi-tenant RBAC, scoped API keys, DuckDB analytics, model downloads, and visual agent builder.
- `backend/build.py` validation script for `pnpm build`.
- Full-stack Docker Compose setup (`docker/frontend.Dockerfile` + `Dockerfile`).
- Startup security checks (`APP_ENV=production` rejects default `BETTER_AUTH_SECRET` and `SUPER_ADMIN_PASSWORD`).
- Configurable `CORS_ALLOW_ORIGINS` allowlist (rejects `*` with credentials).
- GitHub Actions CI workflow (`.github/workflows/ci.yml`), `ROADMAP.md`, and `docs/release-checklist.md`.

### Changed (Breaking)
- **`REQUIRE_API_AUTH` now defaults to `true`**: `/v1/chat/completions`, `/v1/embeddings`, and `/v1/models` reject unauthenticated requests with `401`. Set `REQUIRE_API_AUTH=false` for trusted localhost-only testing.
- `.env.example` now defaults `HOST` to `127.0.0.1` instead of `0.0.0.0`.
