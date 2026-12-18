import "server-only";

import type { UserRole } from "@/db/schema/enums";
import { ValidationError } from "@/lib/errors";
import { parseSpreadsheetBuffer, validateFileSize } from "./excel";
import { loadImportContext } from "./queries";
import { detectHeaderMappingDetailed } from "./validation";

function assertSpreadsheetName(fileName: string): void {
  const lowerName = fileName.toLowerCase();
  if (lowerName.endsWith(".xls")) {
    throw new ValidationError(
      "Legacy .xls binary spreadsheets are not supported. Please re-save as .xlsx or .csv.",
    );
  }
  if (!lowerName.endsWith(".xlsx") && !lowerName.endsWith(".csv")) {
    throw new ValidationError("File must be a .xlsx or .csv document.");
  }
}

export function readUploadFromFormData(formData: FormData): {
  fileName: string;
  size: number;
  blob: Blob;
  sheetName?: string;
} {
  const file = formData.get("file");
  if (!file || typeof file === "string" || typeof file.arrayBuffer !== "function") {
    throw new ValidationError("No valid spreadsheet file provided.");
  }

  const blob = file as Blob;
  const named = file as Blob & { name?: unknown };
  const fileName =
    typeof named.name === "string" && named.name.trim()
      ? named.name.trim()
      : "upload.xlsx";

  assertSpreadsheetName(fileName);
  try {
    validateFileSize(blob.size);
  } catch (err) {
    throw new ValidationError(
      err instanceof Error ? err.message : "File exceeds maximum allowed size.",
    );
  }

  const preferredSheetRaw = String(formData.get("sheetName") ?? "").trim();
  const preferredSheet =
    preferredSheetRaw && preferredSheetRaw.length <= 80 ? preferredSheetRaw : undefined;

  return { fileName, size: blob.size, blob, sheetName: preferredSheet };
}

export async function parseUploadedSpreadsheet(args: {
  fileName: string;
  buffer: Buffer;
  sheetName?: string;
  role: UserRole;
}) {
  const parsed = await parseSpreadsheetBuffer(args.buffer, args.fileName, {
    sheetName: args.sheetName,
  });
  const sampleRow = parsed.rawRows[0] ?? {};
  const detected = detectHeaderMappingDetailed(parsed.headers, sampleRow);
  const context = await loadImportContext(args.role);

  return {
    fileName: parsed.fileName,
    sheetName: parsed.sheetName,
    sheetNames: parsed.sheetNames,
    headers: parsed.headers,
    rawRows: parsed.rawRows,
    totalRows: parsed.totalRows,
    headerRow: parsed.headerRow,
    dataRows: parsed.dataRows,
    blankSkipped: parsed.blankSkipped,
    summarySkipped: parsed.summarySkipped,
    mapping: detected.mapping,
    mappingFields: detected.fields,
    context,
  };
}

export type ParsedUploadResult = Awaited<ReturnType<typeof parseUploadedSpreadsheet>>;
