# Accessibility Decisions (A11Y-DECISIONS.md)

Compliance Profile: **Standard (AA)** (WCAG 2.2 AA / EN 301 549)

| Pattern | Decision | Rationale |
| --- | --- | --- |
| Dialogs (`src/components/ui/dialog.tsx`) | Built on `@radix-ui/react-dialog` | Provides built-in focus trapping, Escape key dismissal, `aria-modal`, and trigger focus restoration. |
| Role Select (`src/components/users/user-management-client.tsx`) | Native `<select>` with `<FieldLabel htmlFor>` | Native select guarantees keyboard navigation and screen-reader announcements without custom combobox ARIA complexity. |
| Auth & Form Errors (`login-form.tsx`, `user-management-client.tsx`) | `role="alert"` + `aria-live="polite"` + `aria-invalid` | Ensures screen readers announce validation/auth errors immediately without stealing focus. |
| Password Fields | Never block paste | Preserves password-manager compatibility per WCAG SC 3.3.8 (Accessible Authentication). |
