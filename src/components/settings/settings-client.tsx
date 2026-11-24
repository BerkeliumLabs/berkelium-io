"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, KeyRound, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface SettingsStatus {
  hf_token_configured: boolean;
  hf_token_hint: string | null;
}

export function SettingsClient() {
  const [status, setStatus] = React.useState<SettingsStatus | null>(null);
  const [tokenInput, setTokenInput] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await fetch("/api/settings", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(data?.error ?? "Failed to load settings.");
        }
        setStatus(data as SettingsStatus);
      } catch (err) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load settings.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    return () => {
      active = false;
    };
  }, []);

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    const trimmed = tokenInput.trim();
    if (!trimmed) {
      setError("Please enter a HuggingFace access token before saving.");
      return;
    }
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hf_token: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? "Failed to save HuggingFace token.");
      }
      setStatus(data as SettingsStatus);
      setTokenInput("");
      setFeedback("Global HF_TOKEN saved.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to save HuggingFace token.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleClear() {
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await fetch("/api/settings", { method: "DELETE" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error ?? "Failed to clear HuggingFace token.");
      }
      setStatus(data as SettingsStatus);
      setTokenInput("");
      setFeedback("Global HF_TOKEN cleared.");
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to clear HuggingFace token.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Global Settings
        </h1>
        <p className="text-sm text-muted-foreground">
          Configure platform-wide credentials used by the inference backend.
        </p>
      </div>

      <Card className="max-w-2xl">
        <form onSubmit={(e) => void handleSave(e)}>
          <CardHeader>
            <div className="flex items-start justify-between gap-2">
              <div>
                <CardTitle className="flex items-center gap-2 text-lg">
                  <KeyRound aria-hidden="true" className="h-4 w-4" />
                  <span>HuggingFace Access Token (HF_TOKEN)</span>
                </CardTitle>
                <CardDescription className="mt-1">
                  Used when downloading gated Gemma 4 LiteRT-LM weights from
                  HuggingFace Hub.
                </CardDescription>
              </div>
              {!loading && status ? (
                <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium">
                  {status.hf_token_configured ? (
                    <>
                      <CheckCircle2
                        aria-hidden="true"
                        className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                      />
                      <span>
                        Configured
                        {status.hf_token_hint
                          ? ` (${status.hf_token_hint})`
                          : ""}
                      </span>
                    </>
                  ) : (
                    <span>Not Configured</span>
                  )}
                </span>
              ) : null}
            </div>
          </CardHeader>

          <CardContent className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="hf-token">New HuggingFace Token</Label>
              <Input
                id="hf-token"
                name="hf_token"
                type="password"
                autoComplete="off"
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                aria-describedby="hf-token-help"
                disabled={saving || loading}
              />
              <p id="hf-token-help" className="text-xs text-muted-foreground">
                Stored server-side only and never returned in plaintext. Leave
                blank if using an environment-level HF_TOKEN.
              </p>
            </div>

            {error ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
              >
                <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            ) : null}

            {feedback ? (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
              >
                <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0" />
                <span>{feedback}</span>
              </div>
            ) : null}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t pt-4">
            <Button
              type="button"
              variant="outline"
              disabled={
                saving || loading || !status?.hf_token_configured
              }
              onClick={() => void handleClear()}
            >
              <Trash2 aria-hidden="true" className="mr-1.5 h-4 w-4" />
              Clear Token
            </Button>
            <Button type="submit" disabled={saving || loading}>
              {saving ? "Saving..." : "Save Token"}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </main>
  );
}
