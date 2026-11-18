# Berkelium

Full-stack AI Agent Builder & Inference Platform (Next.js frontend + FastAPI LiteRT-LM backend).

## Getting Started

Install dependencies:

```bash
pnpm setup
```

Copy `.env.example` to `.env` and configure your environment variables (see [Authentication & Database Configuration](#authentication--database-configuration) below).

Push the database schema and start the development servers:

```bash
pnpm exec drizzle-kit push
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser. All dashboard routes are protected; unauthenticated requests redirect to `/login` and return to your requested page after sign-in.

---

## Authentication & Database Configuration

Berkelium uses **BetterAuth** (email/password primary authentication + JWT/JWKS for FastAPI) backed by **Drizzle ORM**.

### 1. Super Admin Seeding & Auth Variables

On first startup (when no `superadmin` exists in the database), Berkelium automatically seeds a single `superadmin` account. Configure it via `.env`:

| Variable | Required | Default | Description |
| --- | --- | --- | --- |
| `BETTER_AUTH_SECRET` | Yes (prod) | Dev fallback | 32+ char random secret used to sign BetterAuth sessions |
| `BETTER_AUTH_URL` | No | `http://localhost:3000` | Base URL for BetterAuth & JWT `iss` claim |
| `NEXT_PUBLIC_BETTER_AUTH_URL` | No | `http://localhost:3000` | Client-side BetterAuth base URL |
| `SUPER_ADMIN_EMAIL` | No | `admin@berkelium.local` | Email for the seeded `superadmin` account |
| `SUPER_ADMIN_PASSWORD` | No | `ChangeMe123!` | Initial password for the seeded `superadmin` account |
| `SUPER_ADMIN_NAME` | No | `Super Admin` | Display name for the seeded `superadmin` account |

> **Note**: Only one `superadmin` account can exist. `superadmin` can add/delete `admin` and `developer` users in **Users** (`/users`), while `admin` can add/delete `developer` users only.

### 2. Database Setup (`MINIMUM_INSTALLATION_MODE`)

Database selection is controlled by `MINIMUM_INSTALLATION_MODE` (shared across authentication and application data):

- **Minimum Mode (Default — `MINIMUM_INSTALLATION_MODE=true`)**:
  Uses local **SQLite** via Drizzle ORM with zero external database setup.
  ```env
  MINIMUM_INSTALLATION_MODE=true
  DATABASE_SQLITE_PATH=./data/berkelium.db
  ```
- **PostgreSQL Mode (`MINIMUM_INSTALLATION_MODE=false`)**:
  Switches Drizzle ORM to **PostgreSQL**. Provide either `DATABASE_URL` or the individual `POSTGRES_*` variables:
  ```env
  MINIMUM_INSTALLATION_MODE=false
  DATABASE_URL=postgresql://postgres:postgres@localhost:5432/berkelium
  # Or specify individual connection fields:
  # POSTGRES_HOST=localhost
  # POSTGRES_PORT=5432
  # POSTGRES_USER=postgres
  # POSTGRES_PASSWORD=postgres
  # POSTGRES_DB=berkelium
  ```

After changing `MINIMUM_INSTALLATION_MODE` or updating the schema, push the schema to the active database:

```bash
pnpm exec drizzle-kit push
```

---

## Common Commands

- **Dev (Next.js + FastAPI)**: `pnpm dev`
- **Build**: `pnpm build`
- **Backend Tests**: `uv run pytest backend/tests`
- **Lint**: `pnpm lint` and `uv run ruff check backend`
- **Typecheck**: `npx tsc --noEmit` and `uv run mypy backend/app`
