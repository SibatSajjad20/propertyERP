import ExcelJS from "exceljs";
import {
  safeSpreadsheetKey,
  sanitizeSpreadsheetText,
  sanitizeSpreadsheetValue,
} from "@/lib/spreadsheet-sanitize";
import { isSummaryOrBlankRow } from "./cleaning";
import {
  IMPORT_MAX_COLS,
  IMPORT_MAX_FILE_BYTES,
  IMPORT_MAX_ROWS,
  IMPORT_MAX_WORKSHEET_ROWS,
} from "./types";
import type { ParsedSpreadsheet, ValidatedImportRow } from "./types";
import { scoreHeaderRow } from "./validation";

export function validateFileSize(size: number): void {
  if (size > IMPORT_MAX_FILE_BYTES) {
    throw new Error(
      `File size (${(size / (1024 * 1024)).toFixed(2)} MB) exceeds 5 MB limit.`,
    );
  }
}

function cellToPlainText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return String(value).trim();
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString();
  }
  if (typeof value === "object") {
    const obj = value as {
      richText?: Array<{ t?: string; text?: string }>;
      text?: string;
      v?: unknown;
      w?: unknown;
      result?: unknown;
    };
    if (Array.isArray(obj.richText)) {
      return obj.richText
        .map((part) => part.t ?? part.text ?? "")
        .join("")
        .trim();
    }
    if (obj.w !== undefined && obj.w !== null) return String(obj.w).trim();
    if (obj.result !== undefined && obj.result !== null) {
      return cellToPlainText(obj.result);
    }
    if (obj.v !== undefined && obj.v !== null) return cellToPlainText(obj.v);
    if (obj.text) return String(obj.text).trim();
  }
  return String(value).trim();
}

function worksheetToMatrix(worksheet: ExcelJS.Worksheet): unknown[][] {
  const rows: unknown[][] = [];
  const maxRow = worksheet.rowCount;
  if (maxRow > IMPORT_MAX_WORKSHEET_ROWS) {
    throw new Error(
      `Spreadsheet has too many rows (${maxRow}). Cap is ${IMPORT_MAX_WORKSHEET_ROWS}.`,
    );
  }
  for (let r = 1; r <= maxRow; r++) {
    const row = worksheet.getRow(r);
    const values = row.values;
    if (!Array.isArray(values) || values.length <= 1) {
      rows.push([]);
      continue;
    }
    if (values.length - 1 > IMPORT_MAX_COLS) {
      throw new Error(
        `Spreadsheet has too many columns (${values.length - 1}). Cap is ${IMPORT_MAX_COLS}.`,
      );
    }
    const line: unknown[] = [];
    for (let c = 1; c < values.length; c++) {
      line.push(cellToPlainText(values[c]));
    }
    rows.push(line);
  }
  if (rows.length > IMPORT_MAX_ROWS + 20) {
    throw new Error(`Spreadsheet exceeds ${IMPORT_MAX_ROWS} data rows.`);
  }
  return rows;
}

function parseCsvToMatrix(rawText: string): unknown[][] {
  const text = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field.trim());
      field = "";
    } else if (ch === "\r") {
      if (text[i + 1] === "\n") i++;
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field.trim());
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    rows.push(row);
  }
  return rows;
}

function pickHeaderRow(rows: unknown[][]): { index: number; score: number } {
  let best = { index: 0, score: -1 };
  const scan = Math.min(rows.length, 25);
  for (let i = 0; i < scan; i++) {
    const row = rows[i];
    if (!row) continue;
    const score = scoreHeaderRow(row);
    if (score > best.score) {
      best = { index: i, score };
    }
  }
  if (best.score < 3) {
    for (let i = 0; i < Math.min(rows.length, 10); i++) {
      const row = rows[i];
      if (!Array.isArray(row)) continue;
      const stringCells = row.filter((c) => String(c).trim().length > 0);
      if (stringCells.length >= 2) {
        return { index: i, score: 1 };
      }
    }
  }
  return best.score >= 0 ? best : { index: 0, score: 0 };
}

function uniqueHeaders(rawHeaders: string[]): string[] {
  const headers: string[] = [];
  const headerCounts = new Map<string, number>();
  for (const h of rawHeaders) {
    const count = (headerCounts.get(h) ?? 0) + 1;
    headerCounts.set(h, count);
    headers.push(count > 1 ? `${h}_${count}` : h);
  }
  return headers;
}

export function parseSheetMatrix(
  rows: unknown[][],
  fileName: string,
  sheetName: string,
  sheetNames: string[],
): ParsedSpreadsheet {
  if (rows.length === 0) {
    throw new Error("Spreadsheet contains no data rows.");
  }

  const headerPick = pickHeaderRow(rows);
  const headerRowCells = (rows[headerPick.index] ?? []) as unknown[];
  const rawHeaders = headerRowCells.map((h, idx) => {
    const text = cellToPlainText(h);
    return text !== "" ? text : `Column_${idx + 1}`;
  });
  const headers = uniqueHeaders(rawHeaders);

  const rawRows: Record<string, unknown>[] = [];
  let blankSkipped = 0;
  let summarySkipped = 0;

  for (let i = headerPick.index + 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) {
      blankSkipped += 1;
      continue;
    }
    const hasValues = row.some((c) => cellToPlainText(c) !== "");
    if (!hasValues) {
      blankSkipped += 1;
      continue;
    }

    // Plain objects only — Server Actions / RSC cannot serialize Object.create(null).
    const rowObj: Record<string, unknown> = {};
    for (let c = 0; c < headers.length; c++) {
      const header = safeSpreadsheetKey(headers[c] ?? "");
      if (!header) continue;
      rowObj[header] = cellToPlainText(row[c]);
    }

    if (isSummaryOrBlankRow(rowObj)) {
      summarySkipped += 1;
    }
    rawRows.push(rowObj);
  }

  return {
    fileName,
    sheetName,
    sheetNames,
    headers,
    rawRows,
    totalRows: rawRows.length,
    headerRow: headerPick.index + 1,
    dataRows: rawRows.length,
    blankSkipped,
    summarySkipped,
  };
}

function sheetPreferenceBonus(name: string): number {
  const lower = name.toLowerCase();
  if (lower.includes("inventory list")) return 40;
  if (lower.includes("inventory")) return 25;
  return 0;
}

export function chooseBestSheet(
  workbook: ExcelJS.Workbook,
  preferredName?: string,
): string {
  const worksheets = workbook.worksheets;
  const names = worksheets.map((ws) => ws.name);
  if (names.length === 0) {
    throw new Error("Spreadsheet contains no sheets.");
  }
  if (preferredName && names.includes(preferredName)) {
    return preferredName;
  }

  let bestName = names[0]!;
  let bestScore = -1;
  for (const worksheet of worksheets) {
    const matrix = worksheetToMatrix(worksheet);
    const header = pickHeaderRow(matrix);
    const score = header.score + sheetPreferenceBonus(worksheet.name);
    if (score > bestScore) {
      bestScore = score;
      bestName = worksheet.name;
    }
  }
  return bestName;
}

export async function parseSpreadsheetBuffer(
  buffer: Buffer,
  fileName: string,
  options: { sheetName?: string } = {},
): Promise<ParsedSpreadsheet> {
  validateFileSize(buffer.length);

  const lower = fileName.toLowerCase();
  if (lower.endsWith(".xls")) {
    throw new Error(
      "Legacy .xls binary spreadsheets are not supported. Please re-save as .xlsx or .csv.",
    );
  }

  if (lower.endsWith(".csv")) {
    const matrix = parseCsvToMatrix(buffer.toString("utf8"));
    return parseSheetMatrix(matrix, fileName, "CSV", ["CSV"]);
  }

  const workbook = new ExcelJS.Workbook();
  // ExcelJS types Buffer from an older @types/node; Node 24 Buffer is Buffer<ArrayBuffer>.
  await workbook.xlsx.load(
    Buffer.from(buffer) as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0],
  );

  const sheetNames = workbook.worksheets.map((ws) => ws.name);
  if (sheetNames.length === 0) {
    throw new Error("Spreadsheet contains no sheets.");
  }

  const sheetName = chooseBestSheet(workbook, options.sheetName);
  const worksheet = workbook.getWorksheet(sheetName);
  if (!worksheet) {
    throw new Error(`Sheet "${sheetName}" could not be read.`);
  }

  return parseSheetMatrix(worksheetToMatrix(worksheet), fileName, sheetName, sheetNames);
}

/**
 * Generates an Excel (.xlsx) workbook containing only the error rows with an inline error reason column.
 * Uses exceljs for formatting.
 */
export async function generateErrorRowsWorkbook(
  headers: string[],
  errorRows: ValidatedImportRow[],
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Sardar's Mall ERP";
  workbook.created = new Date();

  const worksheet = workbook.addWorksheet("Import Errors");

  const columns = [
    ...headers.map((h) => {
      const key = safeSpreadsheetKey(h) ?? "column";
      return {
        header: sanitizeSpreadsheetText(h),
        key,
        width: Math.max(h.length + 4, 14),
      };
    }),
    { header: "Validation Errors", key: "_errors", width: 40 },
    { header: "Validation Warnings", key: "_warnings", width: 35 },
  ];
  worksheet.columns = columns;

  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, color: { argb: "FF0B558B" }, size: 11 };
  headerRow.fill = {
    type: "pattern",
    pattern: "solid",
    fgColor: { argb: "FFE8F0F7" },
  };

  for (const errRow of errorRows) {
    const sanitizedRaw: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(errRow.raw ?? {})) {
      const key = safeSpreadsheetKey(k);
      if (!key) continue;
      sanitizedRaw[key] = sanitizeSpreadsheetValue(v);
    }
    const rowValues: Record<string, unknown> = {
      ...sanitizedRaw,
      _errors: sanitizeSpreadsheetText(errRow.errors.join("; ")),
      _warnings: sanitizeSpreadsheetText(errRow.warnings.join("; ")),
    };
    const row = worksheet.addRow(rowValues);

    if (errRow.errors.length > 0) {
      const errorCell = row.getCell("_errors");
      errorCell.font = { color: { argb: "FF7A2E2A" }, bold: true };
    }
  }

  const buffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
