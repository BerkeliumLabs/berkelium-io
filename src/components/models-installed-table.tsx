import type { RefObject } from "react"
import { BoxIcon, RefreshCwIcon, Trash2Icon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { ModelCapability, ModelInfo } from "@/lib/tauri-commands"

interface InstalledModelsTableProps {
  models: ModelInfo[]
  modelsDir: string | null
  loading: boolean
  transferRunning: boolean
  removingId: string | null
  headingRef: RefObject<HTMLHeadingElement | null>
  onRefresh: () => void
  onRequestRemove: (model: ModelInfo) => void
}

function capabilityLabel(cap: ModelCapability): string {
  switch (cap) {
    case "embedding":
      return "Embedding"
    case "multimodal":
      return "Multimodal"
    case "chat":
      return "Chat"
    default:
      return "Unknown"
  }
}

function capabilityVariant(
  cap: ModelCapability
): "default" | "secondary" | "outline" {
  switch (cap) {
    case "embedding":
      return "secondary"
    case "multimodal":
    case "chat":
      return "default"
    default:
      return "outline"
  }
}

export function InstalledModelsTable({
  models,
  modelsDir,
  loading,
  transferRunning,
  removingId,
  headingRef,
  onRefresh,
  onRequestRemove,
}: InstalledModelsTableProps) {
  return (
    <Card>
      <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <CardTitle>
            <h2
              ref={headingRef}
              tabIndex={-1}
              className="text-base font-semibold focus-visible:outline-2 focus-visible:outline-ring"
            >
              Installed Models
            </h2>
          </CardTitle>
          <CardDescription>
            {modelsDir ? (
              <>
                Registry directory:{" "}
                <span className="font-mono text-xs">{modelsDir}</span>
              </>
            ) : (
              "Local LiteRT-LM models registered on this machine."
            )}
          </CardDescription>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCwIcon
            className={`mr-1.5 size-3.5 ${
              loading ? "animate-spin motion-reduce:animate-none" : ""
            }`}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </CardHeader>
      <CardContent>
        {loading && models.length === 0 ? (
          <div className="space-y-2.5" aria-busy="true" aria-label="Loading models">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : models.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center">
            <BoxIcon
              className="mb-2 size-6 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-foreground">
              No local models installed
            </p>
            <p className="mt-1 max-w-md text-xs text-muted-foreground">
              Pull a model from Hugging Face or import a local{" "}
              <code className="font-mono">.litertlm</code> file below to enable
              Chat and Embeddings.
            </p>
          </div>
        ) : (
          <Table>
            <TableCaption className="sr-only">
              Installed LiteRT-LM models
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Model ID</TableHead>
                <TableHead scope="col">Capability</TableHead>
                <TableHead scope="col">Size</TableHead>
                <TableHead scope="col">Modified</TableHead>
                <TableHead scope="col" className="text-right">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {models.map((model) => {
                const isRemoving = removingId === model.id
                return (
                  <TableRow key={model.id}>
                    <th
                      scope="row"
                      className="p-2 text-left align-middle font-mono text-xs font-medium text-foreground"
                    >
                      {model.id}
                    </th>
                    <TableCell>
                      <Badge variant={capabilityVariant(model.capability)}>
                        {capabilityLabel(model.capability)}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                      {model.size ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-xs tabular-nums text-muted-foreground">
                      {model.modified ?? "—"}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        aria-label={`Remove model ${model.id}`}
                        disabled={transferRunning || isRemoving}
                        title={
                          transferRunning
                            ? "Wait for the active transfer to finish before removing models."
                            : undefined
                        }
                        onClick={() => onRequestRemove(model)}
                      >
                        <Trash2Icon
                          className="mr-1.5 size-3.5 text-destructive"
                          aria-hidden="true"
                        />
                        {isRemoving ? "Removing..." : "Remove"}
                      </Button>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
