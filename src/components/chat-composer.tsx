import { useRef, useState, type FormEvent, type KeyboardEvent } from "react"
import { ArrowUpIcon, SquareIcon } from "lucide-react"

import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
  InputGroupTextarea,
} from "@/components/ui/input-group"

interface ChatComposerProps {
  disabled: boolean
  isStreaming: boolean
  selectedModel: string
  onSend: (text: string) => Promise<void> | void
  onStop: () => void
}

export function ChatComposer({
  disabled,
  isStreaming,
  selectedModel,
  onSend,
  onStop,
}: ChatComposerProps) {
  const [draft, setDraft] = useState("")
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  const canSend = !disabled && !isStreaming && draft.trim().length > 0

  const submitPrompt = () => {
    if (!canSend) return
    const next = draft
    setDraft("")
    void onSend(next)
  }

  const handleStop = () => {
    onStop()
    textareaRef.current?.focus()
  }

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    if (isStreaming) {
      handleStop()
      return
    }
    submitPrompt()
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Escape" && isStreaming) {
      e.preventDefault()
      handleStop()
      return
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault()
      submitPrompt()
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="shrink-0 border-t border-border bg-background px-4 py-3 lg:px-6"
    >
      <div className="mx-auto w-full max-w-3xl">
        <label htmlFor="chat-prompt-input" className="sr-only">
          Message prompt
        </label>
        <InputGroup className="bg-card shadow-xs">
          <InputGroupTextarea
            ref={textareaRef}
            id="chat-prompt-input"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={
              selectedModel
                ? "Ask anything… (Enter to send, Shift+Enter for newline)"
                : "Select a chat model to begin…"
            }
            disabled={disabled}
            rows={2}
            className="max-h-48 min-h-14 px-3 pt-2.5 text-sm"
          />
          <InputGroupAddon
            align="block-end"
            className="justify-between border-t border-border/60 px-3 py-2"
          >
            <InputGroupText className="text-xs">
              {isStreaming
                ? "Streaming… press Esc to stop"
                : "Enter to send · Shift+Enter for newline"}
            </InputGroupText>
            {isStreaming ? (
              <InputGroupButton
                type="button"
                variant="destructive"
                size="sm"
                onClick={handleStop}
                aria-label="Stop generating"
              >
                <SquareIcon className="size-3.5 fill-current" aria-hidden="true" />
                Stop generating
              </InputGroupButton>
            ) : (
              <InputGroupButton
                type="submit"
                variant="default"
                size="sm"
                disabled={!canSend}
                aria-label="Send message"
                className="bg-foreground text-background hover:bg-foreground/90"
              >
                <ArrowUpIcon className="size-3.5" aria-hidden="true" />
                Send
              </InputGroupButton>
            )}
          </InputGroupAddon>
        </InputGroup>
      </div>
    </form>
  )
}
