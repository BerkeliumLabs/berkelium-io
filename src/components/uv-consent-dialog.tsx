import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"

interface UvConsentDialogProps {
  open: boolean
  onApprove: () => void
  onDecline: () => void
}

const isWindows =
  typeof navigator !== "undefined" &&
  navigator.userAgent.toLowerCase().includes("windows")

const UV_SCRIPT_URL = isWindows
  ? "https://astral.sh/uv/install.ps1"
  : "https://astral.sh/uv/install.sh"

const UV_INSTALL_COMMAND = isWindows
  ? 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://astral.sh/uv/install.ps1 | iex"'
  : 'sh -c "curl -LsSf https://astral.sh/uv/install.sh | sh"'

export function UvConsentDialog({
  open,
  onApprove,
  onDecline,
}: UvConsentDialogProps) {
  return (
    <AlertDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onDecline()
        }
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Install uv from astral.sh?</AlertDialogTitle>
          <AlertDialogDescription>
            Berkelium IO uses <span className="font-mono text-foreground">uv</span>{" "}
            to install an isolated Python 3.10 runtime and the{" "}
            <span className="font-mono text-foreground">litert-lm</span> CLI.
            Running this step executes the official remote installer from{" "}
            <span className="font-mono text-foreground">{UV_SCRIPT_URL}</span>.
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="rounded-md border bg-muted/60 p-3">
          <p className="mb-1.5 text-xs font-medium text-muted-foreground">
            Command to be executed
          </p>
          <pre className="overflow-x-auto whitespace-pre-wrap break-all font-mono text-xs text-foreground">
            {UV_INSTALL_COMMAND}
          </pre>
        </div>

        <AlertDialogFooter>
          <AlertDialogCancel autoFocus onClick={onDecline}>
            Decline
          </AlertDialogCancel>
          <AlertDialogAction onClick={onApprove}>
            Approve &amp; Install
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
