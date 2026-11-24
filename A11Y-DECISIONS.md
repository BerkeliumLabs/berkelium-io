# Accessibility Decisions (A11Y-DECISIONS.md)

Compliance Profile: **Standard (AA)** (WCAG 2.2 AA / EN 301 549)

| Pattern | Decision | Rationale |
| --- | --- | --- |
| Dialogs (`src/components/ui/dialog.tsx`) | Built on `@radix-ui/react-dialog` | Provides built-in focus trapping, Escape key dismissal, `aria-modal`, and trigger focus restoration. |
| Role Select (`src/components/users/user-management-client.tsx`) | Native `<select>` with `<FieldLabel htmlFor>` | Native select guarantees keyboard navigation and screen-reader announcements without custom combobox ARIA complexity. |
| Auth & Form Errors (`login-form.tsx`, `user-management-client.tsx`) | `role="alert"` + `aria-live="polite"` + `aria-invalid` | Ensures screen readers announce validation/auth errors immediately without stealing focus. |
| Password Fields | Never block paste | Preserves password-manager compatibility per WCAG SC 3.3.8 (Accessible Authentication). |
| Tenant Switcher (`src/components/team-switcher.tsx`) | `@radix-ui/react-dropdown-menu` + `aria-live="polite"` status in `TenantProvider` | Provides keyboard arrow-key navigation, Escape dismissal, and screen-reader confirmation of active tenant switches. |
| API Keys & Tenants Tables (`api-keys-client.tsx`, `tenant-management-client.tsx`) | Native `<table>` with `<caption>` and `<th scope="col">` | Guarantees row/column screen-reader navigation and standard Tab order across action buttons. |
| One-Time API Key Secret Dialog (`api-keys-client.tsx`) | `@radix-ui/react-dialog` + `aria-live="polite"` copy confirmation | Traps focus in the secret dialog and announces clipboard copy without moving focus. |
