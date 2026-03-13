import { query } from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { validateCsvStructure } from "@/lib/csv-validation";
import type { CsvSemanticResult, FileEvaluation } from "@/lib/types";

const RequestBody = z.object({
  prompt: z.string().min(1),
  csvFiles: z.array(
    z.object({
      filename: z.string(),
      content: z.string(), // base64
    }),
  ),
});

export const maxDuration = 120;

const semanticSchema = {
  type: "object" as const,
  properties: {
    relevant: { type: "boolean" as const, description: "Whether the CSV data is relevant to the original task" },
    explanation: { type: "string" as const, description: "Brief explanation of the assessment" },
    dataQualityScore: { type: "number" as const, description: "Data quality score from 0 to 1" },
  },
  required: ["relevant", "explanation", "dataQualityScore"],
};

function truncateCsvForPrompt(csvContent: string, maxRows = 50): string {
  const lines = csvContent.split("\n").filter((l) => l.trim() !== "");
  if (lines.length <= maxRows + 1) return csvContent;
  return lines.slice(0, maxRows + 1).join("\n") + `\n... (${lines.length - maxRows - 1} more rows truncated)`;
}

async function evaluateSemantic(prompt: string, csvContent: string): Promise<CsvSemanticResult> {
  const truncated = truncateCsvForPrompt(csvContent);

  const agentQuery = query({
    prompt: `You are evaluating whether a CSV dataset is relevant and contains meaningful data for the following task:

TASK: ${prompt}

CSV DATA:
${truncated}

Assess whether:
1. The data is relevant to the task described above
2. The data appears to be real/meaningful (not placeholder, dummy, or lorem ipsum data)
3. The data quality is sufficient for the task

Be strict: if the data is clearly fabricated, irrelevant, or nonsensical, mark it as not relevant.`,
    options: {
      allowedTools: [],
      maxTurns: 2,
      maxBudgetUsd: 0.05,
      model: "claude-haiku-4-5-20251001",
      permissionMode: "dontAsk",
      outputFormat: {
        type: "json_schema",
        schema: semanticSchema,
      },
    },
  });

  for await (const message of agentQuery) {
    if (message.type === "result") {
      if (message.subtype === "success") {
        // Try structured_output first
        if (message.structured_output) {
          return message.structured_output as CsvSemanticResult;
        }
        // Fallback: parse the result string as JSON
        if ("result" in message && typeof message.result === "string") {
          try {
            return JSON.parse(message.result) as CsvSemanticResult;
          } catch {
            // Could not parse result as JSON
          }
        }
        return { relevant: false, explanation: "Evaluation agent returned no structured output", dataQualityScore: 0 };
      }
      // Error subtypes
      const errorsList = "errors" in message && Array.isArray(message.errors) ? message.errors as string[] : [];
      const errorDetail = errorsList.length > 0 ? errorsList.join("; ") : message.subtype;
      console.error("[evaluate] Agent result error:", JSON.stringify({ subtype: message.subtype, errors: errorsList }));
      return { relevant: false, explanation: `Evaluation failed (${message.subtype}): ${errorDetail}`, dataQualityScore: 0 };
    }
  }

  return { relevant: false, explanation: "Evaluation did not complete", dataQualityScore: 0 };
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

  const { prompt, csvFiles } = parsed.data;
  const startTime = Date.now();

  try {
    const evaluations: FileEvaluation[] = await Promise.all(
      csvFiles.map(async (file) => {
        const csvContent = Buffer.from(file.content, "base64").toString("utf-8");
        const structural = validateCsvStructure(csvContent);

        // If structural check fails critically, skip semantic
        if (!structural.parseable || structural.rowCount === 0) {
          return { filename: file.filename, pass: false, structural, semantic: null };
        }

        const semantic = await evaluateSemantic(prompt, csvContent);
        const pass = structural.hasHeaders && semantic.relevant && semantic.dataQualityScore >= 0.5;

        return { filename: file.filename, pass, structural, semantic };
      }),
    );

    const overallPass = evaluations.length > 0 && evaluations.every((e) => e.pass);

    return Response.json({
      success: true,
      evaluations,
      overallPass,
      usage: {
        duration_ms: Date.now() - startTime,
      },
    });
  } catch (error) {
    return Response.json(
      { success: false, error: error instanceof Error ? error.message : "Evaluation failed" },
      { status: 500 },
    );
  }
}
