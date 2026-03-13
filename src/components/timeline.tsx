import { Check, ChevronDown, Github, Loader2 } from "lucide-react";
import type { Step } from "@/lib/types";

export function Timeline({
  steps,
  githubEnabled,
}: {
  steps: Step[];
  githubEnabled?: boolean;
}) {
  return (
    <div className="flex flex-col">
      {/* GitHub MCP badge */}
      {githubEnabled && (
        <div className="mb-3 flex items-center gap-2 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 dark:border-violet-800 dark:bg-violet-950">
          <Github className="size-4 text-violet-600 dark:text-violet-400" />
          <span className="text-sm font-medium text-violet-700 dark:text-violet-300">
            GitHub MCP connected
          </span>
          <span className="ml-auto rounded-full bg-violet-200 px-2 py-0.5 text-[10px] font-semibold uppercase text-violet-700 dark:bg-violet-800 dark:text-violet-300">
            Active
          </span>
        </div>
      )}

      {steps.map((step, i) => (
        <div key={step.id} className="flex items-start gap-3">
          {/* Icon + connecting line */}
          <div className="flex flex-col items-center">
            {step.status === "active" ? (
              <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-zinc-100 dark:bg-zinc-800">
                <Loader2 className="size-3.5 animate-spin text-zinc-500 dark:text-zinc-400" />
              </div>
            ) : (
              <div className="flex size-6 shrink-0 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-900">
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
              </div>
            )}
            {i < steps.length - 1 && (
              <div className="my-1 h-4 w-px bg-zinc-200 dark:bg-zinc-700" />
            )}
          </div>

          {/* Label + content */}
          <div className="min-w-0 flex-1 pt-0.5">
            {step.content && step.status === "done" ? (
              <details className="group">
                <summary className="flex cursor-pointer list-none items-center gap-1">
                  <span className="text-sm text-zinc-500 dark:text-zinc-400">
                    {step.label}
                  </span>
                  <ChevronDown className="size-3 text-zinc-400 transition-transform group-open:rotate-180 dark:text-zinc-500" />
                </summary>
                <p className="mt-1 text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                  {step.content}
                </p>
              </details>
            ) : (
              <span
                className={`text-sm ${
                  step.status === "active"
                    ? "font-medium text-zinc-800 dark:text-zinc-200"
                    : "text-zinc-500 dark:text-zinc-400"
                }`}
              >
                {step.label}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
