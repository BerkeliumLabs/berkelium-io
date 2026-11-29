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
