# Accessibility Decisions (`A11Y-DECISIONS.md`)

- **Standard**: WCAG 2.2 AA (Standard Profile)
- **Analytics Charts & Screen Readers**: Wrapped each Recharts visualization in a labeled `<section aria-label="...">` and paired charts with tabular summaries (`Top Models`, `Model Comparison`, `API Key Breakdown`, `Recent Requests`) so all metrics are accessible to keyboard and screen-reader users.
- **Status Indicators**: Paired success and failure rates/statuses with `CheckCircle2` and `AlertCircle` icons plus explicit text labels (`Success`, `fail`, `OK`, error code) rather than relying on color alone.
- **Navigation**: Sidebar **Dashboard** (`/`) and **Platform → Analytics** sub-links use native `<Link>` elements with `aria-current="page"` and collapsible `<button>` triggers.
