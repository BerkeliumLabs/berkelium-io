import { AlertTriangleIcon } from "lucide-react"

import { EmbeddingsBatchForm } from "@/components/embeddings-batch-form"
import { EmbeddingsHeader } from "@/components/embeddings-header"
import { EmbeddingsPairForm } from "@/components/embeddings-pair-form"
import { EmbeddingsSimilarityMatrix } from "@/components/embeddings-similarity-matrix"
import { EmbeddingsSummaryBar } from "@/components/embeddings-summary-bar"
import { EmbeddingsVectorCard } from "@/components/embeddings-vector-card"
import { ModelGateEmptyState } from "@/components/model-gate-empty-state"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useEmbeddings } from "@/hooks/use-embeddings"
import type { EmbeddingsMode } from "@/lib/embeddings-api"

interface EmbeddingsPageProps {
  onNavigate: (path: string) => void
}

function vectorItemLabel(mode: EmbeddingsMode, index: number): string {
  if (mode === "pair") {
    return index === 0 ? "Input A" : "Input B"
  }
  return `Item #${index + 1}`
}

export function EmbeddingsPage({ onNavigate }: EmbeddingsPageProps) {
  const embeddings = useEmbeddings()

  if (embeddings.modelsChecked && embeddings.embeddingModels.length === 0) {
    return (
      <ModelGateEmptyState
        title="Install an embedding model to start"
        description="No embedding-capable LiteRT-LM models were found. Pull or import an embedding model such as EmbeddingGemma 2 before generating vectors."
        recommendedModelId="litert-community/embeddinggemma-2-740m-litert-lm"
        onNavigateModels={() => onNavigate("/models")}
      />
    )
  }

  const canSubmit =
    Boolean(embeddings.selectedModel) && embeddings.preparedInputs.length > 0
  const resultMode: EmbeddingsMode =
    embeddings.result && embeddings.result.vectors.length > 2
      ? "batch"
      : embeddings.mode

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div role="status" className="sr-only">
        {embeddings.statusAnnouncement}
      </div>

      <EmbeddingsHeader
        models={embeddings.embeddingModels}
        selectedModel={embeddings.selectedModel}
        onSelectModel={embeddings.setSelectedModel}
        onRefreshModels={() => void embeddings.refreshProxyModels()}
        onClearResults={embeddings.clearResults}
        loadingModels={embeddings.loadingModels}
        isRunning={embeddings.isRunning}
        hasResults={Boolean(embeddings.result || embeddings.error)}
      />

      <div className="flex flex-1 flex-col gap-5 p-4 lg:p-6">
        {(embeddings.proxyStatus.state === "Error" ||
          embeddings.proxyStatus.state === "Stopped") && (
          <Alert variant="destructive" role="alert">
            <AlertTriangleIcon className="size-4" aria-hidden="true" />
            <AlertTitle>Local proxy unavailable</AlertTitle>
            <AlertDescription>
              {embeddings.proxyStatus.error ??
                `Reverse proxy is ${embeddings.proxyStatus.state.toLowerCase()} on port ${embeddings.proxyStatus.port}. Check Settings to resolve port conflicts.`}
            </AlertDescription>
          </Alert>
        )}

        <Tabs
          value={embeddings.mode}
          onValueChange={(value) => {
            if (value === "pair" || value === "batch") {
              embeddings.setMode(value)
            }
          }}
        >
          <TabsList aria-label="Embeddings input mode">
            <TabsTrigger value="pair" disabled={embeddings.isRunning}>
              Pair
            </TabsTrigger>
            <TabsTrigger value="batch" disabled={embeddings.isRunning}>
              Batch
            </TabsTrigger>
          </TabsList>

          <TabsContent value="pair" tabIndex={-1} className="mt-4">
            <EmbeddingsPairForm
              inputA={embeddings.inputA}
              inputB={embeddings.inputB}
              onChangeA={embeddings.setInputA}
              onChangeB={embeddings.setInputB}
              onSubmit={() => void embeddings.generateEmbeddings()}
              onCancel={embeddings.cancelRequest}
              onClear={embeddings.clearInputs}
              canSubmit={canSubmit}
              isRunning={embeddings.isRunning}
            />
          </TabsContent>

          <TabsContent value="batch" tabIndex={-1} className="mt-4">
            <EmbeddingsBatchForm
              rows={embeddings.batchRows}
              readyCount={embeddings.preparedInputs.length}
              onAddRow={embeddings.addBatchRow}
              onUpdateRow={embeddings.updateBatchRow}
              onRemoveRow={embeddings.removeBatchRow}
              onClear={embeddings.clearInputs}
              onSubmit={() => void embeddings.generateEmbeddings()}
              onCancel={embeddings.cancelRequest}
              canSubmit={canSubmit}
              isRunning={embeddings.isRunning}
            />
          </TabsContent>
        </Tabs>

        {embeddings.error && (
          <Alert variant="destructive" role="alert">
            <AlertTriangleIcon className="size-4" aria-hidden="true" />
            <AlertTitle>Embedding request failed</AlertTitle>
            <AlertDescription>{embeddings.error}</AlertDescription>
          </Alert>
        )}

        {embeddings.result && (
          <section
            aria-label="Embedding results"
            className="flex flex-col gap-4"
          >
            <EmbeddingsSummaryBar result={embeddings.result} />

            <EmbeddingsSimilarityMatrix
              mode={resultMode}
              vectors={embeddings.result.vectors}
              matrix={embeddings.result.similarityMatrix}
              hasDimensionMismatch={embeddings.result.hasDimensionMismatch}
              hasZeroNorm={embeddings.result.hasZeroNorm}
            />

            <div className="flex flex-col gap-3">
              {embeddings.result.vectors.map((vector, idx) => (
                <EmbeddingsVectorCard
                  key={vector.index}
                  label={vectorItemLabel(resultMode, idx)}
                  vector={vector}
                />
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  )
}
