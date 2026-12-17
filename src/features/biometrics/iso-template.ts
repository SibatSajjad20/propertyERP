import type { BiometricFinger } from "@/db/schema/enums";

/** NIST / ISO 19794-2 finger position codes. 0 = unknown (typical for HU20-A). */
export const ISO_FINGER_POSITION: Record<BiometricFinger, number> = {
  RIGHT_THUMB: 1,
  RIGHT_INDEX: 2,
  LEFT_THUMB: 6,
  LEFT_INDEX: 7,
};

export const ISO_FINGER_FROM_CODE: Partial<Record<number, BiometricFinger>> = {
  1: "RIGHT_THUMB",
  2: "RIGHT_INDEX",
  6: "LEFT_THUMB",
  7: "LEFT_INDEX",
};

function readU16BE(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] ?? 0) << 8) | (bytes[offset + 1] ?? 0);
}

export interface IsoTemplateInspection {
  minutiaeCount: number;
  isoFingerPosition: number;
  parseTrusted: boolean;
  imageSizeX: number;
  imageSizeY: number;
}

/**
 * Best-effort ISO/IEC 19794-2:2005 Finger Minutiae Record parse.
 * HU20-A usually leaves finger position = 0 (unknown); it does not classify thumb vs index.
 */
export function decodeTemplateBase64(input: string): Uint8Array {
  const normalized = input.replace(/\s+/g, "").trim();
  if (typeof globalThis.atob === "function") {
    const bin = globalThis.atob(normalized);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  return Uint8Array.from(Buffer.from(normalized, "base64"));
}

export function inspectIso19794Template(bytes: Uint8Array): IsoTemplateInspection {
  if (bytes.length < 28 || bytes[0] !== 0x46 || bytes[1] !== 0x4d || bytes[2] !== 0x52) {
    return {
      minutiaeCount: 0,
      isoFingerPosition: 0,
      parseTrusted: false,
      imageSizeX: 0,
      imageSizeY: 0,
    };
  }

  const imageSizeX = readU16BE(bytes, 14);
  const imageSizeY = readU16BE(bytes, 16);
  const views = bytes[22] ?? 0;
  const isoFingerPosition = bytes[24] ?? 0;
  const minutiaeCount = bytes[27] ?? 0;
  const parseTrusted =
    imageSizeX >= 128 &&
    imageSizeX <= 1024 &&
    imageSizeY >= 128 &&
    imageSizeY <= 1024 &&
    views >= 1 &&
    views <= 4 &&
    minutiaeCount <= 80;

  return {
    minutiaeCount: parseTrusted ? minutiaeCount : 0,
    isoFingerPosition: parseTrusted ? isoFingerPosition : 0,
    parseTrusted,
    imageSizeX,
    imageSizeY,
  };
}

export function ridgeCoverageRatio(
  pixels: ArrayLike<number>,
  width: number,
  height: number,
): number {
  const total = width * height;
  if (total <= 0 || pixels.length < total * 4) return 0;
  let dark = 0;
  for (let i = 0; i < total; i += 1) {
    const o = i * 4;
    const luminance =
      0.299 * (pixels[o] ?? 255) +
      0.587 * (pixels[o + 1] ?? 255) +
      0.114 * (pixels[o + 2] ?? 255);
    if (luminance < 210) dark += 1;
  }
  return dark / total;
}
