"use client";

import * as React from "react";
import {
  CheckCircle,
  Fingerprint,
  LockKey,
  ShieldCheck,
  ShieldWarning,
  WarningCircle,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Pill } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type {
  BiometricFinger,
  BiometricVerificationPurpose,
  UserRole,
} from "@/db/schema/enums";
import { can } from "@/lib/permissions";
import {
  completeBiometricChallenge,
  getBiometricGateContextAction,
  startBiometricChallenge,
} from "../actions";
import {
  BIOMETRIC_FINGER_LABELS,
  BIOMETRIC_PURPOSE_LABELS,
  MAX_VERIFY_NFIQ,
  MIN_OVERRIDE_REASON_LEN,
  MIN_VERIFY_MINUTIAE,
  MIN_VERIFY_QUALITY,
  MIN_VERIFY_RIDGE_COVERAGE,
} from "../constants";
import { decodeTemplateBase64, inspectIso19794Template } from "../iso-template";
import type { BiometricGateSummary } from "../queries";
import {
  bmpBase64ToPngFile,
  captureSecuGenFingerprint,
  matchSecuGenTemplates,
  SecuGenConnectionError,
} from "../secugen-client";

export interface BiometricGateState {
  ready: boolean;
  requiresVerification: boolean;
  biometricVerificationId: string | null;
  biometricOverrideReason: string | null;
}

interface BiometricVerifyGateProps {
  clientIds: string[];
  purpose: BiometricVerificationPurpose;
  entityType: string;
  entityId: string;
  role: UserRole;
  requireEvenIfUnenrolled?: boolean;
  initialSummary?: BiometricGateSummary | null;
  resetKey?: string | number | boolean;
  onChange: (state: BiometricGateState) => void;
}

export function BiometricVerifyGate({
  clientIds,
  purpose,
  entityType,
  entityId,
  role,
  requireEvenIfUnenrolled = false,
  initialSummary = null,
  resetKey,
  onChange,
}: BiometricVerifyGateProps) {
  const canOverride = can(role, "biometrics.override");
  const stableClientIdsKey = React.useMemo(
    () => [...new Set(clientIds.filter(Boolean))].sort().join(","),
    [clientIds],
  );

  const startingClientIds =
    !initialSummary && stableClientIdsKey ? stableClientIdsKey.split(",") : [];
  const [fetchedSummary, setFetchedSummary] = React.useState<BiometricGateSummary | null>(
    !initialSummary && startingClientIds.length === 0
      ? { hasEnrolledBiometrics: false, clients: [] }
      : null,
  );
  const [loadingSummary, setLoadingSummary] = React.useState(
    !initialSummary && startingClientIds.length > 0,
  );
  const [selectedClientId, setSelectedClientId] = React.useState<string>("");
  const [verifying, setVerifying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [connectEndpoint, setConnectEndpoint] = React.useState<string | null>(null);
  const [verifiedInfo, setVerifiedInfo] = React.useState<{
    verificationId: string;
    matchedFinger: BiometricFinger;
    matchScore: number;
    threshold: number;
    deviceSerial: string;
    clientName: string;
  } | null>(null);

  const [overrideOpen, setOverrideOpen] = React.useState(false);
  const [overrideReason, setOverrideReason] = React.useState("");

  const sessionKey = `${String(resetKey ?? "")}|${stableClientIdsKey}|${entityId}`;
  const [seenSession, setSeenSession] = React.useState(sessionKey);
  if (seenSession !== sessionKey) {
    setSeenSession(sessionKey);
    setVerifiedInfo(null);
    setOverrideOpen(false);
    setOverrideReason("");
    setError(null);
    setConnectEndpoint(null);
  }

  const fetchKey = initialSummary
    ? null
    : `${String(resetKey ?? "")}:${stableClientIdsKey}`;
  const [seenFetchKey, setSeenFetchKey] = React.useState<string | null>(fetchKey);
  if (!initialSummary && seenFetchKey !== fetchKey) {
    setSeenFetchKey(fetchKey);
    const ids = stableClientIdsKey ? stableClientIdsKey.split(",") : [];
    if (ids.length === 0) {
      setFetchedSummary({ hasEnrolledBiometrics: false, clients: [] });
      setLoadingSummary(false);
    } else {
      setFetchedSummary(null);
      setLoadingSummary(true);
    }
  }

  const summary = initialSummary ?? fetchedSummary;

  React.useEffect(() => {
    if (initialSummary) return;
    const ids = stableClientIdsKey ? stableClientIdsKey.split(",") : [];
    if (ids.length === 0) return;
    let cancelled = false;
    void getBiometricGateContextAction({ clientIds: ids })
      .then((res) => {
        if (!cancelled) {
          setFetchedSummary(res);
          setLoadingSummary(false);
        }
      })
      .catch((err) => {
        if (!cancelled) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not load client biometric status.",
          );
          setLoadingSummary(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialSummary, stableClientIdsKey, resetKey]);

  const enrolledClients = React.useMemo(
    () => (summary?.clients ?? []).filter((c) => c.enrolledFingers.length > 0),
    [summary],
  );
  const activeClientId = enrolledClients.some((c) => c.clientId === selectedClientId)
    ? selectedClientId
    : (enrolledClients[0]?.clientId ?? "");

  const requiresBiometric =
    Boolean(summary?.hasEnrolledBiometrics) || requireEvenIfUnenrolled;

  React.useEffect(() => {
    if (loadingSummary || !summary) {
      onChange({
        ready: false,
        requiresVerification: true,
        biometricVerificationId: null,
        biometricOverrideReason: null,
      });
      return;
    }

    if (!requiresBiometric) {
      onChange({
        ready: true,
        requiresVerification: false,
        biometricVerificationId: null,
        biometricOverrideReason: null,
      });
      return;
    }

    if (verifiedInfo) {
      onChange({
        ready: true,
        requiresVerification: true,
        biometricVerificationId: verifiedInfo.verificationId,
        biometricOverrideReason: null,
      });
      return;
    }

    const trimmedOverride = overrideReason.trim();
    if (
      canOverride &&
      overrideOpen &&
      trimmedOverride.length >= MIN_OVERRIDE_REASON_LEN
    ) {
      onChange({
        ready: true,
        requiresVerification: true,
        biometricVerificationId: null,
        biometricOverrideReason: trimmedOverride,
      });
      return;
    }

    onChange({
      ready: false,
      requiresVerification: true,
      biometricVerificationId: null,
      biometricOverrideReason: null,
    });
  }, [
    loadingSummary,
    summary,
    requiresBiometric,
    verifiedInfo,
    canOverride,
    overrideOpen,
    overrideReason,
    onChange,
  ]);

  async function handleVerify() {
    const targetClient =
      enrolledClients.find((c) => c.clientId === activeClientId) ?? enrolledClients[0];
    if (!targetClient) {
      setError("No enrolled fingerprint is available for this client.");
      return;
    }

    setVerifying(true);
    setError(null);
    setConnectEndpoint(null);

    try {
      const challenge = await startBiometricChallenge({
        clientId: targetClient.clientId,
        purpose,
        entityType,
        entityId,
      });

      const capture = await captureSecuGenFingerprint({
        timeoutMs: 10000,
        minQuality: MIN_VERIFY_QUALITY,
      });

      const probeQuality = Number(capture.ImageQuality ?? 0);
      const probeNfiq = Number(capture.NFIQ ?? 5);
      const deviceSerial = (capture.SerialNumber ?? "").trim();

      if (!deviceSerial) {
        throw new Error("Scanner did not return a device serial number.");
      }
      if (probeQuality < MIN_VERIFY_QUALITY || probeNfiq > MAX_VERIFY_NFIQ) {
        throw new Error(
          `Scan quality too low (${probeQuality}/100, NFIQ ${probeNfiq}). Wipe the prism and try again.`,
        );
      }

      const { ridgeCoverage } = await bmpBase64ToPngFile(capture.BMPBase64!);
      if (ridgeCoverage < MIN_VERIFY_RIDGE_COVERAGE) {
        throw new Error(
          `Partial print rejected (${Math.round(ridgeCoverage * 100)}% coverage). Place the full pad of the enrolled finger flat on the scanner — not the tip or edge.`,
        );
      }
      const iso = inspectIso19794Template(decodeTemplateBase64(capture.TemplateBase64!));
      if (iso.parseTrusted && iso.minutiaeCount < MIN_VERIFY_MINUTIAE) {
        throw new Error(
          `Too few ridge details (${iso.minutiaeCount} minutiae). Press the full finger pad firmly and try again.`,
        );
      }

      let bestCandidate = challenge.candidates[0]!;
      let bestScore = -1;
      for (const candidate of challenge.candidates) {
        const score = await matchSecuGenTemplates({
          template1: candidate.templateBase64,
          template2: capture.TemplateBase64!,
        });
        if (score > bestScore) {
          bestScore = score;
          bestCandidate = candidate;
        }
      }

      const completed = await completeBiometricChallenge({
        challengeId: challenge.challengeId,
        challengeNonce: challenge.challengeNonce,
        biometricId: bestCandidate.biometricId,
        matchedFinger: bestCandidate.fingerPosition,
        matchScore: bestScore,
        probeQuality,
        probeNfiq,
        probeTemplateBase64: capture.TemplateBase64!,
        deviceSerial,
      });

      if (!completed.verified) {
        setError(
          `Fingerprint did not match ${targetClient.fullName} (Score ${completed.matchScore}/199, required ≥ ${completed.threshold}). Clean the sensor and try again.`,
        );
        return;
      }

      setVerifiedInfo({
        verificationId: completed.verificationId,
        matchedFinger: completed.matchedFinger,
        matchScore: completed.matchScore,
        threshold: completed.threshold,
        deviceSerial: completed.deviceSerial,
        clientName: targetClient.fullName,
      });
      setOverrideOpen(false);
      setOverrideReason("");
    } catch (err) {
      if (err instanceof SecuGenConnectionError) {
        setConnectEndpoint(err.endpoint);
      }
      setError(err instanceof Error ? err.message : "Biometric verification failed.");
    } finally {
      setVerifying(false);
    }
  }

  if (loadingSummary) {
    return (
      <div className="rounded-[10px] border border-line bg-subtle/40 p-3 text-[12px] text-ink-muted">
        Checking biometric enrollment status…
      </div>
    );
  }

  if (!requiresBiometric) {
    return (
      <div className="flex items-start gap-2.5 rounded-[10px] border border-line bg-subtle/40 p-3 text-[12px] text-ink-muted">
        <ShieldWarning weight="light" className="text-accent mt-0.5 size-4 shrink-0" />
        <div>
          <p className="font-medium text-ink">No biometric template enrolled on file</p>
          <p className="mt-0.5 text-[11.5px]">
            Standard authorization applies. Enroll the client&apos;s thumbprint in their
            Documents tab to enforce live biometric verification on future transactions.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-[12px] border border-line bg-subtle/30 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <LockKey weight="light" className="size-4 text-primary" />
          <span className="text-[12.5px] font-semibold text-ink">
            Biometric Verification Required
          </span>
        </div>
        <Pill tone={verifiedInfo ? "available" : "accent"}>
          {verifiedInfo ? "Verified" : BIOMETRIC_PURPOSE_LABELS[purpose]}
        </Pill>
      </div>

      {verifiedInfo ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[8px] border border-available/30 bg-available/5 p-2.5 text-[12px]">
          <div className="flex items-center gap-2 text-available">
            <CheckCircle weight="fill" className="size-4 shrink-0" />
            <div>
              <p className="font-semibold">
                {verifiedInfo.clientName} ·{" "}
                {BIOMETRIC_FINGER_LABELS[verifiedInfo.matchedFinger]}
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums">
                Match score {verifiedInfo.matchScore}/199 · Device{" "}
                {verifiedInfo.deviceSerial}
              </p>
            </div>
          </div>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setVerifiedInfo(null)}
          >
            Re-verify
          </Button>
        </div>
      ) : (
        <>
          {enrolledClients.length > 0 ? (
            <div className="space-y-2.5">
              {enrolledClients.length > 1 ? (
                <div>
                  <Label className="mb-1 block text-[11.5px]">Verify Present Owner</Label>
                  <Select
                    value={activeClientId}
                    onValueChange={setSelectedClientId}
                    disabled={verifying}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {enrolledClients.map((c) => (
                        <SelectItem key={c.clientId} value={c.clientId}>
                          {c.fullName} ({c.cnic})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : (
                <p className="text-[12px] text-ink-muted">
                  Enrolled:{" "}
                  <strong className="text-ink">{enrolledClients[0]!.fullName}</strong> (
                  {enrolledClients[0]!.enrolledFingers
                    .map((f) => BIOMETRIC_FINGER_LABELS[f])
                    .join(", ")}
                  )
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="primary"
                  onClick={() => void handleVerify()}
                  disabled={verifying}
                >
                  <Fingerprint weight="light" className="size-4" />
                  {verifying ? "Waiting for Finger…" : "Verify with Fingerprint"}
                </Button>
                {canOverride ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => setOverrideOpen((v) => !v)}
                    disabled={verifying}
                  >
                    {overrideOpen ? "Cancel Override" : "Admin Override"}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <p className="text-[12px] text-bad">
                No fingerprint enrolled for this client yet. Enroll a fingerprint in the
                Documents section first
                {canOverride ? ", or use an Admin override below." : "."}
              </p>
              {canOverride && !overrideOpen ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  onClick={() => setOverrideOpen(true)}
                >
                  <ShieldCheck weight="light" className="size-4" />
                  Use Admin Override
                </Button>
              ) : null}
            </div>
          )}

          {canOverride && overrideOpen ? (
            <div className="space-y-1.5 rounded-[8px] border border-line bg-white p-2.5">
              <Label className="block text-[11.5px]">
                Admin Override Reason{" "}
                <span className="text-bad">* (min {MIN_OVERRIDE_REASON_LEN} chars)</span>
              </Label>
              <Textarea
                rows={2}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                placeholder="e.g. Overseas owner authorized via verified Power of Attorney / medical exception"
              />
              <p className="text-[11px] text-ink-muted">
                Logged permanently in the security audit trail under your Admin account.
              </p>
            </div>
          ) : null}
        </>
      )}

      {error ? (
        <div className="space-y-1.5 rounded-[8px] border border-bad/30 bg-bad-soft p-2.5 text-[11.5px] text-bad">
          <div className="flex items-start gap-2">
            <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
          {connectEndpoint ? (
            <a
              href={connectEndpoint}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-block font-medium underline"
            >
              Trust SecuGen local certificate ({connectEndpoint})
            </a>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
