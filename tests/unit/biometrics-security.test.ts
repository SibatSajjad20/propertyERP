import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  MATCH_SCORE_THRESHOLD,
  MAX_ENROLL_NFIQ,
  MIN_ENROLL_MINUTIAE,
  MIN_ENROLL_QUALITY,
  MIN_ENROLL_RIDGE_COVERAGE,
  MIN_OVERRIDE_REASON_LEN,
  MIN_VERIFY_QUALITY,
  SECUGEN_DEFAULT_ENDPOINTS,
  VERIFY_MAX_FAILURES,
} from "@/features/biometrics/constants";
import {
  inspectIso19794Template,
  ridgeCoverageRatio,
} from "@/features/biometrics/iso-template";
import {
  decryptBiometricTemplate,
  encryptBiometricTemplate,
  hashBiometricTemplate,
  validateIsoTemplateBase64,
} from "@/features/biometrics/crypto";
import {
  assertBiometricVerifyAllowed,
  biometricVerifyLimitKey,
  clearBiometricVerifyFailures,
  evaluateBiometricVerifyRateLimit,
  recordBiometricVerifyFailure,
  recordFailedBiometricVerifyAttempt,
  resetBiometricVerifyRateLimitForTests,
} from "@/features/biometrics/rate-limit";
import {
  completeBiometricChallengeSchema,
  enrollBiometricSchema,
  approveClientDocumentsSchema,
  deviceSerialSchema,
} from "@/features/biometrics/schema";
import { can } from "@/lib/permissions";

function isoTemplateBase64(seed = 1): string {
  const buf = Buffer.alloc(64, seed);
  buf[0] = 0x46;
  buf[1] = 0x4d;
  buf[2] = 0x52;
  return buf.toString("base64");
}

const CLIENT_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const KIN_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

describe("ISO template crypto", () => {
  it("accepts FMR records and rejects non-ISO payloads", () => {
    const ok = isoTemplateBase64(7);
    const parsed = validateIsoTemplateBase64(ok, "ISO_19794_2");
    expect(parsed.bytes[0]).toBe(0x46);
    expect(parsed.bytes.length).toBeGreaterThanOrEqual(32);

    expect(() =>
      validateIsoTemplateBase64(
        Buffer.from("not-an-fmr-template-bytes-here!!").toString("base64"),
      ),
    ).toThrow(/ISO 19794-2/i);

    expect(() => validateIsoTemplateBase64("%%%")).toThrow(/Base64/);
  });

  it("round-trips AES-256-GCM envelopes and detects tampering", () => {
    const original = isoTemplateBase64(11);
    const envelope = encryptBiometricTemplate(original);
    expect(envelope.startsWith("v1:")).toBe(true);
    expect(decryptBiometricTemplate(envelope)).toBe(original.replace(/\s+/g, "").trim());
    const parts = envelope.split(":");
    const cipher = Buffer.from(parts[3]!, "base64");
    cipher[0] = cipher[0]! ^ 0xff;
    parts[3] = cipher.toString("base64");
    expect(() => decryptBiometricTemplate(parts.join(":"))).toThrow(
      /integrity|envelope/i,
    );
  });

  it("hashes normalized template bytes stably", () => {
    const a = isoTemplateBase64(3);
    expect(hashBiometricTemplate(a)).toBe(hashBiometricTemplate(`  ${a}  `));
    expect(hashBiometricTemplate(a)).not.toBe(
      hashBiometricTemplate(isoTemplateBase64(4)),
    );
  });

  it("rejects sparse ISO templates and blank / edge-of-finger images", () => {
    const fmr = Buffer.alloc(40, 0);
    fmr[0] = 0x46;
    fmr[1] = 0x4d;
    fmr[2] = 0x52;
    fmr.writeUInt16BE(300, 14);
    fmr.writeUInt16BE(400, 16);
    fmr[22] = 1;
    fmr[24] = 1;
    fmr[27] = 8;
    const sparse = inspectIso19794Template(fmr);
    expect(sparse.parseTrusted).toBe(true);
    expect(sparse.minutiaeCount).toBe(8);
    expect(sparse.minutiaeCount).toBeLessThan(MIN_ENROLL_MINUTIAE);

    fmr[27] = 24;
    expect(inspectIso19794Template(fmr).minutiaeCount).toBe(24);

    const white = new Uint8Array(4 * 10 * 10).fill(255);
    expect(ridgeCoverageRatio(white, 10, 10)).toBe(0);
    const half = new Uint8Array(4 * 10 * 10).fill(255);
    for (let i = 0; i < 50; i += 1) {
      const o = i * 4;
      half[o] = 40;
      half[o + 1] = 40;
      half[o + 2] = 40;
    }
    expect(ridgeCoverageRatio(half, 10, 10)).toBeCloseTo(0.5);
    expect(0.05).toBeLessThan(MIN_ENROLL_RIDGE_COVERAGE);
  });
});

describe("enrollment and verification schemas", () => {
  it("rejects low-quality enrollment and requires kinId for nominee templates", () => {
    const base = {
      clientId: CLIENT_ID,
      fingerPosition: "RIGHT_THUMB" as const,
      templateBase64: isoTemplateBase64(2),
      qualityScore: MIN_ENROLL_QUALITY,
      nfiq: MAX_ENROLL_NFIQ,
      deviceSerial: "H54191212219",
    };
    expect(enrollBiometricSchema.safeParse(base).success).toBe(true);
    expect(
      enrollBiometricSchema.safeParse({ ...base, qualityScore: MIN_ENROLL_QUALITY - 1 })
        .success,
    ).toBe(false);
    expect(
      enrollBiometricSchema.safeParse({ ...base, nfiq: MAX_ENROLL_NFIQ + 1 }).success,
    ).toBe(false);
    expect(
      enrollBiometricSchema.safeParse({
        ...base,
        ownerType: "KIN",
        kinId: null,
      }).success,
    ).toBe(false);
    expect(
      enrollBiometricSchema.safeParse({
        ...base,
        ownerType: "KIN",
        kinId: KIN_ID,
      }).success,
    ).toBe(true);
  });

  it("requires live-scan quality and a 64-char challenge nonce", () => {
    const ok = completeBiometricChallengeSchema.safeParse({
      challengeId: CLIENT_ID,
      challengeNonce: "a".repeat(64),
      biometricId: KIN_ID,
      matchedFinger: "LEFT_THUMB",
      matchScore: MATCH_SCORE_THRESHOLD,
      probeQuality: MIN_VERIFY_QUALITY,
      probeNfiq: 3,
      probeTemplateBase64: isoTemplateBase64(9),
      deviceSerial: "H54191212219",
    });
    expect(ok.success).toBe(true);
    expect(
      completeBiometricChallengeSchema.safeParse({
        challengeId: CLIENT_ID,
        challengeNonce: "short",
        biometricId: KIN_ID,
        matchedFinger: "LEFT_THUMB",
        matchScore: 50,
        probeQuality: MIN_VERIFY_QUALITY - 1,
        probeNfiq: 5,
        probeTemplateBase64: isoTemplateBase64(9),
        deviceSerial: "H54191212219",
      }).success,
    ).toBe(false);
  });

  it("requires a long Admin override reason when no verification id is supplied", () => {
    const missing = approveClientDocumentsSchema.safeParse({
      clientId: CLIENT_ID,
      biometricOverrideReason: "too short",
    });
    expect(missing.success).toBe(false);
    const ok = approveClientDocumentsSchema.safeParse({
      clientId: CLIENT_ID,
      biometricOverrideReason: "x".repeat(MIN_OVERRIDE_REASON_LEN),
    });
    expect(ok.success).toBe(true);
  });

  it("accepts only safe device serials", () => {
    expect(deviceSerialSchema.safeParse("H54191212219").success).toBe(true);
    expect(deviceSerialSchema.safeParse("bad serial!").success).toBe(false);
    expect(deviceSerialSchema.safeParse("ab").success).toBe(false);
  });
});

describe("biometric verify lockout", () => {
  afterEach(() => {
    resetBiometricVerifyRateLimitForTests();
  });

  it("blocks the 6th failure in the window", () => {
    const now = 1_700_000_000_000;
    let state = undefined as
      ReturnType<typeof recordFailedBiometricVerifyAttempt> | undefined;
    for (let i = 0; i < VERIFY_MAX_FAILURES; i += 1) {
      expect(evaluateBiometricVerifyRateLimit(state, now).allowed).toBe(true);
      state = recordFailedBiometricVerifyAttempt(state, now);
    }
    expect(evaluateBiometricVerifyRateLimit(state, now).allowed).toBe(false);

    const key = biometricVerifyLimitKey({
      clientId: CLIENT_ID,
      purpose: "BUYBACK",
      entityId: "unit-1",
    });
    for (let i = 0; i < VERIFY_MAX_FAILURES; i += 1) {
      assertBiometricVerifyAllowed(key);
      recordBiometricVerifyFailure(key);
    }
    expect(() => assertBiometricVerifyAllowed(key)).toThrow(
      /too many failed fingerprint/i,
    );
    clearBiometricVerifyFailures(key);
    expect(() => assertBiometricVerifyAllowed(key)).not.toThrow();
  });
});

describe("permission and high-risk wiring contracts", () => {
  it("keeps override and revoke on ADMIN only", () => {
    expect(can("SALES", "biometrics.override")).toBe(false);
    expect(can("INVENTORY_MANAGER", "biometrics.override")).toBe(false);
    expect(can("ADMIN", "biometrics.override")).toBe(true);
    expect(can("SALES", "biometrics.verify")).toBe(true);
    expect(can("SALES", "biometrics.enroll")).toBe(true);
  });

  it("forces biometric gates on buyback, return, reservation cancel, and transfers", () => {
    const salesSrc = readFileSync(
      resolve(process.cwd(), "src/features/sales/actions.ts"),
      "utf8",
    );
    expect(salesSrc).toMatch(/purpose: "BUYBACK"[\s\S]*requireEvenIfUnenrolled: true/);
    expect(salesSrc).toMatch(
      /purpose: "BOOKING_RETURN"[\s\S]*requireEvenIfUnenrolled: true/,
    );
    expect(salesSrc).toMatch(
      /purpose: "RESERVATION_CANCEL"[\s\S]*requireEvenIfUnenrolled: true/,
    );

    const transferSrc = readFileSync(
      resolve(process.cwd(), "src/features/transfers/actions.ts"),
      "utf8",
    );
    expect(transferSrc).not.toMatch(/toHasAttorney[\s\S]{0,80}UNENROLLED_SKIPPED/);
    expect(transferSrc).toMatch(
      /purpose: "TRANSFER_APPROVAL"[\s\S]*requireEvenIfUnenrolled: true/,
    );
    expect(transferSrc).toMatch(
      /purpose: "TRANSFER_COMPLETION"[\s\S]*requireEvenIfUnenrolled: true/,
    );
  });

  it("keeps SecuGen matching on loopback HTTPS only", () => {
    expect(SECUGEN_DEFAULT_ENDPOINTS).toEqual([
      "https://localhost:8443",
      "https://localhost:8000",
    ]);
    const clientSrc = readFileSync(
      resolve(process.cwd(), "src/features/biometrics/secugen-client.ts"),
      "utf8",
    );
    expect(clientSrc).toContain("(localhost|127");
    expect(clientSrc).toContain("/SGIMatchScore");
    expect(clientSrc).toContain("/SGIFPCapture");
    expect(clientSrc).toContain('TemplateFormat: "ISO"');
  });

  it("stores templates encrypted and never logs them", () => {
    const schemaSrc = readFileSync(
      resolve(process.cwd(), "src/db/schema/biometrics.ts"),
      "utf8",
    );
    expect(schemaSrc).toContain("templateEncrypted");
    expect(schemaSrc).not.toMatch(/templateBase64/);

    const actionsSrc = readFileSync(
      resolve(process.cwd(), "src/features/biometrics/actions.ts"),
      "utf8",
    );
    expect(actionsSrc).toContain("encryptBiometricTemplate");
    expect(actionsSrc).toContain("Replay rejected");
    expect(actionsSrc).not.toMatch(/console\.(log|info|debug).*[Tt]emplate/);
  });
});
