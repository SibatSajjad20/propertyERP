import "server-only";

import { getSupabaseServer, isStorageConfigured } from "@/lib/supabase-server";
import { CLIENT_DOCUMENTS_BUCKET, SIGNED_READ_SECONDS } from "./constants";
import { isValidPaymentProofPath } from "./storage-paths";

export async function createSignedPaymentProofUrls(
  storagePaths: Array<string | null | undefined>,
): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  if (!isStorageConfigured()) return result;

  const uniquePaths = Array.from(
    new Set(
      storagePaths.filter(
        (p): p is string => typeof p === "string" && isValidPaymentProofPath(p),
      ),
    ),
  );
  if (uniquePaths.length === 0) return result;

  const supabase = getSupabaseServer();
  const { data, error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .createSignedUrls(uniquePaths, SIGNED_READ_SECONDS);

  if (error || !data) return result;

  for (const item of data) {
    if (item.path && item.signedUrl) {
      result.set(item.path, item.signedUrl);
    }
  }
  return result;
}
