import { useState } from "react"
import {
  AlertTriangleIcon,
  BrainIcon,
  CheckIcon,
  CopyIcon,
  Loader2Icon,
  RotateCcwIcon,
} from "lucide-react"
import { toast } from "sonner"

import { ChatMarkdown } from "@/components/chat-markdown"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import {
  Message,
  MessageContent,
  MessageFooter,
  MessageHeader,
} from "@/components/ui/message"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import type { ChatMessage } from "@/hooks/use-chat"

interface ChatMessageItemProps {
  message: ChatMessage
  index: number
  isLastAssistant: boolean
  isStreaming: boolean
  headingRef?: React.Ref<HTMLHeadingElement>
  onRegenerate: () => void
}

function formatTimestamp(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  })
}

function formatDurationMs(ms: number): string {
  if (ms >= 1000) {
    return `${(ms / 1000).toFixed(2)}s`
  }
  return `${ms}ms`
}

export function ChatMessageItem({
  message,
  index,
  isLastAssistant,
  isStreaming,
  headingRef,
  onRegenerate,
}: ChatMessageItemProps) {
  const [copied, setCopied] = useState(false)
  const isUser = message.role === "user"
  const turnNumber = index + 1

  const handleCopy = () => {
    const textToCopy = message.content || message.reasoning || ""
    if (!textToCopy) return
    navigator.clipboard
      .writeText(textToCopy)
      .then(() => {
        setCopied(true)
        toast.success("Copied message to clipboard")
        setTimeout(() => setCopied(false), 1800)
      })
      .catch(() => {
        toast.error("Unable to access clipboard")
      })
  }

  return (
    <article
      aria-busy={!isUser && message.status === "streaming"}
      className="min-w-0"
    >
      <Message align={isUser ? "end" : "start"}>
        <MessageContent>
          <MessageHeader className={isUser ? "justify-end gap-2 px-0" : "gap-2 px-0"}>
            <h3
              ref={headingRef}
              tabIndex={headingRef ? -1 : undefined}
              className="text-xs font-semibold text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              {isUser ? "You" : "Assistant"}
            </h3>
            {!isUser && message.model && (
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {message.model}
              </span>
            )}
            <time
              dateTime={message.createdAt}
              className="font-mono text-[11px] text-muted-foreground tabular-nums"
            >
              {formatTimestamp(message.createdAt)}
            </time>
            {message.status === "stopped" && (
              <Badge variant="outline" className="px-1.5 py-0 text-[10px]">
                Stopped
              </Badge>
            )}
          </MessageHeader>

          {isUser ? (
            <Bubble align="end" variant="secondary">
              <BubbleContent className="whitespace-pre-wrap">
                {message.content}
              </BubbleContent>
            </Bubble>
          ) : (
            <Bubble align="start" variant="ghost">
              <BubbleContent className="w-full space-y-3">
                {message.reasoning && (
                  <Trace className="rounded-lg border border-border bg-card/60 px-3 py-2">
                    <TraceCollapsible defaultOpen={Boolean(message.isReasoningActive)}>
                      <TraceCollapsibleTrigger>
                        <TraceLine
                          status={message.isReasoningActive ? "running" : undefined}
                        >
                          <TraceIcon>
                            {message.isReasoningActive ? (
                              <Loader2Icon className="animate-spin motion-reduce:animate-none" />
                            ) : (
                              <BrainIcon />
                            )}
                          </TraceIcon>
                          <TraceTitle>
                            {message.isReasoningActive
                              ? "Thinking…"
                              : "Reasoning trace"}
                          </TraceTitle>
                        </TraceLine>
                      </TraceCollapsibleTrigger>
                      <TraceCollapsibleContent>
                        <pre className="mt-2 max-h-64 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
                          {message.reasoning}
                        </pre>
                      </TraceCollapsibleContent>
                    </TraceCollapsible>
                  </Trace>
                )}

                {message.content ? (
                  <ChatMarkdown content={message.content} />
                ) : message.status === "streaming" ? (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2Icon
                      className="size-3.5 animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                    <span>Generating response…</span>
                  </div>
                ) : null}

                {message.status === "error" && message.error && (
                  <Alert variant="destructive" role="alert">
                    <AlertTriangleIcon className="size-4" aria-hidden="true" />
                    <AlertTitle>Completion failed</AlertTitle>
                    <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-xs">{message.error}</span>
                      {isLastAssistant && !isStreaming && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={onRegenerate}
                        >
                          <RotateCcwIcon
                            className="mr-1.5 size-3.5"
                            aria-hidden="true"
                          />
                          Retry
                        </Button>
                      )}
                    </AlertDescription>
                  </Alert>
                )}
              </BubbleContent>
            </Bubble>
          )}

          {(message.content ||
            message.reasoning ||
            message.metrics ||
            (isLastAssistant && !isStreaming)) && (
            <MessageFooter
              className={`flex-wrap gap-x-3 gap-y-1 px-0 ${
                isUser ? "justify-end" : "justify-between"
              }`}
            >
              {!isUser && message.metrics && (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  {message.metrics.tokensPerSec !== null && (
                    <span>{message.metrics.tokensPerSec.toFixed(1)} tok/s</span>
                  )}
                  {message.metrics.promptTokens !== null &&
                    message.metrics.completionTokens !== null && (
                      <span>
                        {message.metrics.promptTokens} in /{" "}
                        {message.metrics.completionTokens} out
                        {message.metrics.totalTokens !== null
                          ? ` (${message.metrics.totalTokens} total)`
                          : ""}
                      </span>
                    )}
                  {message.metrics.ttftMs !== null && (
                    <span>TTFT {formatDurationMs(message.metrics.ttftMs)}</span>
                  )}
                  <span>Total {formatDurationMs(message.metrics.latencyMs)}</span>
                </div>
              )}

              <div className="flex items-center gap-1">
                {(message.content || message.reasoning) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={handleCopy}
                    aria-label={`Copy message ${turnNumber}`}
                    className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    {copied ? (
                      <CheckIcon className="mr-1 size-3" aria-hidden="true" />
                    ) : (
                      <CopyIcon className="mr-1 size-3" aria-hidden="true" />
                    )}
                    Copy
                  </Button>
                )}

                {!isUser && isLastAssistant && !isStreaming && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={onRegenerate}
                    aria-label={`Regenerate response ${turnNumber}`}
                    className="h-6 px-2 text-xs text-muted-foreground hover:text-foreground"
                  >
                    <RotateCcwIcon className="mr-1 size-3" aria-hidden="true" />
                    Regenerate
                  </Button>
                )}
              </div>
            </MessageFooter>
          )}
        </MessageContent>
      </Message>
    </article>
  )
}
