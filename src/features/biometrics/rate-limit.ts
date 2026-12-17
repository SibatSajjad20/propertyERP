import { VERIFY_FAIL_WINDOW_MS, VERIFY_MAX_FAILURES } from "./constants";

type AttemptState = {
  count: number;
  windowStartMs: number;
};

const attempts = new Map<string, AttemptState>();

export function biometricVerifyLimitKey(opts: {
  clientId: string;
  purpose: string;
  entityId: string;
}): string {
  return `${opts.clientId}:${opts.purpose}:${opts.entityId}`;
}

export function evaluateBiometricVerifyRateLimit(
  state: AttemptState | undefined,
  now: number,
  windowMs = VERIFY_FAIL_WINDOW_MS,
  maxAttempts = VERIFY_MAX_FAILURES,
): { allowed: boolean; state: AttemptState | undefined } {
  if (!state) return { allowed: true, state };
  if (now - state.windowStartMs >= windowMs) {
    return { allowed: true, state: undefined };
  }
  if (state.count >= maxAttempts) {
    return { allowed: false, state };
  }
  return { allowed: true, state };
}

export function recordFailedBiometricVerifyAttempt(
  state: AttemptState | undefined,
  now: number,
  windowMs = VERIFY_FAIL_WINDOW_MS,
): AttemptState {
  if (!state || now - state.windowStartMs >= windowMs) {
    return { count: 1, windowStartMs: now };
  }
  return { count: state.count + 1, windowStartMs: state.windowStartMs };
}

export function assertBiometricVerifyAllowed(key: string, now = Date.now()): void {
  const current = attempts.get(key);
  const result = evaluateBiometricVerifyRateLimit(current, now);
  if (!result.state) {
    attempts.delete(key);
  } else {
    attempts.set(key, result.state);
  }
  if (!result.allowed) {
    throw new BiometricVerifyLockoutError();
  }
}

export function recordBiometricVerifyFailure(key: string, now = Date.now()): void {
  attempts.set(key, recordFailedBiometricVerifyAttempt(attempts.get(key), now));
}

export function clearBiometricVerifyFailures(key: string): void {
  attempts.delete(key);
}

export function resetBiometricVerifyRateLimitForTests(): void {
  attempts.clear();
}

export class BiometricVerifyLockoutError extends Error {
  readonly code = "RATE_LIMIT";
  readonly status = 429;

  constructor(message?: string) {
    super(
      message ??
        "Too many failed fingerprint attempts. Try again later or use Admin override.",
    );
    this.name = "BiometricVerifyLockoutError";
  }
}
