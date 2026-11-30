import { CalendarIcon, RefreshCwIcon } from "lucide-react"
import type { DateRange } from "react-day-picker"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toLocalDateString, type DateRangePreset } from "@/lib/analytics-utils"

interface AnalyticsFiltersBarProps {
  preset: DateRangePreset
  customRange: DateRange | undefined
  model: string
  endpoint: string
  availableModels: string[]
  availableEndpoints: string[]
  loading: boolean
  onPresetChange: (preset: DateRangePreset) => void
  onCustomRangeChange: (range: DateRange | undefined) => void
  onModelChange: (model: string) => void
  onEndpointChange: (endpoint: string) => void
  onRefresh: () => void
}

const PRESETS: { id: Exclude<DateRangePreset, "custom">; label: string }[] = [
  { id: "today", label: "Today" },
  { id: "7d", label: "Last 7 Days" },
  { id: "30d", label: "Last 30 Days" },
]

export function AnalyticsFiltersBar({
  preset,
  customRange,
  model,
  endpoint,
  availableModels,
  availableEndpoints,
  loading,
  onPresetChange,
  onCustomRangeChange,
  onModelChange,
  onEndpointChange,
  onRefresh,
}: AnalyticsFiltersBarProps) {
  const customLabel =
    preset === "custom" && customRange?.from
      ? customRange.to
        ? `${toLocalDateString(customRange.from)} – ${toLocalDateString(customRange.to)}`
        : toLocalDateString(customRange.from)
      : "Custom Range"

  return (
    <div className="flex flex-wrap items-end gap-3 rounded-lg border bg-card p-3 shadow-xs">
      <div className="space-y-1.5">
        <span className="block text-xs font-medium text-muted-foreground">
          Date Range
        </span>
        <div
          role="group"
          aria-label="Date range presets"
          className="flex flex-wrap items-center gap-1.5"
        >
          {PRESETS.map((item) => (
            <Button
              key={item.id}
              type="button"
              size="sm"
              variant={preset === item.id ? "default" : "outline"}
              aria-pressed={preset === item.id}
              onClick={() => onPresetChange(item.id)}
            >
              {item.label}
            </Button>
          ))}

          <Popover>
            <PopoverTrigger asChild>
              <Button
                type="button"
                size="sm"
                variant={preset === "custom" ? "default" : "outline"}
                aria-pressed={preset === "custom"}
                aria-label="Select custom date range"
              >
                <CalendarIcon className="mr-1.5 size-3.5" aria-hidden="true" />
                {customLabel}
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-auto p-0" align="start">
              <Calendar
                mode="range"
                selected={customRange}
                onSelect={onCustomRangeChange}
                numberOfMonths={2}
                disabled={{ after: new Date() }}
              />
            </PopoverContent>
          </Popover>
        </div>
      </div>

      <div className="min-w-[180px] space-y-1.5">
        <Label htmlFor="analytics-model-filter" className="text-xs">
          Model
        </Label>
        <Select value={model} onValueChange={onModelChange}>
          <SelectTrigger id="analytics-model-filter" className="h-8 text-xs">
            <SelectValue placeholder="All models" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All models</SelectItem>
            {availableModels.map((m) => (
              <SelectItem key={m} value={m}>
                {m}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="min-w-[180px] space-y-1.5">
        <Label htmlFor="analytics-endpoint-filter" className="text-xs">
          Endpoint
        </Label>
        <Select value={endpoint} onValueChange={onEndpointChange}>
          <SelectTrigger id="analytics-endpoint-filter" className="h-8 text-xs">
            <SelectValue placeholder="All endpoints" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All endpoints</SelectItem>
            {availableEndpoints.map((ep) => (
              <SelectItem key={ep} value={ep}>
                {ep}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="ml-auto">
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={onRefresh}
          disabled={loading}
        >
          <RefreshCwIcon
            className={`mr-1.5 size-3.5 ${loading ? "animate-spin motion-reduce:animate-none" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>
    </div>
  )
}
