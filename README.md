# Berkelium

Run **Gemma 4** models efficiently on edge devices (Windows, macOS, Linux PCs) using the **LiteRT-LM** runtime, exposed through an OpenAI-compatible AI gateway and Next.js admin dashboard.

---

## Features

- **OpenAI-compatible API**: `/v1/chat/completions` (streaming, tool calling, structured JSON output, reasoning, images & video), `/v1/embeddings`, and `/v1/models`.
- **LiteRT-LM engine**: Auto GPU/CPU backend selection, MTP speculative decoding, background model loading, lazy model swap, and bounded concurrency/queueing.
- **Model management**: Curated Gemma 4 catalog (`gemma-4-e2b-it`, `gemma-4-e4b-it`, `embeddinggemma-2-740m`), Hugging Face download with optional `HF_TOKEN`, and delete.
- **Admin UI & multi-tenancy**: BetterAuth login, RBAC (`superadmin`, `admin`, `developer`), tenants, scoped API keys (`sk_...`), DuckDB usage analytics, and a visual agent builder.

---

## Hardware & OS Requirements

- **OS**: Windows 10/11, macOS (Apple Silicon recommended), or Linux (`x86_64` / `arm64`).
- **Runtimes**: Node.js 20+, `pnpm` 10+, Python >= 3.10, and [`uv`](https://docs.astral.sh/uv/).
- **Memory**:
  - **Gemma 4 E2B** (`gemma-4-e2b-it`): 8 GB+ system RAM (16 GB recommended for GPU/multimodal).
  - **Gemma 4 E4B** (`gemma-4-e4b-it`): 16 GB+ system RAM.
  - **EmbeddingGemma 2 740M** (`embeddinggemma-2-740m`): 4 GB+ system RAM.

---

## Quick Start (Local)

1. **Install dependencies**:

   ```bash
   pnpm setup
   ```

2. **Configure environment**:

   ```bash
   cp .env.example .env
   ```

   Edit `.env` and set a random `BETTER_AUTH_SECRET` (32+ chars) and `SUPER_ADMIN_PASSWORD`.

3. **Initialize the database and start**:

   ```bash
   pnpm exec drizzle-kit push
   pnpm dev
   ```

   - **Dashboard**: [http://localhost:3000](http://localhost:3000) (sign in with your `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`).
   - **Inference API**: [http://127.0.0.1:8742](http://127.0.0.1:8742) (`/health` is unauthenticated; `/v1/*` requires an API key or JWT by default).

---

## Downloading a Model & Making Your First Call

1. Sign in to [http://localhost:3000](http://localhost:3000), open **Models** (`/models`), and download **Gemma 4 E2B Instruct** (set your Hugging Face token in **Settings** (`/settings`) if the repo requires acceptance).
2. Create an API key in **API Keys** (`/api-keys`).
3. Call the OpenAI-compatible endpoint:

### `curl`

```bash
curl http://127.0.0.1:8742/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "gemma-4-e2b-it",
    "messages": [{"role": "user", "content": "Explain edge inference in two sentences."}]
  }'
```

### OpenAI Python SDK

```python
from openai import OpenAI

client = OpenAI(
    base_url="http://127.0.0.1:8742/v1",
    api_key="YOUR_API_KEY",
)

resp = client.chat.completions.create(
    model="gemma-4-e2b-it",
    messages=[{"role": "user", "content": "Hello from LiteRT-LM!"}],
)
print(resp.choices[0].message.content)
```

---

## Docker Compose (Full Stack)

Run both the Next.js frontend and FastAPI backend in one command:

```bash
cp .env.example .env
# Set strong BETTER_AUTH_SECRET and SUPER_ADMIN_PASSWORD in .env
docker compose up --build
```

Models, LiteRT cache, and SQLite/DuckDB data persist in `./backend/static/` and `./data/`. For GPU passthrough, combine with `docker-compose.gpu.yml`.

---

## Authentication & Security

- **API Auth (`REQUIRE_API_AUTH`)**: Defaults to `true`. All `/v1/chat/completions`, `/v1/embeddings`, and `/v1/models` endpoints require a `Bearer` API key (`sk_...`) or BetterAuth JWT. Set `REQUIRE_API_AUTH=false` only for trusted localhost-only testing.
- **Production Guard (`APP_ENV=production`)**: Startup fails fast in both Python and Next.js if `BETTER_AUTH_SECRET` or `SUPER_ADMIN_PASSWORD` is unset or still using shipped defaults.
- **CORS (`CORS_ALLOW_ORIGINS`)**: Empty (disabled) by default. Pass a JSON list or comma-separated origins (e.g. `CORS_ALLOW_ORIGINS='["http://localhost:3000"]'`). Wildcard `*` with credentials is rejected at startup.

---

## Environment Variables

| Variable | Default | Description |
| --- | --- | --- |
| `HOST` | `127.0.0.1` (`.env.example`) | Bind host (`0.0.0.0` in Docker) |
| `PORT` | `8742` | FastAPI listen port |
| `APP_ENV` | `development` | `development` or `production` (enforces non-default secrets) |
| `REQUIRE_API_AUTH` | `true` | Require Bearer token on `/v1/*` inference routes |
| `CORS_ALLOW_ORIGINS` | `[]` | Allowed browser origins for CORS |
| `LITERT_BACKEND` | `auto` | `auto`, `gpu`, or `cpu` |
| `LITERT_MTP` | `auto` | Speculative decoding (`auto`, `on`, `off`) |
| `MAX_CONCURRENCY` | `1` | Max concurrent inference requests |
| `MAX_QUEUE` | `8` | Max queued requests before `429 rate_limit_exceeded` |
| `MINIMUM_INSTALLATION_MODE` | `true` | `true` uses local SQLite (`./data/berkelium.db`); `false` uses PostgreSQL (`DATABASE_URL`) |
| `BETTER_AUTH_SECRET` | *(dev fallback)* | 32+ char secret for session & JWT signing (**required in production**) |
| `SUPER_ADMIN_EMAIL` | `admin@berkelium.local` | Seeded superadmin email |
| `SUPER_ADMIN_PASSWORD` | *(dev fallback)* | Seeded superadmin password (**required in production**) |
| `HF_TOKEN` | — | Optional Hugging Face token for gated model downloads |

---

## Development Commands

- **Build**: `pnpm build`
- **Backend Tests**: `uv run pytest backend/tests` (add `-m model` for opt-in real-model tests)
- **Lint**: `pnpm lint` and `uv run ruff check backend`
- **Typecheck**: `npx tsc --noEmit` and `uv run mypy backend/app`

---

## Roadmap

See [ROADMAP.md](./ROADMAP.md) for v0.2 plans (idle model unload, RAM/VRAM budget checks, hardware-aware recommendations, per-key rate limits, `/metrics`, and chat playground).
