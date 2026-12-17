import { CLIENT_DOCUMENTS_BUCKET, thumbnailStoragePath } from "../constants";
import { getSupabaseServer } from "@/lib/supabase-server";

export type EmbeddedImage = {
  dataUrl: string;
  mimeType: string;
};

const MAX_EDGE = 800;
const FULL_EDGE = 1600;

async function downscale(
  buffer: Buffer,
  mime: string,
  maxEdge = MAX_EDGE,
): Promise<{ buffer: Buffer; mime: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const image = sharp(buffer, { failOn: "none" }).rotate();
    const meta = await image.metadata();
    const width = meta.width ?? 0;
    const height = meta.height ?? 0;
    const needsResize = Math.max(width, height) > maxEdge;
    const isJpeg = mime === "image/jpeg";
    if (width === 0 || height === 0) {
      return { buffer, mime };
    }
    if (!needsResize && isJpeg && buffer.length <= 250_000) {
      const oriented = await image.jpeg({ quality: 85 }).toBuffer();
      return { buffer: oriented, mime: "image/jpeg" };
    }
    const resized = await image
      .resize({
        width: maxEdge,
        height: maxEdge,
        fit: "inside",
        withoutEnlargement: true,
      })
      .jpeg({ quality: 80 })
      .toBuffer();
    return { buffer: resized, mime: "image/jpeg" };
  } catch {
    return { buffer, mime };
  }
}

async function downloadImage(
  storagePath: string,
  maxEdge = MAX_EDGE,
): Promise<EmbeddedImage | null> {
  const supabase = getSupabaseServer();
  const { data, error } = await supabase.storage
    .from(CLIENT_DOCUMENTS_BUCKET)
    .download(storagePath);
  if (error || !data) return null;
  if (data.type === "application/pdf") return null;
  const raw = Buffer.from(await data.arrayBuffer());
  const { buffer, mime } = await downscale(raw, data.type || "image/jpeg", maxEdge);
  return { dataUrl: `data:${mime};base64,${buffer.toString("base64")}`, mimeType: mime };
}

export async function embedStorageImage(
  storagePath: string,
  opts?: { full?: boolean },
): Promise<EmbeddedImage | null> {
  if (opts?.full) return downloadImage(storagePath, FULL_EDGE);
  const thumb = await downloadImage(thumbnailStoragePath(storagePath));
  if (thumb) return thumb;
  return downloadImage(storagePath);
}
