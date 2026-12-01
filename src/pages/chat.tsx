import { AlertTriangleIcon } from "lucide-react"

import { ChatComposer } from "@/components/chat-composer"
import { ChatHeader } from "@/components/chat-header"
import { ChatMessageList } from "@/components/chat-message-list"
import { ChatParametersPopover } from "@/components/chat-parameters-popover"
import { ModelGateEmptyState } from "@/components/model-gate-empty-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { useChat } from "@/hooks/use-chat"

interface ChatPageProps {
  onNavigate: (path: string) => void
}

export function ChatPage({ onNavigate }: ChatPageProps) {
  const chat = useChat()

  if (chat.modelsChecked && chat.chatModels.length === 0) {
    return (
      <ModelGateEmptyState
        title="Install a chat model to start"
        description="No chat-capable LiteRT-LM models were found (embedding-only models are excluded). Pull or import a chat or multimodal model before starting a conversation."
        recommendedModelId="litert-community/gemma-4-E2B-it-litert-lm"
        onNavigateModels={() => onNavigate("/models")}
      />
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div role="status" className="sr-only">
        {chat.streamStatusAnnouncement}
      </div>

      <ChatHeader
        models={chat.chatModels}
        selectedModel={chat.selectedModel}
        onSelectModel={chat.setSelectedModel}
        onRefreshModels={() => void chat.refreshProxyModels()}
        onNewChat={chat.newChat}
        loadingModels={chat.loadingModels}
        isStreaming={chat.isStreaming}
        hasMessages={chat.messages.length > 0}
        parametersSlot={
          <ChatParametersPopover
            parameters={chat.parameters}
            maxOutputCeiling={chat.maxOutputCeiling}
            disabled={chat.isStreaming}
            onChange={chat.updateParameters}
            onReset={chat.resetParameters}
          />
        }
      />

      {chat.proxyStatus.state === "Error" && (
        <div className="px-4 pt-3 lg:px-6">
          <Alert variant="destructive" role="alert">
            <AlertTriangleIcon className="size-4" aria-hidden="true" />
            <AlertTitle>Local proxy unavailable</AlertTitle>
            <AlertDescription>
              {chat.proxyStatus.error ??
                `Reverse proxy failed on port ${chat.proxyStatus.port}. Check Settings to resolve port conflicts.`}
            </AlertDescription>
          </Alert>
        </div>
      )}

      <ChatMessageList
        messages={chat.messages}
        isStreaming={chat.isStreaming}
        selectedModel={chat.selectedModel}
        onRegenerate={() => void chat.regenerateLast()}
      />

      <ChatComposer
        disabled={!chat.selectedModel}
        isStreaming={chat.isStreaming}
        selectedModel={chat.selectedModel}
        onSend={chat.sendMessage}
        onStop={chat.stopGeneration}
      />
    </div>
  )
}
