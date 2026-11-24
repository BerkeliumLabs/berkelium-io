# Accessibility Decisions (`A11Y-DECISIONS.md`)

- **Standard**: WCAG 2.2 AA (Standard Profile)
- **Analytics Charts & Screen Readers**: Wrapped each Recharts visualization in a labeled `<section aria-label="...">` and paired charts with tabular summaries (`Top Models`, `Model Comparison`, `API Key Breakdown`, `Recent Requests`) so all metrics are accessible to keyboard and screen-reader users.
- **Status Indicators**: Paired success and failure rates/statuses with `CheckCircle2` and `AlertCircle` icons plus explicit text labels (`Success`, `fail`, `OK`, error code) rather than relying on color alone.
- **Navigation**: Sidebar **Dashboard** (`/`) and **Platform → Analytics** sub-links use native `<Link>` elements with `aria-current="page"` and collapsible `<button>` triggers.
- **No-Model Banner**: `NoModelBanner` (`src/components/no-model-banner.tsx`) uses `<div role="region" aria-label="Model availability notice">` (never stacking `role="alert"` + `aria-live`) and persists without auto-dismiss when carrying the `/models` link (SC 2.2.1).
- **Model Downloads & Settings**: `/models` uses `role="progressbar"` with `aria-valuenow`/`aria-valuetext` paired with a standing `role="status"` live region and a `Dialog` confirmation for deletion; `/settings` pairs `<Label htmlFor="hf-token">` with `aria-describedby="hf-token-help"` and allows paste (SC 3.3.8).
