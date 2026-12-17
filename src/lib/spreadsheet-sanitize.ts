const FORMULA_TRIGGER_RE =
  /^[\t\r\n]*[=+@]|^[\t\r\n]*-(?!$|(?:\d+(?:\.\d+)?)$)|^\s+[=+\-@]/;

const DANGEROUS_OBJECT_KEYS = new Set(["formula", "sharedFormula", "result"]);

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel DDE & formula evaluation)
 * by prefixing a leading single quote on strings that start with formula triggers
 * (`=`, `+`, `@`, `\t`, `\r`, `\n`, or non-numeric `-`), while preserving plain numbers
 * and standalone `-` placeholders.
 */
export function sanitizeSpreadsheetText(value: string): string {
  return FORMULA_TRIGGER_RE.test(value) ? `'${value}` : value;
}

export function sanitizeSpreadsheetValue(
  value: unknown,
): string | number | boolean | null {
  if (value == null) return null;
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "string") {
    return sanitizeSpreadsheetText(value);
  }
  if (typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const keys = Object.keys(obj);
    if (keys.some((k) => DANGEROUS_OBJECT_KEYS.has(k))) {
      return sanitizeSpreadsheetText(
        String(obj.result ?? obj.formula ?? obj.sharedFormula ?? ""),
      );
    }
    if ("text" in obj && typeof obj.text === "string") {
      return sanitizeSpreadsheetText(obj.text);
    }
    return sanitizeSpreadsheetText(JSON.stringify(value));
  }
  return sanitizeSpreadsheetText(String(value));
}

export function safeSpreadsheetKey(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === "__proto__" || lower === "constructor" || lower === "prototype") {
    return null;
  }
  return sanitizeSpreadsheetText(trimmed);
}
