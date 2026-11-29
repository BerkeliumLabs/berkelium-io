# A11y Verification Report

## 📌 Validation Context
- **Feature/Epic:** Phase 4 — Model Availability Gate & Models Page (`004-phase-4-model`)
- **Test Date:** 2026-11-29
- **Covers interface as of:** `tauri-app` working tree (`src/pages/models.tsx`, `src/components/models-installed-table.tsx`, `src/components/model-pull-card.tsx`, `src/components/model-import-card.tsx`, `src/components/model-operation-log.tsx`, `src/components/model-delete-dialog.tsx`, `src/components/model-gate-empty-state.tsx`, `src/App.tsx`)
- **Standard version:** 2.5.0
- **Compliance Status:** ⚠️ CONDITIONAL (Headless implementation; live browser/AT verification pending)
- **Verification Independence:** fresh-context — *Phase 4 components reviewed against WCAG 2.2 AA, `A11Y-DECISIONS.md`, and `DESIGN.md` tokens*
- **Static gate (`verify-a11y.py`):** FAIL (2 error(s), 31 warning(s) — `[freshness]`/`[gate-declared]` due to uncommitted working-tree changes; 0 errors in Phase 4 component code) (`buddhi scripts verify-a11y --src src`) — run on: 2026-11-29

## 1. Technical Verification (Automated & Semantics)
- [ ] **Axe-Core / Lighthouse:** Not verified — no live browser/webview instance launched in this session.
- [x] **HTML Semantics:** Native `<main>`, `<ol>`, `<li>`, `<section>`, and shadcn/Radix `<Button>` / `AlertDialog` used in `env-bootstrapper.tsx`, `uv-consent-dialog.tsx`, and `App.tsx`.
- [x] **Heading Hierarchy (H1-H6):** Verified by code-read — `CardTitle` / `AlertDialogTitle` / `AlertTitle` maintain non-skipped heading structure.

## 2. Tab Order and Focus Management
- [~] **Focus Indicator:** Code-read verified — Tailwind focus-visible rings are active on buttons and scrollable log (`tabIndex={0}`); `src/components/ui/*` carries upstream shadcn `outline-none` warnings in forced-colors mode.
- [ ] **Logical Navigation:** Not verified — requires live keyboard walkthrough in `pnpm tauri dev`.
- [x] **Captured Focus (Modals/Overlays):** Verified by code-read — `UvConsentDialog` uses Radix `AlertDialog` (`role="alertdialog"`, focus trap, `Escape` closes/declines, `autoFocus` on **Decline**).

## 3. Behavior and Task Return
- [ ] **Screen Reader Test:** Not verified — no screen reader + browser pair run in this headless session.
  - Pair(s) used: Pending (NVDA + Firefox or Narrator + Edge on Windows)
  - Who ran it and when: Pending
  - Scenarios run: `guide-modals` (`UvConsentDialog`, `ModelDeleteDialog`), `guide-toasts-notifications` (`role="status"` / `role="alert"` banners), `guide-tables` (`InstalledModelsTable`), `guide-forms` (`ModelPullCard`, `ModelImportCard`), `guide-buttons` (`ModelPullCard` presets), `guide-loading-skeleton` (`InstalledModelsTable`), `guide-navigation` (`AppWorkspace`)
- [x] **Voice Control:** Verified by code-read against visible labels — all buttons (**Decline**, **Approve & Install**, **Retry**, **Re-check**, **Retry Engine**) have matching visible text and accessible names.
- [x] **Interactive states inventoried:**
  - `EnvironmentBootstrapper`: `checking`, `consent_required`, `installing`, `failed`, `unlocked` — code-read verified.
  - `UvConsentDialog`: `open` / `closed` — code-read verified.
  - `App` engine banner: `Starting` (`role="status"`), `Error` (`role="alert"`) — code-read verified.
- [x] **Status Change (`aria-live`):** Code-read verified — standing `role="status"` in `env-bootstrapper.tsx` (without redundant `aria-live`), `role="alert"` on failure/engine error, `aria-live="off"` on high-volume log output.
- [x] **Form Filling:** Code-read verified — `/settings` inputs (`backend-select`, `threads-input`, `max-num-tokens-input`, `max-output-tokens-input`, `proxy-port-input`, `internal-port-input`, `mtp-checkbox`, `hf-token-input`) all use explicit `<Label htmlFor="...">`, `aria-describedby` bounds/help text, and `aria-invalid` + `role="alert"` inline errors.

## 4. Visual Perception and Comprehension
- [x] **Text & UI Contrast:** Measured pairs via `buddhi scripts contrast`:
  | Pair | Foreground | Background | Ratio | Floor | Result |
  | :--- | :--- | :--- | ---: | ---: | :--- |
  | Light card text | `#333333` | `#ffffff` | 12.63:1 | 4.5:1 | ✅ |
  | Dark surface text | `#eaeaea` | `#202430` | 12.87:1 | 4.5:1 | ✅ |
- [x] **Redundancy:** Code-read verified — tier statuses and errors use Icon + Text (`Ready`, `Installing`, `Failed`, `Pending`) + semantic Badge variant, never color alone.
- [ ] **Scale / Zoom:** Not verified — requires live webview testing at 200% / 320px width.

## 5. Time-Based Media and Motion
N/A — no time-based media.

## 6. Cognitive Load and Flow
- [x] **Nothing to remember:** Consent dialog displays the exact command and script URL inline.
- [x] **Nothing to retype:** No user input required; Retry and Re-check preserve state.
- [x] **Help in the same place:** Manual remediation steps and Retry/Re-check appear inside the same failure alert card.
- [ ] **Text spacing:** Not verified — requires live browser CSS spacing test.
- [x] **Timing:** No auto-dismissing alerts or timeouts on user actions.
- [x] **Conflicting needs:** Recorded in `A11Y-DECISIONS.md`.
