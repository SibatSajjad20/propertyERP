/**
 * Strips path separators, quotes, CR/LF, and non-ASCII/special characters
 * from a Content-Disposition filename so user or DB values cannot inject
 * HTTP header parameters or break download names.
 */
export function sanitizeDownloadFilename(name: string, fallback = "download"): string {
  const cleaned = name
    .replace(/[\r\n"]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return cleaned || fallback;
}
