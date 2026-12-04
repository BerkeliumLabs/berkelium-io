# Accessibility Decisions (A11Y-DECISIONS.md)

> Compliance Profile: **Standard (AA)** — WCAG 2.2 AA / EN 301 549.

## `/settings` Page Pattern Choices

1. **Bounded Numeric Range Controls (`max_num_tokens`, `max_output_tokens`, `threads`)**:
   - **Choice**: Pair each `Slider` (`src/components/ui/slider.tsx`) with a synchronized numeric `<Input type="number">` bound to the same state and `aria-describedby` helper text showing the hardware ceiling.
   - **Rationale**: Satisfies WCAG 2.5.7 (Dragging Movements) and A11Y.md precision guidance — users who cannot drag a thumb or who need an exact value can type or step via keyboard.

2. **Backend Selector (`cpu` / `gpu` / `npu`)**:
   - **Choice**: Use shadcn `Select` (`radix-ui` Select) with explicit `<Label>` association and `aria-describedby` explaining why unavailable accelerators are disabled.
   - **Rationale**: Matches `DESIGN.md` `radix-nova` component contract while preserving full keyboard arrow navigation, visible `:focus-visible` rings, and programmatic unavailable announcements.

3. **Live Status & Error Feedback**:
   - **Choice**: Use `role="status"` for passive notices (specs refreshed, settings saved, clamped notice) and `role="alert"` for validation/save errors, never stacking `aria-live` onto `role="status"` or `role="alert"`.
   - **Rationale**: Prevents double-announcement in screen readers (`guide-toasts-notifications.md` §0.1).

4. **Destructive Token Clear Confirmation**:
   - **Choice**: Use `AlertDialog` (`src/components/ui/alert-dialog.tsx`) before clearing a stored Hugging Face token.
   - **Rationale**: Prevents accidental credential loss (SC 3.3.4) with built-in focus trapping, `Escape` dismissal, and focus restoration.

## `/models` Page & Empty-Model Gate Pattern Choices

1. **Installed Models Inventory Table (`src/components/models-installed-table.tsx`)**:
   - **Choice**: Use native `<table>` (`src/components/ui/table.tsx`) with `<TableCaption className="sr-only">`, `<TableHead scope="col">`, `<th scope="row">`, and disambiguated per-row delete labels (`aria-label="Remove model <id>"`).
   - **Rationale**: Preserves native table cell/header navigation for screen readers without making non-interactive cells focusable (`guide-tables.md`).

2. **Destructive Model Removal Focus Restoration (`src/pages/models.tsx`, `src/components/model-delete-dialog.tsx`)**:
   - **Choice**: Use Radix `AlertDialog` (`role="alertdialog"`) showing the exact `model.id` and `size`; after confirmed deletion removes the row and unmounts its trigger button, programmatically move focus to the Installed Models `<h2>` (`tabIndex={-1}`).
   - **Rationale**: Prevents focus from falling back to `<body>` when the deleted row's Remove button is removed from the DOM (`guide-modals.md`).

3. **Curated Quick-Pick Presets (`src/components/model-pull-card.tsx`)**:
   - **Choice**: Group preset buttons in `role="group" aria-label="Recommended model presets"` with `aria-pressed` toggle state that populates the repository input without auto-submitting.
   - **Rationale**: Keeps selection explicit and reversible before triggering a large network download (`SC 3.2.2`).

4. **Streaming Transfer Logs (`src/components/model-operation-log.tsx`)**:
   - **Choice**: Use `aria-live="off"` and `tabIndex={0}` on the monospace `<ScrollArea>` log output while keeping discrete state announcements in a standing `role="status"` region and failures in `role="alert"`.
   - **Rationale**: Prevents high-frequency CLI progress lines from flooding screen readers while keeping logs keyboard-scrollable.

## `/logs` Page Pattern Choices

1. **Virtualized Streaming Log Viewport (`src/components/logs-viewer.tsx`)**:
   - **Choice**: Use `@tanstack/react-virtual` inside a keyboard-focusable (`tabIndex={0}`) `role="log"` container with `aria-live="off"`, visible `:focus-visible` ring (`--ring`), and text severity badges (`DEBUG`, `INFO`, `WARN`, `ERROR`) rather than color-only indicators.
   - **Rationale**: Keeps DOM size bounded at 5,000 buffered entries without flooding screen readers during high-frequency `litert-lm serve --verbose` output, while preserving keyboard scrolling and SC 1.4.1 (Use of Color) compliance.

2. **Auto-Scroll Pause & Jump-to-Latest (`src/components/logs-toolbar.tsx`, `src/components/logs-viewer.tsx`)**:
   - **Choice**: Pair a `Switch` labelled `"Auto-scroll"` (static setting name, never state-flipping) with automatic pause on upward scroll and a **Jump to latest** button using instant scroll (`align: "end"`) without smooth-scroll animation.
   - **Rationale**: Prevents unexpected scroll jumps while reading earlier lines and avoids vestibular motion triggers (`prefers-reduced-motion`).

## `/chat` Page Pattern Choices

1. **Streaming Transcript Live Region (`src/components/chat-message-list.tsx`, `src/pages/chat.tsx`)**:
   - **Choice**: Set `role="log"` and `aria-live="off"` on the scrollable transcript viewport, `aria-busy={isStreaming}` on the active assistant `<article>`, and announce only discrete lifecycle transitions (`"Generating response"`, `"Response ready, N words"`, `"Generation stopped"`, `"Conversation cleared"`) in a standing `sr-only` `role="status"` region (never stacking `aria-live` on `role="status"`).
   - **Rationale**: Prevents screen-reader stutter/flooding on every streamed SSE token while keeping status transitions and errors (`role="alert"`) perceivable (`guide-generative-ui.md` §0–§2).

2. **Generation Parameter Sliders (`temperature`, `max_tokens` in `src/components/chat-parameters-popover.tsx`)**:
   - **Choice**: Pair each Radix `Slider` with a synchronized `<Input type="number">` and `aria-describedby` ceiling helper text (`settings.max_output_tokens`).
   - **Rationale**: Satisfies WCAG 2.5.7 (Dragging Movements) and matches `/settings` precision controls.

3. **Disambiguated Message Actions & Heading Offset (`src/components/chat-message-item.tsx`, `src/components/chat-markdown.tsx`)**:
   - **Choice**: Give each turn a real `<h3>` speaker heading (`You` / `Assistant`) + `<time dateTime={...}>`, offset Markdown headings to `<h4>`–`<h6>`, and use Label-in-Name `aria-label`s (`Copy message N`, `Regenerate response N`, `Copy <lang> snippet`).
   - **Rationale**: Enables heading navigation across turns without colliding with page headings and disambiguates repeated action buttons for screen-reader and voice-control users (SC 2.5.3).

4. **Smart Auto-Scroll & Instant Jump (`src/components/chat-message-list.tsx`)**:
   - **Choice**: Auto-pause auto-scroll when the user scrolls >36px above bottom, show a **Scroll to bottom** button using `behavior: "instant"`, and provide a focus-accessible **Skip to latest response** control that focuses the latest assistant `<h3>` (`tabIndex={-1}`).
   - **Rationale**: Never yanks focus while typing or reading earlier turns (`guide-generative-ui.md` §2.3) and avoids smooth-scroll vestibular triggers.

## `/embeddings` Page Pattern Choices

1. **Mode Switcher (`Pair` / `Batch` in `src/pages/embeddings.tsx`)**:
   - **Choice**: Use Radix `Tabs` (`tablist` / `tab` / `tabpanel`) with `tabIndex={-1}` on `TabsContent`.
   - **Rationale**: Both `Pair` and `Batch` panels open directly with a focusable `<Textarea>`; omitting the panel tab stop prevents a redundant empty outline stop while preserving `←`/`→` tab switching (`guide-tabs-accordion.md` rule 2).

2. **Pairwise Cosine Similarity Matrix (`src/components/embeddings-similarity-matrix.tsx`)**:
   - **Choice**: Render Batch similarity scores in a native `<table>` (`<TableCaption className="sr-only">`, `<TableHead scope="col">`, `<th scope="row">`) with non-focusable numeric cells and subtle token tinting (`bg-primary/5`–`bg-primary/15`) secondary to `text-foreground` numeric text.
   - **Rationale**: Preserves native screen-reader table row/column navigation without cluttering `Tab` order and satisfies SC 1.4.1 (Use of Color) + SC 1.4.3 contrast (`guide-tables.md`).

3. **Batch Row Removal Focus Restoration (`src/components/embeddings-batch-form.tsx`)**:
   - **Choice**: Removing a Batch input row programmatically moves focus via `requestAnimationFrame` to the previous row's `<Textarea>` (or the next row when row 1 is removed).
   - **Rationale**: Prevents focus from dropping to `<body>` when the removed row and its delete button unmount.

4. **Vector Preview Expansion & Lifecycle Announcements (`src/components/embeddings-vector-card.tsx`, `src/pages/embeddings.tsx`)**:
   - **Choice**: Use Radix `Collapsible` (`aria-expanded`, `aria-controls`) with a keyboard-scrollable (`tabIndex={0}`) bounded container (`max-h-60 overflow-y-auto`), a standing `sr-only` `role="status"` region for discrete run transitions, and `role="alert"` for errors without redundant `aria-live`.
   - **Rationale**: Keeps high-dimensional vector inspection keyboard-accessible without flooding screen readers (`guide-toasts-notifications.md` §0.1).

## `/` Dashboard & `/analytics` Page Pattern Choices

1. **Live 2.5s Resource Telemetry (`src/components/dashboard/resource-metrics-cards.tsx`, `src/components/dashboard/resource-history-chart.tsx`)**:
   - **Choice**: Omit `aria-live` from the 2.5s polling cards and chart (`isAnimationActive={false}`), using `role="alert"` only for discrete service/DuckDB error states.
   - **Rationale**: Prevents screen-reader announcement flooding every 2.5 seconds and eliminates continuous chart motion triggers (`prefers-reduced-motion`).

2. **Recharts Visualizations (`src/components/dashboard/resource-history-chart.tsx`, `src/components/analytics/analytics-charts.tsx`)**:
   - **Choice**: Wrap each chart in `<figure aria-labelledby="...">` with an `sr-only` `<figcaption>` summarizing the latest values/totals and percentiles.
   - **Rationale**: Ensures non-visual users receive the quantitative summary without traversing raw SVG nodes.

3. **Request History Table & Pagination (`src/components/analytics/request-history-table.tsx`)**:
   - **Choice**: Render telemetry rows in a native `<table>` (`<TableCaption className="sr-only">`, `<TableHead scope="col">`, `<th scope="row">`) with `role="status"` on the page indicator and `aria-label` on Previous/Next buttons.
   - **Rationale**: Preserves native table cell/header navigation without focusable non-interactive cells (`guide-tables.md`).

## Embedded Web Control Plane Pattern Choices (`001-refactor-tauri-cargo`)

1. **Model File Picker + Manual Path Fallback (`src/components/model-import-card.tsx`)**:
   - **Choice**: Pair the native OS file-picker `<Button type="button">` (`POST /api/dialog/open-file`, `aria-busy={browsing}`) with the bound `<Label htmlFor="model-import-path">` manual `<Input>` (`aria-invalid` + `aria-describedby="model-import-error"`), surfacing dialog unavailability in `<Alert role="alert">` without stacking `aria-live`.
   - **Rationale**: Preserves full keyboard operability and ensures headless/SSH users can always complete model imports when a native OS dialog cannot open.

2. **Browser Blob Log Export (`src/hooks/use-logs.ts`, `src/pages/logs.tsx`)**:
   - **Choice**: Trigger log downloads via an ephemeral non-focusable `<a download tabIndex={-1} aria-hidden="true">` removed immediately after `.click()`, keeping export feedback in `src/pages/logs.tsx`'s standing `role="status"` region and `sonner` toast.
   - **Rationale**: Avoids polluting keyboard focus order while preserving SC 4.1.3 status announcements and remote-browser compatibility.

3. **External Chat Markdown Links (`src/components/chat-markdown.tsx`)**:
   - **Choice**: Keep native `<a href={safeUrl} target="_blank" rel="noopener noreferrer">` with `<span className="sr-only"> (opens in new tab)</span>` and visible `:focus-visible` ring.
   - **Rationale**: Ensures predictable new-tab behavior for screen-reader users (SC 3.2.2 / SC 2.4.4) while preserving middle-click and `noopener,noreferrer` isolation.
