const FORMULA_TRIGGER_RE = /^[\t\r]*[=+@]|^[\t\r]*-(?!$|(?:\d+(?:\.\d+)?)$)|^\s+[=+\-@]/;

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * by prefixing a leading single quote on strings that start with formula triggers
 * (`=`, `+`, `@`, `\t`, `\r`, or non-numeric `-`), while preserving plain numbers
 * and standalone `-` placeholders.
 */
export function sanitizeSpreadsheetText(value: string): string {
  return FORMULA_TRIGGER_RE.test(value) ? `'${value}` : value;
}

export function sanitizeSpreadsheetValue(value: unknown): unknown {
  if (typeof value === "string") {
    return sanitizeSpreadsheetText(value);
  }
  return value;
}
