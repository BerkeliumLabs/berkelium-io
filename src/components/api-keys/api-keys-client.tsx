"use client";

import * as React from "react";
import { Check, Copy, KeyRound, Plus, Trash2 } from "lucide-react";
import { useTenant } from "@/components/tenant-provider";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";

export interface ManagedApiKey {
  id: string;
  tenantId: string;
  name: string;
  keyPrefix: string;
  expiresAt: string | null;
  revokedAt: string | null;
  lastUsedAt: string | null;
  createdAt: string;
}

type ExpirationPreset = "never" | "30d" | "90d" | "365d";

function computeExpiresAt(preset: ExpirationPreset): string | null {
  if (preset === "never") return null;
  const days = preset === "30d" ? 30 : preset === "90d" ? 90 : 365;
  const date = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return date.toISOString();
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString();
}

function getKeyStatus(key: ManagedApiKey): "Active" | "Revoked" | "Expired" {
  if (key.revokedAt) return "Revoked";
  if (key.expiresAt && new Date(key.expiresAt).getTime() <= Date.now()) {
    return "Expired";
  }
  return "Active";
}

export function ApiKeysClient() {
  const { activeTenant } = useTenant();
  const [apiKeys, setApiKeys] = React.useState<ManagedApiKey[]>([]);
  const [loadedTenantId, setLoadedTenantId] = React.useState<string | null>(
    null,
  );
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [statusMessage, setStatusMessage] = React.useState<string | null>(null);

  const loading = Boolean(activeTenant && loadedTenantId !== activeTenant.id);

  const [createOpen, setCreateOpen] = React.useState(false);
  const [name, setName] = React.useState("");
  const [expiration, setExpiration] = React.useState<ExpirationPreset>("never");
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  const [createdSecret, setCreatedSecret] = React.useState<string | null>(null);
  const [createdKeyName, setCreatedKeyName] = React.useState<string>("");
  const [copied, setCopied] = React.useState(false);

  const [revokeTarget, setRevokeTarget] = React.useState<ManagedApiKey | null>(
    null,
  );
  const [revoking, setRevoking] = React.useState(false);

  React.useEffect(() => {
    if (!activeTenant) {
      return;
    }
    const tenantId = activeTenant.id;
    let cancelled = false;

    async function loadKeys() {
      try {
        const response = await fetch(`/api/tenants/${tenantId}/api-keys`, {
          cache: "no-store",
        });
        const data = (await response.json()) as {
          apiKeys?: ManagedApiKey[];
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok || !data.apiKeys) {
          setErrorMessage(data.error ?? "Failed to load API keys.");
          setApiKeys([]);
          return;
        }
        setErrorMessage(null);
        setApiKeys(data.apiKeys);
      } catch {
        if (cancelled) return;
        setErrorMessage("Network error while loading API keys.");
        setApiKeys([]);
      } finally {
        if (!cancelled) {
          setLoadedTenantId(tenantId);
        }
      }
    }

    void loadKeys();
    return () => {
      cancelled = true;
    };
  }, [activeTenant]);

  async function handleCreateKey(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeTenant) return;

    setFormError(null);
    setErrorMessage(null);
    setStatusMessage(null);
    setSubmitting(true);

    try {
      const response = await fetch(
        `/api/tenants/${activeTenant.id}/api-keys`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name,
            expiresAt: computeExpiresAt(expiration),
          }),
        },
      );
      const data = (await response.json()) as {
        apiKey?: ManagedApiKey;
        plaintextKey?: string;
        error?: string;
      };
      if (!response.ok || !data.apiKey || !data.plaintextKey) {
        setFormError(data.error ?? "Unable to create API key.");
        return;
      }

      setApiKeys((prev) => [data.apiKey!, ...prev]);
      setCreatedKeyName(data.apiKey.name);
      setCreatedSecret(data.plaintextKey);
      setCopied(false);
      setName("");
      setExpiration("never");
      setCreateOpen(false);
    } catch {
      setFormError("Network error while creating API key.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopySecret() {
    if (!createdSecret) return;
    try {
      await navigator.clipboard.writeText(createdSecret);
      setCopied(true);
      setStatusMessage("API key copied to clipboard.");
    } catch {
      setErrorMessage("Unable to copy to clipboard. Copy the key manually.");
    }
  }

  async function handleRevokeKey() {
    if (!activeTenant || !revokeTarget) return;
    setRevoking(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const response = await fetch(
        `/api/tenants/${activeTenant.id}/api-keys/${revokeTarget.id}`,
        { method: "DELETE" },
      );
      const data = (await response.json()) as {
        revoked?: boolean;
        error?: string;
      };
      if (!response.ok) {
        setErrorMessage(data.error ?? "Unable to revoke API key.");
        return;
      }
      setApiKeys((prev) =>
        prev.map((key) =>
          key.id === revokeTarget.id
            ? { ...key, revokedAt: new Date().toISOString() }
            : key,
        ),
      );
      setStatusMessage(`Revoked API key "${revokeTarget.name}".`);
      setRevokeTarget(null);
    } catch {
      setErrorMessage("Network error while revoking API key.");
    } finally {
      setRevoking(false);
    }
  }

  if (!activeTenant) {
    return (
      <main className="flex flex-1 flex-col gap-4 p-6">
        <h1 className="text-2xl font-semibold tracking-tight">API Keys</h1>
        <p className="text-sm text-muted-foreground">
          No active tenant selected.
        </p>
      </main>
    );
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">API Keys</h1>
          <p className="text-sm text-muted-foreground">
            Manage bearer API keys scoped to{" "}
            <span className="font-medium text-foreground">
              {activeTenant.name}
            </span>
            .
          </p>
        </div>

        <Dialog open={createOpen} onOpenChange={setCreateOpen}>
          <DialogTrigger asChild>
            <Button>
              <Plus className="mr-2 size-4" aria-hidden="true" />
              Create API key
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Create API key</DialogTitle>
              <DialogDescription>
                Generate a new API key for {activeTenant.name}. You will only
                see the full secret once.
              </DialogDescription>
            </DialogHeader>
            <form onSubmit={handleCreateKey}>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="api-key-name">Key name</FieldLabel>
                  <Input
                    id="api-key-name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Production Inference"
                    minLength={1}
                    maxLength={64}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="api-key-expiration">
                    Expiration
                  </FieldLabel>
                  <select
                    id="api-key-expiration"
                    value={expiration}
                    onChange={(e) =>
                      setExpiration(e.target.value as ExpirationPreset)
                    }
                    className="border-input bg-background ring-offset-background focus-visible:ring-ring flex h-9 w-full rounded-md border px-3 py-1 text-sm shadow-xs focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none"
                  >
                    <option value="never">No expiration</option>
                    <option value="30d">30 days</option>
                    <option value="90d">90 days</option>
                    <option value="365d">1 year</option>
                  </select>
                </Field>
              </FieldGroup>

              {formError ? (
                <p
                  role="alert"
                  aria-live="polite"
                  className="mt-3 text-sm text-destructive"
                >
                  {formError}
                </p>
              ) : null}

              <DialogFooter className="mt-6">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCreateOpen(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={submitting}>
                  {submitting ? "Creating..." : "Generate key"}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {statusMessage ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-md border bg-muted/50 px-4 py-2 text-sm text-foreground"
        >
          {statusMessage}
        </div>
      ) : null}

      {errorMessage ? (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-2 text-sm text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <KeyRound className="size-4" aria-hidden="true" />
            Tenant API keys
          </CardTitle>
          <CardDescription>
            Keys authenticate Bearer requests to `/v1/models` and
            `/v1/chat/completions` in the context of {activeTenant.name}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">Loading API keys...</p>
          ) : apiKeys.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              No API keys yet for {activeTenant.name}. Create one to get
              started.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <caption className="sr-only">
                  API keys for {activeTenant.name}
                </caption>
                <thead>
                  <tr className="border-b text-muted-foreground">
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Name
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Key
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Status
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Created
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Expires
                    </th>
                    <th scope="col" className="py-2.5 pr-4 font-medium">
                      Last used
                    </th>
                    <th scope="col" className="py-2.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {apiKeys.map((apiKey) => {
                    const status = getKeyStatus(apiKey);
                    return (
                      <tr key={apiKey.id} className="border-b last:border-b-0">
                        <td className="py-3 pr-4 font-medium">{apiKey.name}</td>
                        <td className="py-3 pr-4 font-mono text-xs text-muted-foreground">
                          {apiKey.keyPrefix}
                        </td>
                        <td className="py-3 pr-4">
                          <span
                            className={
                              status === "Active"
                                ? "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium text-foreground"
                                : "inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium text-muted-foreground"
                            }
                          >
                            {status}
                          </span>
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {formatDate(apiKey.createdAt)}
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {apiKey.expiresAt
                            ? formatDate(apiKey.expiresAt)
                            : "Never"}
                        </td>
                        <td className="py-3 pr-4 text-muted-foreground">
                          {formatDate(apiKey.lastUsedAt)}
                        </td>
                        <td className="py-3 text-right">
                          {status !== "Revoked" ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label={`Revoke API key ${apiKey.name}`}
                              onClick={() => setRevokeTarget(apiKey)}
                            >
                              <Trash2
                                className="size-4 text-destructive"
                                aria-hidden="true"
                              />
                            </Button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog
        open={Boolean(createdSecret)}
        onOpenChange={(open) => {
          if (!open) {
            setCreatedSecret(null);
            setCopied(false);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save your API key</DialogTitle>
            <DialogDescription>
              This is the only time the secret for{" "}
              <span className="font-medium text-foreground">
                {createdKeyName}
              </span>{" "}
              will be shown. Copy and store it securely now.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-2 rounded-md border bg-muted p-3">
            <code className="flex-1 break-all font-mono text-xs">
              {createdSecret}
            </code>
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label="Copy API key to clipboard"
              onClick={handleCopySecret}
            >
              {copied ? (
                <Check className="size-4" aria-hidden="true" />
              ) : (
                <Copy className="size-4" aria-hidden="true" />
              )}
            </Button>
          </div>
          <DialogFooter>
            <Button
              type="button"
              onClick={() => {
                setCreatedSecret(null);
                setCopied(false);
              }}
            >
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(revokeTarget)}
        onOpenChange={(open) => {
          if (!open) setRevokeTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Revoke API key</DialogTitle>
            <DialogDescription>
              Are you sure you want to revoke{" "}
              <span className="font-medium text-foreground">
                {revokeTarget?.name}
              </span>
              ? Any clients using this key will immediately receive 401
              Unauthorized.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setRevokeTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={revoking}
              onClick={handleRevokeKey}
            >
              {revoking ? "Revoking..." : "Revoke key"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
