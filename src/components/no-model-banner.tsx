import Link from "next/link";
import { AlertTriangle } from "lucide-react";

interface NoModelBannerProps {
  canManageModels: boolean;
}

export function NoModelBanner({ canManageModels }: NoModelBannerProps) {
  return (
    <div
      role="region"
      aria-label="Model availability notice"
      className="mx-4 mt-2 flex flex-col gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-foreground sm:flex-row sm:items-center sm:justify-between"
    >
      <div className="flex items-start gap-2.5 sm:items-center">
        <AlertTriangle
          aria-hidden="true"
          className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 sm:mt-0"
        />
        <p>
          {canManageModels
            ? "No LiteRT-LM model is currently downloaded. Download at least one Gemma 4 model to enable inference."
            : "No LiteRT-LM model is currently downloaded. Please contact an administrator to download a model."}
        </p>
      </div>
      {canManageModels ? (
        <Link
          href="/models"
          className="inline-flex shrink-0 items-center justify-center rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          Go to Model Downloads
        </Link>
      ) : null}
    </div>
  );
}
