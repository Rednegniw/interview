import { query } from "@anthropic-ai/claude-agent-sdk";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { z } from "zod";
import type { SSEEvent } from "@/lib/types";

const RequestBody = z.object({
  prompt: z.string().min(1),
  schema: z.record(z.string(), z.unknown()),
  githubEnabled: z.boolean().optional(),
});

export const maxDuration = 120;

const MIME_TYPES: Record<string, string> = {
  ".csv": "text/csv",
  ".json": "application/json",
  ".txt": "text/plain",
  ".md": "text/markdown",
  ".html": "text/html",
  ".xml": "application/xml",
  ".pdf": "application/pdf",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".zip": "application/zip",
  ".tsv": "text/tab-separated-values",
};

const TOOL_LABELS: Record<string, string> = {
  WebSearch: "Searching the web",
  WebFetch: "Reading webpage",
  Read: "Reading file",
  Write: "Writing file",
  Bash: "Running command",
  Grep: "Searching code",
  Glob: "Finding files",
  StructuredOutput: "Formatting result",
  ToolSearch: "Preparing tools",
};

async function collectOutputFiles(dir: string) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const fileEntries = entries.filter((e) => e.isFile());

  return Promise.all(
    fileEntries.map(async (entry) => {
      const buffer = await fs.readFile(path.join(dir, entry.name));
      const ext = path.extname(entry.name).toLowerCase();
      return {
        filename: entry.name,
        content: buffer.toString("base64"),
        mimeType: MIME_TYPES[ext] ?? "application/octet-stream",
        size: buffer.length,
      };
    }),
  );
}

function createEmitter(writer: WritableStreamDefaultWriter<Uint8Array>, encoder: TextEncoder) {
  const emit = (event: SSEEvent) => writer.write(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
  let stepCounter = 0;

  async function emitStep(label: string, status: "active" | "done", id?: string) {
    const stepId = id ?? `step-${++stepCounter}`;
    await emit({ type: "step", id: stepId, label, status });
    return stepId;
  }

  return { emit, emitStep };
}

async function runAgentStream(
  writer: WritableStreamDefaultWriter<Uint8Array>,
  encoder: TextEncoder,
  prompt: string,
  schema: Record<string, unknown>,
  outputDir: string,
) {
  const { emit, emitStep } = createEmitter(writer, encoder);

  try {
    const agentQuery = query({
      prompt: `${prompt}\n\nIMPORTANT: If you produce any output files (CSVs, reports, data files, etc.), write them to your current working directory using the Write tool.`,
      options: {
        cwd: outputDir,
        outputFormat: {
          type: "json_schema",
          schema,
        },
        allowedTools: ["Read", "Glob", "Grep", "WebSearch", "WebFetch", "Write", "Bash"],
        permissionMode: "dontAsk",
        maxTurns: 10,
        maxBudgetUsd: 0.5,
        sandbox: {
          enabled: true,
          autoAllowBashIfSandboxed: true,
          filesystem: {
            allowWrite: [outputDir],
          },
        },
      },
    });

    let activeStepId: string | null = null;

    async function finishActiveStep(content?: string) {
      if (!activeStepId) return;
      await emit({
        type: "step",
        id: activeStepId,
        label: "",
        status: "done",
        ...(content ? { content } : {}),
      });
      activeStepId = null;
    }

    for await (const message of agentQuery) {
      if (message.type === "system" && "subtype" in message && message.subtype === "init") {
        // Agent started, show thinking
        activeStepId = await emitStep("Thinking", "active");
      } else if (message.type === "assistant" && "message" in message) {
        // Extract content blocks from the assistant message
        type ContentBlock = { type: string; name?: string; id?: string; text?: string; thinking?: string };
        const content = (message.message as { content: ContentBlock[] }).content;
        const toolUseBlocks = content.filter((block) => block.type === "tool_use");

        // Extract thinking/text content for the active thinking step
        const thinkingText = content
          .filter((block) => block.type === "thinking" || block.type === "text")
          .map((block) => block.thinking ?? block.text ?? "")
          .filter(Boolean)
          .join("\n");

        if (toolUseBlocks.length > 0) {
          // Mark previous thinking step done with its content
          await finishActiveStep(thinkingText || undefined);

          for (const block of toolUseBlocks) {
            const toolName = block.name ?? "Unknown tool";
            const label = TOOL_LABELS[toolName] ?? toolName;
            const id = await emitStep(label, "active");
            await emitStep(label, "done", id);
          }

          // After tool use, the next turn will involve thinking again
          activeStepId = await emitStep("Thinking", "active");
        } else {
          // Pure text response (no tools), mark thinking done with content
          await finishActiveStep(thinkingText || undefined);
        }
      } else if (message.type === "result") {
        await finishActiveStep();

        const outputFiles = await collectOutputFiles(outputDir);

        if (
          message.subtype === "success" &&
          "structured_output" in message &&
          message.structured_output
        ) {
          await emit({
            type: "result",
            success: true,
            data: message.structured_output,
            files: outputFiles,
            usage: {
              total_cost_usd: message.total_cost_usd,
              num_turns: message.num_turns,
              duration_ms: message.duration_ms,
            },
          });
        } else {
          const errorMessage =
            message.subtype === "error_max_structured_output_retries"
              ? "Agent could not produce valid structured output after retries"
              : message.subtype === "error_max_turns"
                ? "Agent exceeded maximum turns"
                : message.subtype === "error_max_budget_usd"
                  ? "Agent exceeded budget limit"
                  : `Agent execution error: ${message.subtype}`;

          await emit({
            type: "result",
            success: false,
            error: errorMessage,
            files: outputFiles,
            details: "errors" in message ? message.errors : undefined,
          });
        }

        return;
      }
    }

    // Stream ended without result
    await emit({
      type: "error",
      message: "Agent completed without producing a result",
    });
  } catch (error) {
    await emit({
      type: "error",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  } finally {
    await fs.rm(outputDir, { recursive: true, force: true }).catch(() => {});
    await writer.close().catch(() => {});
  }
}

export async function POST(request: Request) {
  const body = await request.json();
  const parsed = RequestBody.safeParse(body);

  if (!parsed.success) {
    return Response.json(
      { success: false, error: "Invalid request body", details: parsed.error.flatten() },
      { status: 400 },
    );
  }

  const { prompt, schema } = parsed.data;
  const outputDir = await fs.mkdtemp(path.join(os.tmpdir(), "agent-"));
  const encoder = new TextEncoder();

  const { readable, writable } = new TransformStream();
  const writer = writable.getWriter();

  // Run the agent in background - don't await, let it stream
  runAgentStream(writer, encoder, prompt, schema, outputDir).catch(console.error);

  return new Response(readable, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
    },
  });
}
