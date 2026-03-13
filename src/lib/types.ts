export type OutputFile = {
  filename: string;
  content: string;
  mimeType: string;
  size: number;
};

export type TimelineStep = {
  type: "step";
  id: string;
  label: string;
  status: "active" | "done";
  content?: string;
};

export type TimelineResult = {
  type: "result";
  success: boolean;
  data?: unknown;
  files?: OutputFile[];
  error?: string;
  details?: unknown;
  usage?: {
    total_cost_usd: number;
    num_turns: number;
    duration_ms: number;
  };
};

export type TimelineError = {
  type: "error";
  message: string;
};

export type SSEEvent = TimelineStep | TimelineResult | TimelineError;

// Shared types for CSV evaluation (used by both the evaluate API and the client)
export type CsvSemanticResult = {
  relevant: boolean;
  explanation: string;
  dataQualityScore: number;
};

export type FileEvaluation = {
  filename: string;
  pass: boolean;
  structural: {
    parseable: boolean;
    hasHeaders: boolean;
    rowCount: number;
    columnCount: number;
    emptyValueCount: number;
    issues: string[];
  };
  semantic: CsvSemanticResult | null;
};

export type EvaluationResult = {
  success: boolean;
  evaluations: FileEvaluation[];
  overallPass: boolean;
  skipped?: boolean;
  error?: string;
  usage?: { duration_ms: number };
};

// Step type used by timeline UI (TimelineStep without the SSE `type` discriminator)
export type Step = {
  id: string;
  label: string;
  status: "active" | "done";
  content?: string;
};
