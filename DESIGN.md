---
schema: design-md/1.0
colors:
  light:
    background: "oklch(0.9383 0.0042 236.4993)"
    foreground: "oklch(0.3211 0 0)"
    card: "oklch(1.0000 0 0)"
    card_foreground: "oklch(0.3211 0 0)"
    popover: "oklch(1.0000 0 0)"
    popover_foreground: "oklch(0.3211 0 0)"
    primary: "oklch(0.6397 0.1720 36.4421)"
    primary_foreground: "oklch(1.0000 0 0)"
    secondary: "oklch(0.9670 0.0029 264.5419)"
    secondary_foreground: "oklch(0.4461 0.0263 256.8018)"
    muted: "oklch(0.9846 0.0017 247.8389)"
    muted_foreground: "oklch(0.5510 0.0234 264.3637)"
    accent: "oklch(0.9119 0.0222 243.8174)"
    accent_foreground: "oklch(0.3791 0.1378 265.5222)"
    destructive: "oklch(0.6368 0.2078 25.3313)"
    destructive_foreground: "oklch(1.0000 0 0)"
    border: "oklch(0.9022 0.0052 247.8822)"
    input: "oklch(0.9700 0.0029 264.5420)"
    ring: "oklch(0.6397 0.1720 36.4421)"
    sidebar: "oklch(0.9030 0.0046 258.3257)"
    sidebar_foreground: "oklch(0.3211 0 0)"
    chart_1: "oklch(0.7156 0.0605 248.6845)"
    chart_2: "oklch(0.7875 0.0917 35.9616)"
    chart_3: "oklch(0.5778 0.0759 254.1573)"
    chart_4: "oklch(0.5016 0.0849 259.4902)"
    chart_5: "oklch(0.4241 0.0952 264.0306)"
  dark:
    background: "oklch(0.2598 0.0306 262.6666)"
    foreground: "oklch(0.9219 0 0)"
    card: "oklch(0.3106 0.0301 268.6365)"
    card_foreground: "oklch(0.9219 0 0)"
    popover: "oklch(0.2900 0.0249 268.3986)"
    popover_foreground: "oklch(0.9219 0 0)"
    primary: "oklch(0.6397 0.1720 36.4421)"
    primary_foreground: "oklch(1.0000 0 0)"
    secondary: "oklch(0.3095 0.0266 266.7132)"
    secondary_foreground: "oklch(0.9219 0 0)"
    muted: "oklch(0.3095 0.0266 266.7132)"
    muted_foreground: "oklch(0.7155 0 0)"
    accent: "oklch(0.3380 0.0589 267.5867)"
    accent_foreground: "oklch(0.8823 0.0571 254.1284)"
    destructive: "oklch(0.6368 0.2078 25.3313)"
    destructive_foreground: "oklch(1.0000 0 0)"
    border: "oklch(0.3843 0.0301 269.7337)"
    input: "oklch(0.3843 0.0301 269.7337)"
    ring: "oklch(0.6397 0.1720 36.4421)"
    sidebar: "oklch(0.3100 0.0283 267.7408)"
    sidebar_foreground: "oklch(0.9219 0 0)"
    chart_1: "oklch(0.7156 0.0605 248.6845)"
    chart_2: "oklch(0.7693 0.0876 34.1875)"
    chart_3: "oklch(0.5778 0.0759 254.1573)"
    chart_4: "oklch(0.5016 0.0849 259.4902)"
    chart_5: "oklch(0.4241 0.0952 264.0306)"
typography:
  sans: "Inter, sans-serif"
  serif: "Source Serif 4, serif"
  mono: "JetBrains Mono, monospace"
  body_package: "@fontsource-variable/geist"
spacing:
  base: "0.25rem"
  sidebar_width: "calc(var(--spacing) * 72)"
  header_height: "calc(var(--spacing) * 12)"
rounded:
  radius: "0.75rem"
  sm: "calc(var(--radius) * 0.6)"
  md: "calc(var(--radius) * 0.8)"
  lg: "var(--radius)"
  xl: "calc(var(--radius) * 1.4)"
elevation:
  shadow_sm: "0px 1px 3px 0px hsl(0 0% 0% / 0.10), 0px 1px 2px -1px hsl(0 0% 0% / 0.10)"
  shadow_md: "0px 1px 3px 0px hsl(0 0% 0% / 0.10), 0px 2px 4px -1px hsl(0 0% 0% / 0.10)"
---

# DESIGN.md

## Overview

A crisp, low-resource local AI control plane: restrained neutral surfaces, high-contrast operational telemetry, and quiet precision inspired by native developer workstations. Berkelium IO surfaces LiteRT-LM engine state, model inventory, chat/embeddings workflows, and token analytics without visual clutter or heavy GPU-intensive effects.

Core visual principles:
- **Clarity over ornament**: Data density and scannability come first; avoid decorative gradients, glassmorphism, or continuous animations.
- **Native workstation feel**: Respect system light/dark themes (`ThemeProvider`), crisp 1px borders, and predictable inset-sidebar navigation.
- **Low-overhead rendering**: Prefer static CSS transitions and lightweight SVG charts (`recharts`) over heavy canvas/WebGL effects so the UI never competes with local LLM inference for CPU/GPU resources.

## Colors

All color tokens are defined in `src/index.css` using OKLCH values for perceptual uniformity across light and dark modes:
- **Surfaces**: Cool slate-tinted `--background` and crisp `--card` surfaces create clear hierarchy between the inset sidebar (`--sidebar`) and main workspace (`SidebarInset`).
- **Primary Accent**: Warm amber-orange (`oklch(0.6397 0.1720 36.4421)`) reserved for primary actions, active focus rings (`--ring`), and key status indicators.
- **Semantic & Chart Palette**: Cool steel-blue (`--chart-1`, `--chart-3`–`--chart-5`) paired with warm amber (`--chart-2`) for token throughput, latency, and model usage visualizations.
- **Contrast**: All foreground/background pairs must meet WCAG 2.2 AA contrast (4.5:1 for normal text, 3:1 for large text and UI controls).

## Typography

- **UI & Headings**: `Inter, sans-serif` (`--font-sans`), paired with `@fontsource-variable/geist` for crisp legibility in dense tables and controls.
- **Code, Model IDs, Ports & CLI Output**: `JetBrains Mono, monospace` (`--font-mono`) for `.litertlm` model identifiers, endpoints (`127.0.0.1:9379`), token counts, and CLI logs.
- **Long-form Prose**: Keep readable prose lines constrained to `65ch` max width.

## Layout

- **Shell**: Persistent `SidebarProvider` (`--sidebar-width: 18rem`) with `variant="inset"` and a compact `SiteHeader` (`--header-height: 3rem`).
- **Primary Routes**:
  - `/` (`Dashboard`): Engine status cards, usage chart, and active model/activity table.
  - `/models` (`Models`): Local `.litertlm` registry, pull/import controls, and hardware backend config (`cpu` / `gpu` / `npu`).
  - `/chat` (`Chat`): Streaming conversation UI backed by `litert-lm serve`.
  - `/embeddings` (`Embeddings`): Vector embedding playground and inspection.
  - `/analytics` (`Analytics`): Token usage (`prompt_tokens`, `completion_tokens`), latency, and per-model telemetry.
  - `/logs` (`Logs`): Live-tailed `litert-lm --verbose` and CLI output viewer with filtering, search, auto-scroll, and `.log` export.
  - `/settings` (`Settings`): `litert-lm` CLI installation status, `uv`/Python runtime path, server port, and Hugging Face token settings.
- **Spacing**: `0.25rem` base unit (`--spacing`); responsive `@container/main` container queries for card grids and tables.

## Elevation & Depth

- Rely on subtle `1px` `--border` hairlines and surface value shifts (`--background` vs `--card`) rather than heavy drop shadows.
- Reserve `--shadow-sm` / `--shadow-md` for floating popovers, dropdowns, dialogs, and toast notifications (`sonner`).

## Shapes

- Base `--radius` is `0.75rem` (`12px`), scaling proportionally across `--radius-sm`, `--radius-md`, `--radius-lg`, and `--radius-xl`.
- Maintain consistent corner geometry between nested cards, inputs, and buttons.

## Components

- **Source of Truth**: Use `shadcn/ui` (`radix-nova` style) primitives in `src/components/ui/` imported via `@/components/ui/...`.
- **Interactive States**: Every interactive control (buttons, sidebar links, inputs, tabs, table rows) must preserve visible `:focus-visible` rings (`outline-ring/50`) and full keyboard navigation.
- **Status Feedback**: Surface long-running CLI operations (`litert-lm pull`, CLI installation, server startup) with explicit progress/log views and `sonner` toasts rather than silent spinners.

## Do's and Don'ts

- **Do** use semantic CSS variables (`bg-card`, `text-muted-foreground`, `border-border`) so light and dark themes stay consistent.
- **Do** format model names, ports, token counts, and CLI output in `font-mono` with `tabular-nums`.
- **Don't** hardcode hex/RGB colors or bypass `src/components/ui/` primitives with ad-hoc styled elements.
- **Don't** add continuous background animations or polling loops that waste CPU/GPU cycles needed by local LiteRT-LM inference.
