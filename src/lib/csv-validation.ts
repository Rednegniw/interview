export type CsvStructuralResult = {
  parseable: boolean;
  hasHeaders: boolean;
  rowCount: number;
  columnCount: number;
  emptyValueCount: number;
  issues: string[];
};

// Parses a single CSV line, handling quoted fields with commas
function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (inQuotes) {
      if (char === '"') {
        if (i + 1 < line.length && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        current += char;
      }
    } else {
      if (char === '"') {
        inQuotes = true;
      } else if (char === ",") {
        fields.push(current);
        current = "";
      } else {
        current += char;
      }
    }
  }

  fields.push(current);
  return fields;
}

export function validateCsvStructure(csvContent: string): CsvStructuralResult {
  const issues: string[] = [];

  const lines = csvContent
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .filter((line) => line.trim() !== "");

  if (lines.length === 0) {
    return { parseable: false, hasHeaders: false, rowCount: 0, columnCount: 0, emptyValueCount: 0, issues: ["File is empty"] };
  }

  let parsedRows: string[][];
  try {
    parsedRows = lines.map(parseCsvLine);
  } catch {
    return { parseable: false, hasHeaders: false, rowCount: 0, columnCount: 0, emptyValueCount: 0, issues: ["Failed to parse CSV"] };
  }

  const headerRow = parsedRows[0];
  const columnCount = headerRow.length;
  const dataRows = parsedRows.slice(1);

  // Check for headers (non-empty first row with non-numeric values)
  const hasHeaders = headerRow.some((h) => h.trim() !== "" && isNaN(Number(h.trim())));
  if (!hasHeaders) {
    issues.push("First row does not appear to contain headers");
  }

  if (dataRows.length === 0) {
    issues.push("No data rows found (only header)");
  }

  // Check column consistency
  const inconsistentRows = dataRows.filter((row) => row.length !== columnCount);
  if (inconsistentRows.length > 0) {
    issues.push(`${inconsistentRows.length} row(s) have inconsistent column count (expected ${columnCount})`);
  }

  // Count empty values
  let emptyValueCount = 0;
  for (const row of dataRows) {
    for (const cell of row) {
      if (cell.trim() === "") emptyValueCount++;
    }
  }

  // Check for duplicate headers
  if (hasHeaders) {
    const trimmedHeaders = headerRow.map((h) => h.trim().toLowerCase());
    const seen = new Set<string>();
    for (const h of trimmedHeaders) {
      if (h && seen.has(h)) {
        issues.push(`Duplicate header: "${h}"`);
      }
      seen.add(h);
    }
  }

  // Check for all-empty columns
  for (let col = 0; col < columnCount; col++) {
    const allEmpty = dataRows.every((row) => !row[col] || row[col].trim() === "");
    if (allEmpty && dataRows.length > 0) {
      const colName = hasHeaders ? headerRow[col] : `Column ${col + 1}`;
      issues.push(`Column "${colName}" is entirely empty`);
    }
  }

  return {
    parseable: true,
    hasHeaders,
    rowCount: dataRows.length,
    columnCount,
    emptyValueCount,
    issues,
  };
}
