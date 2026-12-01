import type { ReactNode } from "react"
import { PlusIcon, RefreshCwIcon } from "lucide-react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import type { ChatModelOption } from "@/lib/chat-models"

interface ChatHeaderProps {
  models: ChatModelOption[]
  selectedModel: string
  onSelectModel: (modelId: string) => void
  onRefreshModels: () => void
  onNewChat: () => void
  loadingModels: boolean
  isStreaming: boolean
  hasMessages: boolean
  parametersSlot?: ReactNode
}

export function ChatHeader({
  models,
  selectedModel,
  onSelectModel,
  onRefreshModels,
  onNewChat,
  loadingModels,
  isStreaming,
  hasMessages,
  parametersSlot,
}: ChatHeaderProps) {
  return (
    <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border bg-card/50 px-4 py-2.5 lg:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <label htmlFor="chat-model-select" className="sr-only">
          Chat model
        </label>
        <Select
          value={selectedModel}
          onValueChange={onSelectModel}
          disabled={isStreaming || models.length === 0}
        >
          <SelectTrigger
            id="chat-model-select"
            className="h-8 w-full max-w-sm font-mono text-xs"
            aria-label="Select chat model"
          >
            <SelectValue placeholder="Select a chat model" />
          </SelectTrigger>
          <SelectContent>
            {models.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <span className="flex items-center gap-2 font-mono text-xs">
                  <span className="truncate">{model.id}</span>
                  {model.size && (
                    <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                      {model.size}
                    </Badge>
                  )}
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={onRefreshModels}
          disabled={loadingModels || isStreaming}
          aria-label="Refresh available models"
          title="Refresh available models"
        >
          <RefreshCwIcon
            className={`size-3.5 ${loadingModels ? "animate-spin motion-reduce:animate-none" : ""}`}
            aria-hidden="true"
          />
        </Button>
      </div>

      <div className="flex items-center gap-2">
        {parametersSlot}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onNewChat}
          disabled={!hasMessages && !isStreaming}
        >
          <PlusIcon className="mr-1.5 size-3.5" aria-hidden="true" />
          New Chat
        </Button>
      </div>
    </header>
  )
}
