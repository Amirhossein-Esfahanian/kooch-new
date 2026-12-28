import { createUuid } from "@/lib/uuid";

const paymentKeyPrefix = "kooch_booking_session_payment_";
const failedAttemptPrefix = "kooch_booking_session_failed_payment_";

interface PaymentAttempt {
  idempotencyKey: string;
  providerKey: string | null;
  walletAmount: number;
}

function createIdentifier() {
  return createUuid();
}

function readPaymentAttempt(sessionCode: string): PaymentAttempt | null {
  const storageKey = `${paymentKeyPrefix}${sessionCode}`;
  const stored = sessionStorage.getItem(storageKey);
  if (!stored) return null;

  try {
    const parsed = JSON.parse(stored) as Partial<PaymentAttempt>;
    if (typeof parsed.idempotencyKey === "string") {
      return {
        idempotencyKey: parsed.idempotencyKey,
        providerKey:
          typeof parsed.providerKey === "string" ? parsed.providerKey : null,
        walletAmount: typeof parsed.walletAmount === "number" ? parsed.walletAmount : 0,
      };
    }
  } catch {
    // Legacy entries stored only the idempotency key as a raw string.
  }

  return { idempotencyKey: stored, providerKey: null, walletAmount: 0 };
}

function writePaymentAttempt(
  sessionCode: string,
  attempt: PaymentAttempt,
) {
  sessionStorage.setItem(
    `${paymentKeyPrefix}${sessionCode}`,
    JSON.stringify(attempt),
  );
}

function getOrCreatePaymentAttempt(sessionCode: string): PaymentAttempt {
  const existing = readPaymentAttempt(sessionCode);
  if (existing) return existing;

  const created = { idempotencyKey: createIdentifier(), providerKey: null, walletAmount: 0 };
  writePaymentAttempt(sessionCode, created);
  return created;
}

function prepareCurrentAttempt(
  sessionCode: string,
  failedPaymentId: number | null,
) {
  if (failedPaymentId !== null) {
    const failedAttemptKey = `${failedAttemptPrefix}${sessionCode}`;
    if (sessionStorage.getItem(failedAttemptKey) !== String(failedPaymentId)) {
      writePaymentAttempt(sessionCode, {
        idempotencyKey: createIdentifier(),
        providerKey: null,
        walletAmount: 0,
      });
      sessionStorage.setItem(failedAttemptKey, String(failedPaymentId));
    }
  }

  return getOrCreatePaymentAttempt(sessionCode);
}

export function getOrCreatePaymentIdempotencyKey(sessionCode: string) {
  return getOrCreatePaymentAttempt(sessionCode).idempotencyKey;
}

export function getPaymentIdempotencyKeyForCurrentAttempt(
  sessionCode: string,
  failedPaymentId: number | null,
) {
  return prepareCurrentAttempt(sessionCode, failedPaymentId).idempotencyKey;
}

export function getBoundPaymentProviderForCurrentAttempt(
  sessionCode: string,
  failedPaymentId: number | null,
) {
  return getBoundPaymentFundingForCurrentAttempt(sessionCode, failedPaymentId)?.providerKey ?? null;
}

export function getBoundPaymentFundingForCurrentAttempt(
  sessionCode: string,
  failedPaymentId: number | null,
): (PaymentAttempt & { providerKey: string }) | null {
  if (
    failedPaymentId !== null &&
    sessionStorage.getItem(`${failedAttemptPrefix}${sessionCode}`) !==
      String(failedPaymentId)
  ) {
    return null;
  }

  const attempt = readPaymentAttempt(sessionCode);
  if (!attempt || attempt.providerKey === null) return null;
  return { ...attempt, providerKey: attempt.providerKey };
}

export function bindPaymentProviderForCurrentAttempt(
  sessionCode: string,
  failedPaymentId: number | null,
  providerKey: string,
  walletAmount = 0,
): PaymentAttempt & { providerKey: string } {
  const attempt = prepareCurrentAttempt(sessionCode, failedPaymentId);
  // Provider and wallet amount are one immutable retry payload. Empty is a bound
  // wallet-only provider, not an unbound attempt. Only a definitive failure rotates it.
  if (attempt.providerKey !== null) {
    return { ...attempt, providerKey: attempt.providerKey };
  }

  const boundAttempt = { ...attempt, providerKey, walletAmount };
  writePaymentAttempt(sessionCode, boundAttempt);
  return boundAttempt;
}
