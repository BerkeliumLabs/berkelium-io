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
import type { ModelInfo } from "@/lib/tauri-commands"

interface ModelDeleteDialogProps {
  model: ModelInfo | null
  removing: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: (modelId: string) => void
}

export function ModelDeleteDialog({
  model,
  removing,
  onOpenChange,
  onConfirm,
}: ModelDeleteDialogProps) {
  return (
    <AlertDialog open={Boolean(model)} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove installed model?</AlertDialogTitle>
          <AlertDialogDescription>
            This permanently deletes{" "}
            <code className="font-mono text-xs text-foreground">
              {model?.id}
            </code>
            {model?.size ? (
              <>
                {" "}
                (
                <span className="font-mono text-xs tabular-nums">
                  {model.size}
                </span>
                )
              </>
            ) : null}{" "}
            from your local LiteRT-LM registry. You can pull or import it again
            later.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={removing}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={removing || !model}
            onClick={() => {
              if (model) onConfirm(model.id)
            }}
          >
            {removing ? "Removing..." : "Remove Model"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
