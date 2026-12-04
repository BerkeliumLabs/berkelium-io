# AGENTS.md

> Project instructions and conventions for AI coding agents.

## Overview
- **Project**: berkelium-io
- **Type**: Standalone Rust CLI (`cargo-berkelium`) + Embedded Web Control Plane for Google AI Edge LiteRT-LM
- **Primary Language/Runtime**: TypeScript / React 19 (Vite + Tailwind CSS v4 + shadcn/ui) frontend embedded via `rust-embed`; Rust (Edition 2024, Tokio, Axum) backend orchestrating the `litert-lm` CLI (`uv` / Python >= 3.11).

## Commands
- **Install (Frontend)**: `pnpm install`
- **Dev (Two-terminal)**: `cargo run -- berkelium --no-open` (Control-Plane on `:4173`) + `pnpm dev` (Vite HMR on `:1420` proxying `/api/*`)
- **Build (Frontend)**: `pnpm build` (`tsc && vite build` -> `dist/`)
- **Test (Frontend)**: `pnpm test` (`node --test src/lib/__tests__/*.test.ts`)
- **Typecheck (Frontend)**: `npx tsc --noEmit`
- **Check (Rust)**: `cargo check`
- **Test (Rust)**: `cargo test`
- **Install (CLI)**: `cargo install --path .` (run via `cargo berkelium`)

- **Knowledge Base & Code Graph**: Consult `.buddhi/docs/` (OKF concept documentation) and use Buddhi MCP tools (`buddhi_search`, `buddhi_read`) before grepping raw source files.
- **Spec-Driven Development (SDD)**: Features follow the SDD lifecycle:
  1. `/specify` — create feature branch and refine `spec.md` (use `/explore-unknowns` and `/auto-research` for pre-spec discovery)
  2. `/spec-plan` — synthesize technical architecture into `plan.md`
  3. `/spec-tasks` — break down tasks by user story in `tasks.md`
  4. `/implement` — execute tasks story by story (run `/refactor-clean` checkpoints and log unprompted calls in `choices.md`)
  5. `/verify` — prove working behavior with real test evidence and visual verification gates (`/compare-screenshots`, `/screenshot-critique`)
  6. `/close-spec` — archive shipped spec to `.buddhi/specs/done/<branch>/` as a durable rationale record
- **Codebase Q&A**: Use `/ask <query>` to ask questions about architecture, components, and symbol relationships using the code graph.
- **Lightweight Planning**: Use `/quick-plan` for quick, non-SDD changes.

## Architecture & Domain Conventions
1. **CLI Orchestration in Rust**: All `litert-lm` process execution (`install`, `list`, `pull`, `import`, `rm`, `serve`) belongs in `rust/` (`litert.rs`, `models.rs`, `prereqs.rs`, `main.rs`) and managed `Arc<AppState>`—never invoke shell processes directly from React. Always clean up child processes (e.g., `litert-lm serve`) on app exit (`Ctrl+C`/`SIGTERM`) and suppress console window popups on Windows (`CREATE_NO_WINDOW`).
2. **Analytics via Proxy**: Usage telemetry (`prompt_tokens`, `completion_tokens`, `total_tokens`, latency, model ID) should be captured by the Rust HTTP client/proxy sitting in front of `litert-lm serve` (OpenAI-compatible `/v1/*` endpoints) rather than fragile `--verbose` log scraping.
3. **Design System Compliance**: Adhere to `DESIGN.md` and `src/index.css` semantic tokens (`radix-nova` shadcn/ui style). Keep resource usage low—avoid heavy background polling or bloated frontend state.

## Engineering Principles & Non-Negotiables
1. **Grounded Changes**: Ground all edits in real file paths and existing codebase conventions.
2. **Evidence-Based Verification**: Always run verification commands through `terminal-runner` and report actual exit codes and stdout/stderr output.
3. **Clean Code & Typings**: Preserve type annotations, docstrings, and existing comments.
