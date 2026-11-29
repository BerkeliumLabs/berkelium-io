# Tauri + React + Typescript

This template should help get you started developing with Tauri, React and Typescript in Vite.

## UI components

This frontend uses shadcn/ui with Tailwind CSS v4. The shadcn configuration is in
`components.json`; generated components live in `src/components/ui` and can be
customized directly in this project.

Add a component with the shadcn CLI:

```sh
pnpm dlx shadcn@latest add button
pnpm dlx shadcn@latest add card dialog
```

Import it using the `@/` alias:

```tsx
import { Button } from "@/components/ui/button"

<Button>Save</Button>
```

To add a block, browse [shadcn/ui blocks](https://ui.shadcn.com/blocks), choose a
block, and pass its registry item URL to the same CLI. For example:

```sh
pnpm dlx shadcn@latest add https://ui.shadcn.com/r/styles/new-york-v4/dashboard-01.json --dry-run
pnpm dlx shadcn@latest add https://ui.shadcn.com/r/styles/new-york-v4/dashboard-01.json
```

Review the preview first: blocks can add several files and dependencies, and may
include paths or framework-specific code that needs adapting for this Vite/Tauri
app. Put the resulting page/component in the appropriate `src` location and
connect it to the app's routing or `App.tsx`. Keep using the `@/components/ui/...`
imports for generated UI primitives.

## Recommended IDE Setup

- [VS Code](https://code.visualstudio.com/) + [Tauri](https://marketplace.visualstudio.com/items?itemName=tauri-apps.tauri-vscode) + [rust-analyzer](https://marketplace.visualstudio.com/items?itemName=rust-lang.rust-analyzer)
