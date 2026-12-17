import "server-only";

import {
  createCipheriv,
  createDecipheriv,
  createHash,
  hkdfSync,
  randomBytes,
} from "node:crypto";
import { ValidationError } from "@/lib/errors";

const ENVELOPE_VERSION = "v1";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const HKDF_SALT = Buffer.from("property-erp-biometric-salt-v1", "utf8");
const HKDF_INFO = Buffer.from("aes-256-gcm-template-key", "utf8");

function resolveEncryptionKey(): Buffer {
  const dedicated = process.env.BIOMETRIC_ENCRYPTION_KEY?.trim();
  if (dedicated) {
    if (/^[0-9a-fA-F]{64}$/.test(dedicated)) {
      return Buffer.from(dedicated, "hex");
    }
    const b64 = Buffer.from(dedicated, "base64");
    if (b64.length === KEY_BYTES) {
      return b64;
    }
    return Buffer.from(
      hkdfSync("sha256", Buffer.from(dedicated, "utf8"), HKDF_SALT, HKDF_INFO, KEY_BYTES),
    );
  }

  const authSecret = process.env.BETTER_AUTH_SECRET?.trim();
  if (authSecret && authSecret.length >= 16) {
    return Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from(authSecret, "utf8"),
        HKDF_SALT,
        HKDF_INFO,
        KEY_BYTES,
      ),
    );
  }

  if (process.env.NODE_ENV === "test") {
    return Buffer.from(
      hkdfSync(
        "sha256",
        Buffer.from("vitest-ephemeral-biometric-secret-key", "utf8"),
        HKDF_SALT,
        HKDF_INFO,
        KEY_BYTES,
      ),
    );
  }

  throw new Error(
    "BIOMETRIC_ENCRYPTION_KEY or BETTER_AUTH_SECRET must be set to encrypt biometric templates.",
  );
}

export function normalizeBase64(input: string): string {
  return input.replace(/\s+/g, "").trim();
}

export function validateIsoTemplateBase64(
  templateBase64: string,
  templateFormat: string = "ISO_19794_2",
): { normalized: string; bytes: Buffer } {
  const normalized = normalizeBase64(templateBase64);
  if (
    !normalized ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(normalized) ||
    normalized.length % 4 !== 0
  ) {
    throw new ValidationError("Biometric template is not valid Base64.");
  }

  const bytes = Buffer.from(normalized, "base64");
  if (bytes.length < 32 || bytes.length > 4096) {
    throw new ValidationError(
      `Biometric template size (${bytes.length} bytes) is outside valid bounds (32–4096 bytes).`,
    );
  }

  if (templateFormat === "ISO_19794_2") {
    // ISO/IEC 19794-2 FMR records begin with magic header "FMR" (0x46 0x4D 0x52).
    if (bytes[0] !== 0x46 || bytes[1] !== 0x4d || bytes[2] !== 0x52) {
      throw new ValidationError(
        "Biometric template must be a valid ISO 19794-2 (FMR) record.",
      );
    }
  }

  return { normalized, bytes };
}

export function hashBiometricTemplate(templateBase64: string): string {
  const normalized = normalizeBase64(templateBase64);
  const bytes = Buffer.from(normalized, "base64");
  if (bytes.length === 0) {
    throw new ValidationError("Biometric template cannot be empty.");
  }
  return createHash("sha256").update(bytes).digest("hex");
}

export function encryptBiometricTemplate(templateBase64: string): string {
  const normalized = normalizeBase64(templateBase64);
  const key = resolveEncryptionKey();
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(normalized, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    ENVELOPE_VERSION,
    iv.toString("base64"),
    tag.toString("base64"),
    ciphertext.toString("base64"),
  ].join(":");
}

export function decryptBiometricTemplate(envelope: string): string {
  const parts = envelope.split(":");
  if (parts.length !== 4 || parts[0] !== ENVELOPE_VERSION) {
    throw new ValidationError(
      "Stored biometric template has an invalid envelope format.",
    );
  }
  const [, ivB64, tagB64, ciphertextB64] = parts;
  if (!ivB64 || !tagB64 || !ciphertextB64) {
    throw new ValidationError("Stored biometric template envelope is incomplete.");
  }

  const key = resolveEncryptionKey();
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const ciphertext = Buffer.from(ciphertextB64, "base64");

  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    return plaintext.toString("utf8");
  } catch {
    throw new ValidationError(
      "Biometric template integrity check failed (encryption key mismatch or tampered record).",
    );
  }
}

export function generateChallengeNonce(): string {
  return randomBytes(32).toString("hex");
}
