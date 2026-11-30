import { useState } from "react"
import { RotateCcwIcon, SlidersHorizontalIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { Slider } from "@/components/ui/slider"
import { Textarea } from "@/components/ui/textarea"
import {
  clampMaxTokens,
  clampTemperature,
  type ChatParameters,
} from "@/lib/chat-metrics"

interface ChatParametersPopoverProps {
  parameters: ChatParameters
  maxOutputCeiling: number
  disabled?: boolean
  onChange: (patch: Partial<ChatParameters>) => void
  onReset: () => void
}

export function ChatParametersPopover({
  parameters,
  maxOutputCeiling,
  disabled = false,
  onChange,
  onReset,
}: ChatParametersPopoverProps) {
  const [open, setOpen] = useState(false)

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled}
          aria-expanded={open}
        >
          <SlidersHorizontalIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          Parameters
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80 space-y-4 p-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-foreground">
            Generation Parameters
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            className="h-7 px-2 text-xs"
          >
            <RotateCcwIcon className="mr-1 size-3" aria-hidden="true" />
            Reset defaults
          </Button>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="chat-param-temp-input" className="text-xs">
              Temperature
            </Label>
            <Input
              id="chat-param-temp-input"
              type="number"
              min={0}
              max={2}
              step={0.1}
              value={parameters.temperature}
              onChange={(e) =>
                onChange({ temperature: clampTemperature(Number(e.target.value)) })
              }
              className="h-7 w-20 font-mono text-xs tabular-nums"
              aria-label="Temperature value"
            />
          </div>
          <Slider
            value={[parameters.temperature]}
            min={0}
            max={2}
            step={0.1}
            onValueChange={(vals) => {
              const next = vals[0]
              if (next !== undefined) {
                onChange({ temperature: clampTemperature(next) })
              }
            }}
            aria-label="Temperature slider"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="chat-param-max-tokens-input" className="text-xs">
              Max Tokens
            </Label>
            <Input
              id="chat-param-max-tokens-input"
              type="number"
              min={1}
              max={maxOutputCeiling}
              step={64}
              value={parameters.maxTokens}
              onChange={(e) =>
                onChange({
                  maxTokens: clampMaxTokens(
                    Number(e.target.value),
                    maxOutputCeiling
                  ),
                })
              }
              aria-describedby="chat-param-max-tokens-hint"
              className="h-7 w-24 font-mono text-xs tabular-nums"
              aria-label="Max tokens value"
            />
          </div>
          <Slider
            value={[parameters.maxTokens]}
            min={1}
            max={maxOutputCeiling}
            step={Math.max(1, Math.min(64, Math.floor(maxOutputCeiling / 16)))}
            onValueChange={(vals) => {
              const next = vals[0]
              if (next !== undefined) {
                onChange({
                  maxTokens: clampMaxTokens(next, maxOutputCeiling),
                })
              }
            }}
            aria-label="Max tokens slider"
          />
          <p
            id="chat-param-max-tokens-hint"
            className="text-xs text-muted-foreground"
          >
            Clamped to hardware ceiling:{" "}
            <span className="font-mono tabular-nums">{maxOutputCeiling}</span>{" "}
            tokens
          </p>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="chat-param-system-prompt" className="text-xs">
            System Prompt
          </Label>
          <Textarea
            id="chat-param-system-prompt"
            value={parameters.systemPrompt}
            onChange={(e) => onChange({ systemPrompt: e.target.value })}
            placeholder="Optional instructions prepended to the conversation…"
            rows={3}
            className="resize-y text-xs"
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
