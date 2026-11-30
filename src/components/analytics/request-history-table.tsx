import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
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
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import {
  formatCompactNumber,
  formatLatencyMs,
  formatTimestampCompact,
} from "@/lib/analytics-utils"
import type { RequestTelemetry } from "@/lib/tauri-commands"

interface RequestHistoryTableProps {
  rows: RequestTelemetry[]
  totalRows: number
  page: number
  pageSize: number
  loading: boolean
  onPageChange: (page: number) => void
}

export function RequestHistoryTable({
  rows,
  totalRows,
  page,
  pageSize,
  loading,
  onPageChange,
}: RequestHistoryTableProps) {
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize))

  return (
    <Card className="shadow-xs">
      <CardHeader>
        <CardTitle>Request History</CardTitle>
        <CardDescription>
          Paginated proxy requests recorded in DuckDB ({totalRows} total)
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="overflow-x-auto rounded-md border">
          <Table>
            <TableCaption className="sr-only">
              Proxy request telemetry history showing timestamp, endpoint,
              model, status code, latency, TTFT, tokens, streaming mode, and
              error details.
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Time</TableHead>
                <TableHead scope="col">Endpoint</TableHead>
                <TableHead scope="col">Model</TableHead>
                <TableHead scope="col">Status</TableHead>
                <TableHead scope="col" className="text-right">
                  Latency
                </TableHead>
                <TableHead scope="col" className="text-right">
                  TTFT
                </TableHead>
                <TableHead scope="col" className="text-right">
                  Tokens (P / C)
                </TableHead>
                <TableHead scope="col">Mode</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => {
                const isError = row.status_code >= 400
                return (
                  <TableRow key={row.id}>
                    <th
                      scope="row"
                      className="px-2 py-2 text-left font-mono text-xs font-normal whitespace-nowrap text-muted-foreground"
                    >
                      {formatTimestampCompact(row.timestamp)}
                    </th>
                    <td className="px-2 py-2 font-mono text-xs whitespace-nowrap">
                      {row.endpoint}
                    </td>
                    <td className="max-w-[200px] truncate px-2 py-2 font-mono text-xs">
                      {row.model ?? "—"}
                    </td>
                    <td className="px-2 py-2">
                      <div className="flex flex-col gap-1">
                        <Badge
                          variant={isError ? "destructive" : "secondary"}
                          className="w-fit font-mono text-xs"
                        >
                          {row.status_code}
                        </Badge>
                        {row.error_message && (
                          <span
                            className="max-w-[220px] truncate text-xs text-destructive"
                            title={row.error_message}
                          >
                            {row.error_message}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatLatencyMs(row.latency_ms)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-xs tabular-nums whitespace-nowrap text-muted-foreground">
                      {formatLatencyMs(row.ttft_ms)}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-xs tabular-nums whitespace-nowrap">
                      {formatCompactNumber(row.prompt_tokens)} /{" "}
                      {formatCompactNumber(row.completion_tokens)}
                    </td>
                    <td className="px-2 py-2 text-xs whitespace-nowrap text-muted-foreground">
                      {row.is_streaming ? "Stream" : "Sync"} · {row.client_type}
                    </td>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" className="text-xs text-muted-foreground">
            Page {page} of {totalPages}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || page <= 1}
              onClick={() => onPageChange(page - 1)}
              aria-label="Previous page"
            >
              <ChevronLeftIcon className="mr-1 size-4" aria-hidden="true" />
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || page >= totalPages}
              onClick={() => onPageChange(page + 1)}
              aria-label="Next page"
            >
              Next
              <ChevronRightIcon className="ml-1 size-4" aria-hidden="true" />
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
