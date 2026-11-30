import { useCallback, useEffect, useRef, useState } from "react"
import { ArrowDownIcon, MessageSquareIcon } from "lucide-react"

import { ChatMessageItem } from "@/components/chat-message-item"
import { Button } from "@/components/ui/button"
import {
  MessageScroller,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller"
import type { ChatMessage } from "@/hooks/use-chat"

interface ChatMessageListProps {
  messages: ChatMessage[]
  isStreaming: boolean
  selectedModel: string
  onRegenerate: () => void
}

export function ChatMessageList({
  messages,
  isStreaming,
  selectedModel,
  onRegenerate,
}: ChatMessageListProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const latestAssistantHeadingRef = useRef<HTMLHeadingElement | null>(null)
  const programmaticScrollRef = useRef(false)
  const [autoScroll, setAutoScroll] = useState(true)

  const lastAssistantIndex = (() => {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i]?.role === "assistant") return i
    }
    return -1
  })()

  const scrollToBottom = useCallback(() => {
    const el = viewportRef.current
    if (!el) return
    programmaticScrollRef.current = true
    el.scrollTo({ top: el.scrollHeight, behavior: "instant" })
    setAutoScroll(true)
    requestAnimationFrame(() => {
      programmaticScrollRef.current = false
    })
  }, [])

  useEffect(() => {
    if (!autoScroll) return
    scrollToBottom()
  }, [messages, autoScroll, scrollToBottom])

  const handleScroll = () => {
    if (programmaticScrollRef.current) return
    const el = viewportRef.current
    if (!el) return
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
    setAutoScroll(distanceFromBottom <= 36)
  }

  const handleSkipToLatest = () => {
    scrollToBottom()
    latestAssistantHeadingRef.current?.focus()
  }

  if (messages.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 px-4 py-12 text-center">
        <div className="flex size-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground">
          <MessageSquareIcon className="size-5" aria-hidden="true" />
        </div>
        <div className="max-w-md space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            Chat Playground Ready
          </h2>
          <p className="text-sm text-muted-foreground">
            Send a message to test{" "}
            <span className="font-mono text-xs text-foreground">
              {selectedModel || "your local model"}
            </span>{" "}
            through the local OpenAI-compatible proxy.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      {lastAssistantIndex !== -1 && (
        <div className="sr-only focus-within:not-sr-only focus-within:absolute focus-within:top-2 focus-within:right-4 focus-within:z-20">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={handleSkipToLatest}
          >
            Skip to latest response
          </Button>
        </div>
      )}

      <MessageScrollerProvider autoScroll={false}>
        <MessageScroller className="flex-1">
          <MessageScrollerViewport
            ref={viewportRef}
            role="log"
            aria-live="off"
            aria-label="Conversation transcript"
            tabIndex={0}
            onScroll={handleScroll}
            className="px-4 py-6 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring lg:px-6"
          >
            <MessageScrollerContent className="mx-auto w-full max-w-3xl gap-6">
              {messages.map((message, index) => (
                <MessageScrollerItem
                  key={message.id}
                  scrollAnchor={index === messages.length - 1}
                >
                  <ChatMessageItem
                    message={message}
                    index={index}
                    isLastAssistant={index === lastAssistantIndex}
                    isStreaming={isStreaming}
                    headingRef={
                      index === lastAssistantIndex
                        ? latestAssistantHeadingRef
                        : undefined
                    }
                    onRegenerate={onRegenerate}
                  />
                </MessageScrollerItem>
              ))}
            </MessageScrollerContent>
          </MessageScrollerViewport>
        </MessageScroller>
      </MessageScrollerProvider>

      {!autoScroll && (
        <div className="pointer-events-none absolute right-0 bottom-4 left-0 z-10 flex justify-center">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={scrollToBottom}
            className="pointer-events-auto border border-border shadow-md"
          >
            <ArrowDownIcon className="mr-1.5 size-3.5" aria-hidden="true" />
            Scroll to bottom
          </Button>
        </div>
      )}
    </div>
  )
}
