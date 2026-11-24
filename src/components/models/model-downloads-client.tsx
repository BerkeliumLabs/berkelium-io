"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  CheckCircle2,
  Cpu,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Settings2,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

export interface CuratedModelItem {
  id: string;
  name: string;
  repo_id: string;
  filename: string;
  parameter_size: string;
  description: string;
  downloaded: boolean;
  downloading: boolean;
  loaded: boolean;
  size_bytes: number | null;
  created: number | null;
}

interface DownloadProgressState {
  status: "starting" | "downloading" | "completed" | "failed";
  downloadedBytes: number;
  totalBytes: number | null;
  percent: number | null;
  message: string | null;
  error: string | null;
}

function formatBytes(bytes: number | null | undefined): string {
  if (bytes == null || bytes < 0) return "—";
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const idx = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(1024)),
  );
  const value = bytes / 1024 ** idx;
  return `${value.toFixed(idx === 0 ? 0 : 2)} ${units[idx]}`;
}

export function ModelDownloadsClient() {
  const router = useRouter();
  const [models, setModels] = React.useState<CuratedModelItem[]>([]);
  const [modelsDir, setModelsDir] = React.useState<string>("");
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [progressById, setProgressById] = React.useState<
    Record<string, DownloadProgressState>
  >({});
  const [liveAnnouncement, setLiveAnnouncement] = React.useState<string>("");
  const [deleteTarget, setDeleteTarget] =
    React.useState<CuratedModelItem | null>(null);
  const [deletingId, setDeletingId] = React.useState<string | null>(null);
  const [actionError, setActionError] = React.useState<string | null>(null);
  const abortControllersRef = React.useRef<Record<string, AbortController>>({});

  const fetchCatalog = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const res = await fetch("/api/models", { cache: "no-store" });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(
          data?.error?.message ?? data?.error ?? "Failed to load model catalog.",
        );
      }
      setModels(Array.isArray(data.data) ? data.data : []);
      setModelsDir(typeof data.models_dir === "string" ? data.models_dir : "");
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : "Failed to load model catalog.",
      );
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    let active = true;
    async function init() {
      try {
        const res = await fetch("/api/models", { cache: "no-store" });
        const data = await res.json();
        if (!active) return;
        if (!res.ok) {
          throw new Error(
            data?.error?.message ??
              data?.error ??
              "Failed to load model catalog.",
          );
        }
        setModels(Array.isArray(data.data) ? data.data : []);
        setModelsDir(
          typeof data.models_dir === "string" ? data.models_dir : "",
        );
      } catch (err) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Failed to load model catalog.",
        );
      } finally {
        if (active) setLoading(false);
      }
    }
    void init();
    const controllers = abortControllersRef.current;
    return () => {
      active = false;
      Object.values(controllers).forEach((ctrl) => ctrl.abort());
    };
  }, []);

  async function handleDownload(model: CuratedModelItem) {
    setActionError(null);
    const controller = new AbortController();
    abortControllersRef.current[model.id] = controller;

    setProgressById((prev) => ({
      ...prev,
      [model.id]: {
        status: "starting",
        downloadedBytes: 0,
        totalBytes: null,
        percent: 0,
        message: `Starting download for ${model.name}...`,
        error: null,
      },
    }));
    setLiveAnnouncement(`Starting download for ${model.name}.`);

    try {
      const res = await fetch("/api/models/download", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          repo_id: model.repo_id,
          filename: model.filename,
        }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        const errBody = await res.json().catch(() => ({}));
        const errMsg =
          errBody?.error?.message ??
          errBody?.error ??
          `Download failed with status ${res.status}.`;
        setProgressById((prev) => ({
          ...prev,
          [model.id]: {
            status: "failed",
            downloadedBytes: 0,
            totalBytes: null,
            percent: null,
            message: null,
            error: errMsg,
          },
        }));
        setLiveAnnouncement(`Download failed for ${model.name}: ${errMsg}`);
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed.startsWith("data: ")) continue;
          let payload: Record<string, unknown>;
          try {
            payload = JSON.parse(trimmed.slice(6)) as Record<string, unknown>;
          } catch {
            continue;
          }

          const eventType = String(payload.event ?? "");
          if (eventType === "started" || eventType === "progress") {
            const downloadedBytes = Number(payload.downloaded_bytes ?? 0);
            const totalBytes =
              typeof payload.total_bytes === "number"
                ? payload.total_bytes
                : null;
            const percent =
              typeof payload.percent === "number" ? payload.percent : null;
            setProgressById((prev) => ({
              ...prev,
              [model.id]: {
                status: eventType === "started" ? "starting" : "downloading",
                downloadedBytes,
                totalBytes,
                percent,
                message:
                  typeof payload.message === "string" ? payload.message : null,
                error: null,
              },
            }));
          } else if (eventType === "completed") {
            setProgressById((prev) => ({
              ...prev,
              [model.id]: {
                status: "completed",
                downloadedBytes: prev[model.id]?.totalBytes ?? 0,
                totalBytes: prev[model.id]?.totalBytes ?? null,
                percent: 100,
                message: "Download completed.",
                error: null,
              },
            }));
            setLiveAnnouncement(`${model.name} download completed.`);
            await fetchCatalog();
            router.refresh();
          } else if (eventType === "error") {
            const errMsg = String(
              payload.error ?? payload.message ?? "Model download failed.",
            );
            setProgressById((prev) => ({
              ...prev,
              [model.id]: {
                status: "failed",
                downloadedBytes: prev[model.id]?.downloadedBytes ?? 0,
                totalBytes: prev[model.id]?.totalBytes ?? null,
                percent: prev[model.id]?.percent ?? null,
                message: null,
                error: errMsg,
              },
            }));
            setLiveAnnouncement(`Download failed for ${model.name}: ${errMsg}`);
          }
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        return;
      }
      const errMsg =
        err instanceof Error ? err.message : "Unexpected download error.";
      setProgressById((prev) => ({
        ...prev,
        [model.id]: {
          status: "failed",
          downloadedBytes: 0,
          totalBytes: null,
          percent: null,
          message: null,
          error: errMsg,
        },
      }));
      setLiveAnnouncement(`Download failed for ${model.name}: ${errMsg}`);
    } finally {
      delete abortControllersRef.current[model.id];
    }
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    const target = deleteTarget;
    setDeletingId(target.id);
    setActionError(null);
    try {
      const res = await fetch(
        `/api/models/${encodeURIComponent(target.filename)}`,
        { method: "DELETE" },
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(
          data?.error?.message ?? data?.error ?? "Failed to delete model.",
        );
      }
      setProgressById((prev) => {
        const next = { ...prev };
        delete next[target.id];
        return next;
      });
      setLiveAnnouncement(`${target.name} deleted.`);
      setDeleteTarget(null);
      await fetchCatalog();
      router.refresh();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : "Failed to delete model.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <main className="flex flex-1 flex-col gap-6 p-4 md:p-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Model Downloads
          </h1>
          <p className="text-sm text-muted-foreground">
            Manage local Gemma 4 E2B and E4B LiteRT-LM weights for inference.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" asChild>
            <Link href="/settings">
              <Settings2 aria-hidden="true" className="mr-1.5 h-4 w-4" />
              HF Token Settings
            </Link>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void fetchCatalog()}
            disabled={loading}
          >
            <RefreshCw
              aria-hidden="true"
              className={`mr-1.5 h-4 w-4 ${loading ? "animate-spin" : ""}`}
            />
            Refresh
          </Button>
        </div>
      </div>

      <div className="sr-only" role="status">
        {liveAnnouncement}
      </div>

      {modelsDir ? (
        <div className="flex items-center gap-2 rounded-md border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
          <HardDrive aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>
            Storage directory: <code className="font-mono">{modelsDir}</code>
          </span>
        </div>
      ) : null}

      {loadError ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{loadError}</span>
        </div>
      ) : null}

      {actionError ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      ) : null}

      <section aria-label="Curated Gemma 4 LiteRT-LM Models">
        <div className="grid gap-4 md:grid-cols-2">
          {models.map((model) => {
            const progress = progressById[model.id];
            const isActivelyDownloading =
              model.downloading ||
              progress?.status === "starting" ||
              progress?.status === "downloading";
            const pct =
              typeof progress?.percent === "number"
                ? Math.min(100, Math.max(0, progress.percent))
                : 0;

            return (
              <Card key={model.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="flex items-center gap-2 text-lg">
                        <Cpu aria-hidden="true" className="h-4 w-4" />
                        <span>{model.name}</span>
                      </CardTitle>
                      <CardDescription className="mt-1 font-mono text-xs">
                        {model.repo_id} / {model.filename}
                      </CardDescription>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-medium">
                      {model.loaded ? (
                        <>
                          <CheckCircle2
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                          />
                          <span>Active</span>
                        </>
                      ) : model.downloaded ? (
                        <>
                          <CheckCircle2
                            aria-hidden="true"
                            className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400"
                          />
                          <span>Downloaded</span>
                        </>
                      ) : isActivelyDownloading ? (
                        <>
                          <Loader2
                            aria-hidden="true"
                            className="h-3.5 w-3.5 animate-spin"
                          />
                          <span>Downloading</span>
                        </>
                      ) : (
                        <span>Not Downloaded</span>
                      )}
                    </span>
                  </div>
                </CardHeader>

                <CardContent className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    {model.description}
                  </p>

                  <dl className="grid grid-cols-2 gap-2 text-xs">
                    <div>
                      <dt className="text-muted-foreground">Variant</dt>
                      <dd className="font-medium">{model.parameter_size}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Disk Size</dt>
                      <dd className="font-medium">
                        {model.downloaded
                          ? formatBytes(model.size_bytes)
                          : "—"}
                      </dd>
                    </div>
                  </dl>

                  {isActivelyDownloading && progress ? (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs">
                        <span>
                          {progress.totalBytes
                            ? `${formatBytes(progress.downloadedBytes)} / ${formatBytes(progress.totalBytes)}`
                            : progress.message ?? "Downloading..."}
                        </span>
                        <span className="font-mono">
                          {progress.percent != null
                            ? `${progress.percent.toFixed(1)}%`
                            : "…"}
                        </span>
                      </div>
                      <div
                        role="progressbar"
                        aria-label={`${model.name} download progress`}
                        aria-valuemin={0}
                        aria-valuemax={100}
                        aria-valuenow={Math.round(pct)}
                        aria-valuetext={`${Math.round(pct)}%`}
                        className="h-2 w-full overflow-hidden rounded-full bg-muted"
                      >
                        <div
                          className="h-full bg-primary transition-all duration-200"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  ) : null}

                  {progress?.status === "failed" && progress.error ? (
                    <div
                      role="status"
                      className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 p-2.5 text-xs text-destructive"
                    >
                      <AlertCircle
                        aria-hidden="true"
                        className="mt-0.5 h-3.5 w-3.5 shrink-0"
                      />
                      <span>{progress.error}</span>
                    </div>
                  ) : null}
                </CardContent>

                <CardFooter className="flex items-center justify-between gap-2 border-t pt-4">
                  {!model.downloaded ? (
                    <Button
                      type="button"
                      onClick={() => void handleDownload(model)}
                      disabled={isActivelyDownloading}
                      className="w-full sm:w-auto"
                    >
                      {isActivelyDownloading ? (
                        <>
                          <Loader2
                            aria-hidden="true"
                            className="mr-1.5 h-4 w-4 animate-spin"
                          />
                          Downloading...
                        </>
                      ) : (
                        <>
                          <Download
                            aria-hidden="true"
                            className="mr-1.5 h-4 w-4"
                          />
                          {progress?.status === "failed"
                            ? "Retry Download"
                            : "Download"}
                        </>
                      )}
                    </Button>
                  ) : (
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="text-xs text-muted-foreground">
                        {model.loaded
                          ? "Currently loaded in inference engine"
                          : "Ready for inference"}
                      </span>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        disabled={model.loaded || isActivelyDownloading}
                        title={
                          model.loaded
                            ? "Cannot delete a currently loaded model"
                            : `Delete ${model.name}`
                        }
                        onClick={() => setDeleteTarget(model)}
                      >
                        <Trash2 aria-hidden="true" className="mr-1.5 h-4 w-4" />
                        Delete
                      </Button>
                    </div>
                  )}
                </CardFooter>
              </Card>
            );
          })}
        </div>
      </section>

      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && deletingId === null) {
            setDeleteTarget(null);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Downloaded Model</DialogTitle>
            <DialogDescription>
              Are you sure you want to delete{" "}
              <span className="font-medium text-foreground">
                {deleteTarget?.name}
              </span>{" "}
              (<code className="font-mono">{deleteTarget?.filename}</code>) from
              local storage? You can re-download it later.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={deletingId !== null}
              onClick={() => setDeleteTarget(null)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={deletingId !== null}
              onClick={() => void confirmDelete()}
            >
              {deletingId !== null ? "Deleting..." : "Delete Model"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </main>
  );
}
