import { useState } from "react"
import { KeyRoundIcon, Trash2Icon } from "lucide-react"

import type { TokenStatus } from "@/hooks/use-settings"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"

interface SettingsTokenFieldProps {
  status: TokenStatus
  onSaveToken: (token: string) => Promise<TokenStatus>
  onClearToken: () => Promise<TokenStatus>
}

export function SettingsTokenField({
  status,
  onSaveToken,
  onClearToken,
}: SettingsTokenFieldProps) {
  const [tokenInput, setTokenInput] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tokenInput.trim()) {
      setError("Enter a Hugging Face token before saving.")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSaveToken(tokenInput)
      setTokenInput("")
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Failed to store token."
      )
    } finally {
      setBusy(false)
    }
  }

  const handleClear = async () => {
    setBusy(true)
    setError(null)
    try {
      await onClearToken()
    } catch (err) {
      setError(
        typeof err === "string"
          ? err
          : err instanceof Error
            ? err.message
            : "Failed to clear token."
      )
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Hugging Face Access Token</CardTitle>
        <CardDescription>
          Stored in the OS credential store (never written to{" "}
          <span className="font-mono">settings.json</span>) and passed as{" "}
          <span className="font-mono">HF_TOKEN</span> to{" "}
          <span className="font-mono">litert-lm</span>.
        </CardDescription>
        <CardAction>
          <Badge variant={status.configured ? "secondary" : "outline"}>
            {status.configured
              ? status.session_only
                ? "Configured (Session Only)"
                : "Configured"
              : "Not configured"}
          </Badge>
        </CardAction>
      </CardHeader>

      <CardContent>
        <form
          onSubmit={(e) => void handleSave(e)}
          className="flex flex-col gap-3"
        >
          <div className="flex flex-col gap-2">
            <Label htmlFor="hf-token-input">
              {status.configured ? "Replace Token" : "Personal Access Token"}
            </Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="hf-token-input"
                type="password"
                autoComplete="off"
                placeholder="hf_..."
                value={tokenInput}
                onChange={(e) => setTokenInput(e.target.value)}
                aria-describedby="hf-token-help"
                aria-invalid={Boolean(error)}
                className="flex-1 font-mono"
              />
              <Button type="submit" disabled={busy}>
                <KeyRoundIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                {status.configured ? "Update Token" : "Save Token"}
              </Button>
              {status.configured && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="outline" disabled={busy}>
                      <Trash2Icon
                        className="mr-1.5 size-3.5"
                        aria-hidden="true"
                      />
                      Clear
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        Clear Hugging Face token?
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        This removes the saved token from your credential store.
                        Gated Hugging Face model imports will fail until a new
                        token is added.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction onClick={() => void handleClear()}>
                        Clear Token
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
            <p id="hf-token-help" className="text-xs text-muted-foreground">
              The saved token value is never returned to the interface after
              saving.
            </p>
            {error && (
              <p role="alert" className="text-xs text-destructive">
                {error}
              </p>
            )}
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
