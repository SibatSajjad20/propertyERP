"use client";

import * as React from "react";
import {
  CheckCircle,
  Fingerprint,
  PlugsConnected,
  WarningCircle,
} from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Pill } from "@/components/ui/badge";
import { biometricFingers, type BiometricFinger } from "@/db/schema/enums";
import {
  BIOMETRIC_FINGER_LABELS,
  MAX_ENROLL_NFIQ,
  MIN_ENROLL_MINUTIAE,
  MIN_ENROLL_QUALITY,
  MIN_ENROLL_RIDGE_COVERAGE,
} from "../constants";
import { decodeTemplateBase64, inspectIso19794Template } from "../iso-template";
import {
  bmpBase64ToPngFile,
  captureSecuGenFingerprint,
  SecuGenConnectionError,
} from "../secugen-client";

export interface CapturedBiometricPayload {
  fingerPosition: BiometricFinger;
  templateBase64: string;
  qualityScore: number;
  nfiq: number;
  imageWidth: number | null;
  imageHeight: number | null;
  deviceSerial: string;
}

export interface FingerprintCaptureOutput {
  file: File;
  previewDataUrl: string;
  biometric: CapturedBiometricPayload;
}

interface FingerprintCaptureDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title?: string;
  defaultFinger?: BiometricFinger;
  allowFingerChange?: boolean;
  onCaptured: (output: FingerprintCaptureOutput) => void | Promise<void>;
}

export function FingerprintCaptureDialog({
  open,
  onOpenChange,
  title = "Scan Biometric Fingerprint",
  defaultFinger = "RIGHT_THUMB",
  allowFingerChange = true,
  onCaptured,
}: FingerprintCaptureDialogProps) {
  const [fingerPosition, setFingerPosition] =
    React.useState<BiometricFinger>(defaultFinger);
  const [scanning, setScanning] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [connectionBlockedEndpoint, setConnectionBlockedEndpoint] = React.useState<
    string | null
  >(null);
  const [captured, setCaptured] = React.useState<FingerprintCaptureOutput | null>(null);
  const [dialogSession, setDialogSession] = React.useState({ open, defaultFinger });

  if (open !== dialogSession.open || defaultFinger !== dialogSession.defaultFinger) {
    setDialogSession({ open, defaultFinger });
    if (open) {
      setFingerPosition(defaultFinger);
      setError(null);
      setConnectionBlockedEndpoint(null);
    } else {
      setCaptured(null);
      setError(null);
      setConnectionBlockedEndpoint(null);
      setScanning(false);
      setSaving(false);
    }
  }

  async function handleScan() {
    setError(null);
    setConnectionBlockedEndpoint(null);
    setScanning(true);
    try {
      const raw = await captureSecuGenFingerprint({
        timeoutMs: 10000,
        minQuality: MIN_ENROLL_QUALITY,
      });
      const quality = Number(raw.ImageQuality ?? 0);
      const nfiq = Number(raw.NFIQ ?? 5);
      const serial = (raw.SerialNumber ?? "").trim();

      if (!serial) {
        throw new Error(
          "Scanner did not report a device serial number. Reconnect the SecuGen HU20-A and try again.",
        );
      }
      if (quality < MIN_ENROLL_QUALITY) {
        throw new Error(
          `Scan quality (${quality}/100) is below the minimum ${MIN_ENROLL_QUALITY}/100 for enrollment. Wipe the glass and press flat.`,
        );
      }
      if (nfiq > MAX_ENROLL_NFIQ) {
        throw new Error(
          `Scan NFIQ score (${nfiq}/5) is too low for reliable verification (must be 1–${MAX_ENROLL_NFIQ}). Please rescan.`,
        );
      }

      const { file, previewDataUrl, ridgeCoverage } = await bmpBase64ToPngFile(
        raw.BMPBase64!,
        `fingerprint-${fingerPosition.toLowerCase()}-${Date.now()}.png`,
      );
      if (ridgeCoverage < MIN_ENROLL_RIDGE_COVERAGE) {
        throw new Error(
          `Partial print rejected (${Math.round(ridgeCoverage * 100)}% of the sensor is covered; need at least ${Math.round(MIN_ENROLL_RIDGE_COVERAGE * 100)}%). Place the full pad of ${BIOMETRIC_FINGER_LABELS[fingerPosition]} flat in the centre — not the tip, nail, or edge.`,
        );
      }

      const iso = inspectIso19794Template(decodeTemplateBase64(raw.TemplateBase64!));
      if (iso.parseTrusted && iso.minutiaeCount < MIN_ENROLL_MINUTIAE) {
        throw new Error(
          `Too few ridge details (${iso.minutiaeCount} minutiae; need at least ${MIN_ENROLL_MINUTIAE}). Press the full finger pad firmly and hold still.`,
        );
      }

      setCaptured({
        file,
        previewDataUrl,
        biometric: {
          fingerPosition,
          templateBase64: raw.TemplateBase64!,
          qualityScore: quality,
          nfiq,
          imageWidth: raw.ImageWidth ?? null,
          imageHeight: raw.ImageHeight ?? null,
          deviceSerial: serial,
        },
      });
    } catch (err) {
      if (err instanceof SecuGenConnectionError) {
        setConnectionBlockedEndpoint(err.endpoint);
      }
      setError(
        err instanceof Error ? err.message : "Failed to capture fingerprint from device.",
      );
    } finally {
      setScanning(false);
    }
  }

  async function handleSave() {
    if (!captured) return;
    setSaving(true);
    setError(null);
    try {
      await onCaptured(captured);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save biometric scan.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Fingerprint weight="light" className="size-5 text-primary" />
            {title}
          </DialogTitle>
        </DialogHeader>

        <div className="space-y-4 py-1">
          <div>
            <Label className="mb-1 block text-[12px]">Finger Position</Label>
            {allowFingerChange ? (
              <Select
                value={fingerPosition}
                onValueChange={(val) => setFingerPosition(val as BiometricFinger)}
                disabled={scanning || saving}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {biometricFingers.map((f) => (
                    <SelectItem key={f} value={f}>
                      {BIOMETRIC_FINGER_LABELS[f]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <div className="rounded-[8px] border border-line bg-subtle/50 px-3 py-2 text-[13px] font-medium text-ink">
                {BIOMETRIC_FINGER_LABELS[fingerPosition]}
              </div>
            )}
          </div>

          <div className="flex flex-col items-center justify-center rounded-[12px] border border-line bg-subtle/40 p-4">
            {captured ? (
              <div className="flex w-full items-center gap-4">
                <div className="size-28 shrink-0 overflow-hidden rounded-[10px] border border-line bg-white p-1.5">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={captured.previewDataUrl}
                    alt="Captured fingerprint"
                    className="size-full object-contain"
                  />
                </div>
                <div className="min-w-0 flex-1 space-y-1.5 text-[12px]">
                  <div className="flex items-center gap-1.5 font-semibold text-available">
                    <CheckCircle weight="fill" className="size-4" />
                    Clean Capture Ready
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <Pill tone="available">
                      Quality {captured.biometric.qualityScore}/100
                    </Pill>
                    <Pill tone="neutral">NFIQ {captured.biometric.nfiq}/5</Pill>
                  </div>
                  <p className="text-[11px] text-ink-muted tabular-nums">
                    Serial: {captured.biometric.deviceSerial}
                  </p>
                  {captured.biometric.imageWidth && captured.biometric.imageHeight ? (
                    <p className="text-[11px] text-ink-muted tabular-nums">
                      {captured.biometric.imageWidth}×{captured.biometric.imageHeight} px
                      · 500 DPI · ISO 19794-2
                    </p>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-2 py-4 text-center">
                <div className="flex size-14 items-center justify-center rounded-full border border-line bg-white">
                  <Fingerprint
                    weight="light"
                    className={`size-8 ${scanning ? "animate-pulse text-primary" : "text-ink-muted"}`}
                  />
                </div>
                <p className="text-[13px] font-medium text-ink">
                  {scanning
                    ? "Waiting for finger on SecuGen HU20-A…"
                    : `Place ${BIOMETRIC_FINGER_LABELS[fingerPosition]} flat on scanner`}
                </p>
              </div>
            )}
          </div>

          {error ? (
            <div className="space-y-2 rounded-[10px] border border-bad/30 bg-bad-soft p-3 text-[12px] text-bad">
              <div className="flex items-start gap-2">
                <WarningCircle weight="fill" className="mt-0.5 size-4 shrink-0" />
                <span>{error}</span>
              </div>
              {connectionBlockedEndpoint ? (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button type="button" size="sm" variant="secondary" asChild>
                    <a
                      href={connectionBlockedEndpoint}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <PlugsConnected weight="light" className="size-3.5" />
                      Trust Local Certificate ({connectionBlockedEndpoint})
                    </a>
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="flex flex-wrap items-center justify-between gap-2 sm:justify-between">
          <Button
            type="button"
            variant={captured ? "secondary" : "primary"}
            size="sm"
            onClick={() => void handleScan()}
            disabled={scanning || saving}
          >
            <Fingerprint weight="light" className="size-4" />
            {scanning ? "Scanning…" : captured ? "Rescan Finger" : "Scan Fingerprint"}
          </Button>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={scanning || saving}
            >
              Cancel
            </Button>
            {captured ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleSave()}
                disabled={scanning || saving}
              >
                {saving ? "Saving…" : "Save & Enroll"}
              </Button>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
