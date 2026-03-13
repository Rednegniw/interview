"use client";

import { useRef, useState } from "react";
import { Send, Loader2, FileDown, Github, CheckCircle, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Timeline } from "@/components/timeline";
import type { OutputFile, SSEEvent, TimelineResult, Step, EvaluationResult } from "@/lib/types";

function downloadFile(file: OutputFile) {
  const byteString = atob(file.content);
  const bytes = new Uint8Array(byteString.length);
  for (let i = 0; i < byteString.length; i++) {
    bytes[i] = byteString.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = file.filename;
  a.click();
  URL.revokeObjectURL(url);
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const DEFAULT_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string", description: "The main answer" },
    details: { type: "array", items: { type: "string" }, description: "Supporting details" },
    confidence: { type: "number", description: "Confidence level from 0 to 1" },
  },
  required: ["answer"],
};

export default function Home() {
  const [prompt, setPrompt] = useState("");
  const [steps, setSteps] = useState<Step[]>([]);
  const [result, setResult] = useState<TimelineResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [githubEnabled, setGithubEnabled] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluation, setEvaluation] = useState<EvaluationResult | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();

    // Abort previous request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setResult(null);
    setSteps([]);
    setEvaluation(null);
    setEvaluating(false);

    try {
      const res = await fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, schema: DEFAULT_SCHEMA, githubEnabled }),
        signal: controller.signal,
      });

      if (!res.ok || !res.body) {
        setResult({ type: "result", success: false, error: `HTTP ${res.status}` });
        return;
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finalResult: TimelineResult | null = null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const parts = buffer.split("\n\n");
        buffer = parts.pop()!;

        for (const part of parts) {
          const line = part.trim();
          if (!line.startsWith("data: ")) continue;

          let event: SSEEvent;
          try {
            event = JSON.parse(line.slice(6));
          } catch {
            continue;
          }

          if (event.type === "step") {
            setSteps((prev) => {
              const idx = prev.findIndex((s) => s.id === event.id);
              if (event.status === "done" && idx !== -1) {
                const next = [...prev];
                next[idx] = {
                  ...next[idx],
                  status: "done",
                  ...(event.content ? { content: event.content } : {}),
                };
                return next;
              }
              if (event.status === "active" && idx === -1) {
                return [...prev, { id: event.id, label: event.label, status: "active" }];
              }
              return prev;
            });
          } else if (event.type === "result") {
            finalResult = event;
            setResult(event);
          } else if (event.type === "error") {
            setResult({ type: "result", success: false, error: event.message });
          }
        }
      }

      // Auto-trigger evaluation for CSV files
      if (finalResult?.success) {
        const csvFiles = (finalResult.files ?? [])
          .filter((f) => f.filename.toLowerCase().endsWith(".csv"))
          .map((f) => ({ filename: f.filename, content: f.content }));

        if (csvFiles.length === 0) {
          setEvaluation({
            success: true,
            evaluations: [],
            overallPass: true,
            skipped: true,
          });
        } else {
          setEvaluating(true);
          try {
            const evalRes = await fetch("/api/evaluate", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ prompt, csvFiles }),
              signal: controller.signal,
            });
            const evalData: EvaluationResult = await evalRes.json();
            setEvaluation(evalData);
          } catch (evalErr) {
            if (!(evalErr instanceof DOMException && evalErr.name === "AbortError")) {
              setEvaluation({
                success: false,
                evaluations: [],
                overallPass: false,
                error: evalErr instanceof Error ? evalErr.message : "Evaluation failed",
              });
            }
          } finally {
            setEvaluating(false);
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") return;
      setResult({
        type: "result",
        success: false,
        error: err instanceof Error ? err.message : "Failed to reach the API",
      });
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-50 dark:bg-zinc-950">
      <div className="flex w-full max-w-2xl flex-col gap-6 px-6 py-12">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          {/* Heading */}
          <h1 className="text-center text-3xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-100">
            What would you like to do?
          </h1>
          <p className="text-center text-zinc-500 dark:text-zinc-400">
            Describe a task and let the agent handle it.
          </p>

          {/* Prompt */}
          <Textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Enter a prompt..."
            rows={4}
            className="mt-2 resize-none rounded-xl border-zinc-200 bg-white px-4 py-3 text-base shadow-sm dark:border-zinc-800 dark:bg-zinc-900"
          />

          {/* GitHub MCP toggle */}
          <label className="flex items-center gap-3 px-1">
            <Switch
              checked={githubEnabled}
              onCheckedChange={setGithubEnabled}
            />
            <Github className="size-4 text-zinc-600 dark:text-zinc-400" />
            <span className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              GitHub MCP
            </span>
          </label>

          {/* Submit */}
          <Button
            type="submit"
            size="lg"
            disabled={!prompt.trim() || loading}
            className="h-11 w-full rounded-xl text-base font-medium"
          >
            {loading ? (
              <>
                <Loader2 className="size-4 animate-spin" data-icon="inline-start" />
                Running agent...
              </>
            ) : (
              <>
                <Send className="size-4" data-icon="inline-start" />
                Submit
              </>
            )}
          </Button>
        </form>

        {/* Timeline */}
        {steps.length > 0 && (
          <div className="rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <Timeline steps={steps} githubEnabled={githubEnabled} />
          </div>
        )}

        {/* Result */}
        {result && (
          <div
            className={`rounded-xl border p-4 ${
              result.success
                ? "border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950"
                : "border-red-200 bg-red-50 dark:border-red-800 dark:bg-red-950"
            }`}
          >
            {result.success ? (
              <>
                <h2 className="mb-2 text-sm font-semibold text-emerald-800 dark:text-emerald-200">
                  Result
                </h2>
                <pre className="overflow-x-auto whitespace-pre-wrap rounded-lg bg-white/60 p-3 font-mono text-sm text-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-200">
                  {JSON.stringify(result.data, null, 2)}
                </pre>
                {/* Output files */}
                {result.files && result.files.length > 0 && (
                  <div className="mt-3 flex flex-col gap-2">
                    <h3 className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      Files
                    </h3>
                    {result.files.map((file) => (
                      <button
                        key={file.filename}
                        onClick={() => downloadFile(file)}
                        className="flex items-center gap-3 rounded-lg bg-white/60 px-3 py-2.5 text-left transition-colors hover:bg-white dark:bg-zinc-900/60 dark:hover:bg-zinc-900"
                      >
                        <FileDown className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <span className="min-w-0 flex-1 truncate text-sm font-medium text-zinc-800 dark:text-zinc-200">
                          {file.filename}
                        </span>
                        <span className="shrink-0 rounded bg-emerald-100 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300">
                          {file.filename.split(".").pop()}
                        </span>
                        <span className="shrink-0 text-xs text-zinc-500 dark:text-zinc-400">
                          {formatFileSize(file.size)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {result.usage && (
                  <p className="mt-3 text-xs text-emerald-600 dark:text-emerald-400">
                    {result.usage.num_turns} turns &middot; {(result.usage.duration_ms / 1000).toFixed(1)}s &middot; ${result.usage.total_cost_usd.toFixed(4)}
                  </p>
                )}
              </>
            ) : (
              <>
                <h2 className="mb-1 text-sm font-semibold text-red-800 dark:text-red-200">
                  Error
                </h2>
                <p className="text-sm text-red-700 dark:text-red-300">{result.error}</p>
                {result.details && (
                  <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-lg bg-white/60 p-3 font-mono text-xs text-red-600 dark:bg-zinc-900/60 dark:text-red-400">
                    {JSON.stringify(result.details, null, 2)}
                  </pre>
                )}
              </>
            )}
          </div>
        )}
        {/* Evaluation */}
        {evaluating && (
          <div className="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-4 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <Loader2 className="size-4 animate-spin text-zinc-500" />
            <span className="text-sm text-zinc-600 dark:text-zinc-400">Evaluating CSV output...</span>
          </div>
        )}

        {evaluation && (
          <div
            className={`rounded-xl border p-4 ${
              evaluation.skipped
                ? "border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900"
                : evaluation.overallPass
                  ? "border-emerald-200 bg-emerald-50 dark:border-emerald-800 dark:bg-emerald-950"
                  : "border-amber-200 bg-amber-50 dark:border-amber-800 dark:bg-amber-950"
            }`}
          >
            {/* Overall verdict */}
            <div className="flex items-center gap-2">
              {evaluation.skipped ? (
                <CheckCircle className="size-5 text-zinc-400 dark:text-zinc-500" />
              ) : evaluation.overallPass ? (
                <CheckCircle className="size-5 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <XCircle className="size-5 text-amber-600 dark:text-amber-400" />
              )}
              <h2
                className={`text-sm font-semibold ${
                  evaluation.skipped
                    ? "text-zinc-600 dark:text-zinc-400"
                    : evaluation.overallPass
                      ? "text-emerald-800 dark:text-emerald-200"
                      : "text-amber-800 dark:text-amber-200"
                }`}
              >
                {evaluation.skipped
                  ? "Evaluation: No CSV output to evaluate"
                  : `Evaluation: ${evaluation.overallPass ? "Pass" : "Fail"}`}
              </h2>
            </div>

            {/* Per-file details */}
            {evaluation.evaluations.length > 0 && (
              <div className="mt-3 flex flex-col gap-2">
                {evaluation.evaluations.map((ev) => (
                  <details
                    key={ev.filename}
                    className="rounded-lg bg-white/60 dark:bg-zinc-900/60"
                  >
                    <summary className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm">
                      {ev.pass ? (
                        <CheckCircle className="size-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <XCircle className="size-3.5 shrink-0 text-amber-500" />
                      )}
                      <span className="font-medium text-zinc-800 dark:text-zinc-200">{ev.filename}</span>
                      <span
                        className={`ml-auto rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                          ev.pass
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-900 dark:text-emerald-300"
                            : "bg-amber-100 text-amber-700 dark:bg-amber-900 dark:text-amber-300"
                        }`}
                      >
                        {ev.pass ? "Pass" : "Fail"}
                      </span>
                    </summary>
                    <div className="border-t border-zinc-200 px-3 py-2 text-xs dark:border-zinc-700">
                      {/* Structural info */}
                      <p className="text-zinc-600 dark:text-zinc-400">
                        {ev.structural.rowCount} rows, {ev.structural.columnCount} columns
                        {ev.structural.emptyValueCount > 0 && `, ${ev.structural.emptyValueCount} empty cells`}
                      </p>
                      {ev.structural.issues.length > 0 && (
                        <ul className="mt-1 list-inside list-disc text-amber-600 dark:text-amber-400">
                          {ev.structural.issues.map((issue, i) => (
                            <li key={i}>{issue}</li>
                          ))}
                        </ul>
                      )}
                      {/* Semantic info */}
                      {ev.semantic && (
                        <div className="mt-2 border-t border-zinc-100 pt-2 dark:border-zinc-800">
                          <p className="text-zinc-700 dark:text-zinc-300">{ev.semantic.explanation}</p>
                          <p className="mt-1 text-zinc-500 dark:text-zinc-400">
                            Quality score: {Math.round(ev.semantic.dataQualityScore * 100)}%
                          </p>
                        </div>
                      )}
                    </div>
                  </details>
                ))}
              </div>
            )}

            {/* Evaluation error */}
            {evaluation.error && (
              <p className="mt-2 text-sm text-amber-700 dark:text-amber-300">{evaluation.error}</p>
            )}

            {evaluation.usage && (
              <p
                className={`mt-3 text-xs ${
                  evaluation.overallPass
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-amber-600 dark:text-amber-400"
                }`}
              >
                Evaluation: {(evaluation.usage.duration_ms / 1000).toFixed(1)}s
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
