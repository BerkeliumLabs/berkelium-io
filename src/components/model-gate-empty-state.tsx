import { ArrowRightIcon, BoxIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

interface ModelGateEmptyStateProps {
  title: string
  description: string
  recommendedModelId: string
  onNavigateModels: () => void
}

export function ModelGateEmptyState({
  title,
  description,
  recommendedModelId,
  onNavigateModels,
}: ModelGateEmptyStateProps) {
  return (
    <div className="mx-auto flex w-full max-w-2xl flex-1 items-center justify-center p-4 lg:p-6">
      <Card className="w-full">
        <CardHeader>
          <div className="flex items-center gap-2 text-muted-foreground">
            <BoxIcon className="size-4" aria-hidden="true" />
            <span className="text-xs font-medium uppercase tracking-wider">
              Model Required
            </span>
          </div>
          <CardTitle className="text-lg">{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="rounded-lg border bg-muted/40 px-3 py-2.5 text-sm text-muted-foreground">
            Recommended starting model:{" "}
            <code className="font-mono text-xs text-foreground">
              {recommendedModelId}
            </code>
          </div>
          <div>
            <Button onClick={onNavigateModels}>
              Go to Models
              <ArrowRightIcon className="ml-1.5 size-4" aria-hidden="true" />
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
