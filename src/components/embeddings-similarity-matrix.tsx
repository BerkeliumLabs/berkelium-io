import { AlertTriangleIcon } from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import type { EmbeddingVectorResult, EmbeddingsMode } from "@/lib/embeddings-api"
import { formatScore } from "@/lib/embeddings-math"

interface EmbeddingsSimilarityMatrixProps {
  mode: EmbeddingsMode
  vectors: EmbeddingVectorResult[]
  matrix: (number | null)[][]
  hasDimensionMismatch: boolean
  hasZeroNorm: boolean
}

function similarityCellClass(value: number | null, isDiagonal: boolean): string {
  if (isDiagonal) return "bg-muted/60 text-muted-foreground"
  if (value === null) return "text-muted-foreground"
  if (value >= 0.75) return "bg-primary/15 text-foreground font-medium"
  if (value >= 0.4) return "bg-primary/5 text-foreground"
  return "text-foreground"
}

export function EmbeddingsSimilarityMatrix({
  mode,
  vectors,
  matrix,
  hasDimensionMismatch,
  hasZeroNorm,
}: EmbeddingsSimilarityMatrixProps) {
  if (vectors.length < 2) {
    return null
  }

  const warningBanner = (hasDimensionMismatch || hasZeroNorm) && (
    <Alert variant="destructive" role="alert">
      <AlertTriangleIcon className="size-4" aria-hidden="true" />
      <AlertTitle>Similarity unavailable for one or more pairs</AlertTitle>
      <AlertDescription>
        {hasDimensionMismatch
          ? "Returned vectors have mismatched dimensions."
          : "One or more vectors have zero L2 norm, so cosine similarity is undefined."}
      </AlertDescription>
    </Alert>
  )

  if (mode === "pair" && vectors.length === 2) {
    const score = matrix[0]?.[1] ?? null
    return (
      <div className="flex flex-col gap-3">
        {warningBanner}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-medium">
              Cosine Similarity (Input A vs. Input B)
            </CardTitle>
            <CardDescription>
              Normalized dot product from -1.0000 (opposite) to 1.0000
              (identical direction).
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-baseline gap-3">
            <span className="font-mono text-3xl font-semibold tracking-tight tabular-nums text-foreground">
              {formatScore(score, 4)}
            </span>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-3">
      {warningBanner}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-sm font-medium">
            Pairwise Cosine Similarity Matrix
          </CardTitle>
          <CardDescription>
            Symmetric {vectors.length}×{vectors.length} cosine similarity
            across submitted batch inputs.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableCaption className="sr-only">
              Pairwise cosine similarity matrix across {vectors.length} batch
              inputs
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="w-20 font-mono text-xs">
                  Input
                </TableHead>
                {vectors.map((v, colIdx) => (
                  <TableHead
                    key={v.index}
                    scope="col"
                    className="text-right font-mono text-xs"
                  >
                    #{colIdx + 1}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {vectors.map((rowVec, rowIdx) => (
                <TableRow key={rowVec.index}>
                  <th
                    scope="row"
                    className="px-2 py-2 text-left font-mono text-xs font-medium text-foreground"
                  >
                    #{rowIdx + 1}
                  </th>
                  {vectors.map((colVec, colIdx) => {
                    const value = matrix[rowIdx]?.[colIdx] ?? null
                    const isDiag = rowIdx === colIdx
                    return (
                      <TableCell
                        key={colVec.index}
                        className={`text-right font-mono text-xs tabular-nums ${similarityCellClass(value, isDiag)}`}
                      >
                        {formatScore(value, 4)}
                      </TableCell>
                    )
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
