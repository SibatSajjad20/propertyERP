"use client";

import {
  SECUGEN_DEFAULT_ENDPOINTS,
  SECUGEN_ENDPOINT_STORAGE_KEY,
  SECUGEN_ERROR_MESSAGES,
} from "./constants";
import { ridgeCoverageRatio } from "./iso-template";

export interface SecuGenCaptureResult {
  ErrorCode: number;
  Manufacturer?: string;
  Model?: string;
  SerialNumber?: string;
  ImageWidth?: number;
  ImageHeight?: number;
  ImageDPI?: number;
  ImageQuality?: number;
  NFIQ?: number;
  ImageDataBase64?: string;
  BMPBase64?: string;
  TemplateBase64?: string;
}

export interface SecuGenMatchResult {
  ErrorCode: number;
  MatchingScore?: number;
}

export class SecuGenConnectionError extends Error {
  endpoint: string;
  constructor(message: string, endpoint: string) {
    super(message);
    this.name = "SecuGenConnectionError";
    this.endpoint = endpoint;
  }
}

export class SecuGenDeviceError extends Error {
  code: number;
  constructor(code: number, fallback?: string) {
    super(
      SECUGEN_ERROR_MESSAGES[code] ?? fallback ?? `SecuGen WebAPI error (code ${code}).`,
    );
    this.name = "SecuGenDeviceError";
    this.code = code;
  }
}

export function getPreferredSecuGenEndpoint(): string {
  if (typeof window === "undefined") return SECUGEN_DEFAULT_ENDPOINTS[0];
  try {
    const saved = window.localStorage.getItem(SECUGEN_ENDPOINT_STORAGE_KEY);
    if (saved && /^https?:\/\/(localhost|127\.0\.0\.1):\d{2,5}$/i.test(saved)) {
      return saved;
    }
  } catch {
    // Ignore storage access failures.
  }
  return SECUGEN_DEFAULT_ENDPOINTS[0];
}

export function setPreferredSecuGenEndpoint(endpoint: string) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(SECUGEN_ENDPOINT_STORAGE_KEY, endpoint);
  } catch {
    // Ignore storage access failures.
  }
}

function getLicenseString(): string {
  return (process.env.NEXT_PUBLIC_SECUGEN_LICSTR ?? "").trim();
}

async function postSecuGen<T>(
  path: string,
  params: Record<string, string | number>,
  timeoutMs = 15000,
): Promise<{ data: T; endpoint: string }> {
  const preferred = getPreferredSecuGenEndpoint();
  const candidates = [
    preferred,
    ...SECUGEN_DEFAULT_ENDPOINTS.filter((ep) => ep !== preferred),
  ];

  const body = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    body.set(k, String(v));
  }

  let lastErr: unknown = null;
  for (const base of candidates) {
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${path}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8",
        },
        body: body.toString(),
        signal: controller.signal,
      });
      window.clearTimeout(timer);
      if (!res.ok) {
        throw new SecuGenConnectionError(
          `SecuGen WebAPI returned HTTP ${res.status} from ${base}.`,
          base,
        );
      }
      const json = (await res.json()) as T;
      setPreferredSecuGenEndpoint(base);
      return { data: json, endpoint: base };
    } catch (err) {
      window.clearTimeout(timer);
      lastErr = err;
    }
  }

  const msg =
    lastErr instanceof DOMException && lastErr.name === "AbortError"
      ? "Timed out waiting for SecuGen WebAPI on this PC."
      : `Could not reach SecuGen WebAPI (${candidates.join(" or ")}). Make sure SecuGen WebAPI is running and you have accepted its local HTTPS certificate.`;
  throw new SecuGenConnectionError(msg, candidates[0]!);
}

export async function captureSecuGenFingerprint(opts?: {
  timeoutMs?: number;
  minQuality?: number;
}): Promise<SecuGenCaptureResult & { endpoint: string }> {
  const timeoutMs = opts?.timeoutMs ?? 10000;
  const minQuality = opts?.minQuality ?? 50;
  const licstr = getLicenseString();

  const payload: Record<string, string | number> = {
    Timeout: timeoutMs,
    Quality: minQuality,
    TemplateFormat: "ISO",
    ImageWSQRate: "0.75",
  };
  if (licstr) {
    payload.licstr = licstr;
  }

  const { data, endpoint } = await postSecuGen<SecuGenCaptureResult>(
    "/SGIFPCapture",
    payload,
    timeoutMs + 5000,
  );

  if (data.ErrorCode !== 0) {
    throw new SecuGenDeviceError(data.ErrorCode);
  }
  if (!data.TemplateBase64 || !data.BMPBase64) {
    throw new SecuGenDeviceError(
      57,
      "Scanner returned an empty fingerprint image or template. Please try again.",
    );
  }

  return { ...data, endpoint };
}

export async function matchSecuGenTemplates(opts: {
  template1: string;
  template2: string;
}): Promise<number> {
  const licstr = getLicenseString();
  const payload: Record<string, string | number> = {
    Template1: opts.template1,
    Template2: opts.template2,
    TemplateFormat: "ISO",
  };
  if (licstr) {
    payload.licstr = licstr;
  }

  const { data } = await postSecuGen<SecuGenMatchResult>(
    "/SGIMatchScore",
    payload,
    10000,
  );

  if (data.ErrorCode !== 0) {
    throw new SecuGenDeviceError(data.ErrorCode);
  }

  return Number(data.MatchingScore ?? 0);
}

export async function bmpBase64ToPngFile(
  bmpBase64: string,
  fileName = `thumb-impression-${Date.now()}.png`,
): Promise<{ file: File; previewDataUrl: string; ridgeCoverage: number }> {
  const src = `data:image/bmp;base64,${bmpBase64}`;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("Could not decode fingerprint bitmap."));
    el.src = src;
  });

  const canvas = document.createElement("canvas");
  canvas.width = img.naturalWidth || 300;
  canvas.height = img.naturalHeight || 400;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas context is unavailable in this browser.");
  }
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0);

  const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const ridgeCoverage = ridgeCoverageRatio(imageData.data, canvas.width, canvas.height);

  const previewDataUrl = canvas.toDataURL("image/png");
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Could not encode PNG image."))),
      "image/png",
    );
  });

  const file = new File([blob], fileName, {
    type: "image/png",
    lastModified: Date.now(),
  });
  return { file, previewDataUrl, ridgeCoverage };
}
