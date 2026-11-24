# AGENTS.md

> Project instructions and conventions for AI coding agents.

## Overview
- **Project**: berkelium-io
- **Type**: Full-stack Web App (Next.js frontend + FastAPI Python backend)
- **Primary Language/Runtime**: TypeScript / Node.js (`pnpm`) + Python >= 3.10 (`uv`)

## Commands
- **Install**: `pnpm setup` (runs `pnpm install && uv venv && uv sync`)
- **Dev**: `pnpm dev` (Next.js + FastAPI), or `uv run -p .venv ./backend/main.py`
- **Build**: `pnpm build` (Next.js + FastAPI)
- **Test**: `uv run pytest backend/tests` (add `-m model` for opt-in real-model tests)
- **Lint & Format**: `pnpm lint` (frontend) and `uv run ruff check backend` (backend)
- **Typecheck**: `npx tsc --noEmit` (frontend) and `uv run mypy backend/app` (backend)

## Engineering Principles & Non-Negotiables
1. **Grounded Changes**: Ground all edits in real file paths and existing codebase conventions.
2. **Evidence-Based Verification**: Always run verification commands through `terminal-runner` and report actual exit codes and stdout/stderr output.
3. **Clean Code & Typings**: Preserve type annotations, docstrings, and existing comments.
4. Log errors properly with clear messages and clear error logs for easy debugging.
5. Log service/application states and information properly and clearly for easy debugging.
