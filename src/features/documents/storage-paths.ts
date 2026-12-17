const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const UUID_EXACT = new RegExp(`^${UUID_PATTERN}$`, "i");
const DOC_TYPE_EXACT = /^[A-Z0-9_]+$/;
const ALLOWED_EXT_PATTERN = "(?:jpg|png|webp|pdf)";

function hasTraversal(path: string): boolean {
  return (
    path.includes("..") ||
    path.includes("\\") ||
    path.includes("\0") ||
    path.includes("%2e") ||
    path.includes("%2E") ||
    path.includes("%2f") ||
    path.includes("%2F")
  );
}

export function isValidClientDocumentPath(opts: {
  storagePath: string;
  ownerType: "CLIENT" | "KIN";
  clientId: string;
  kinId?: string;
  docType: string;
}): boolean {
  if (!opts.storagePath || hasTraversal(opts.storagePath)) return false;
  if (!UUID_EXACT.test(opts.clientId) || !DOC_TYPE_EXACT.test(opts.docType)) {
    return false;
  }
  if (opts.ownerType === "KIN") {
    if (!opts.kinId || !UUID_EXACT.test(opts.kinId)) return false;
    const pattern = new RegExp(
      `^kin/${opts.kinId}/${opts.docType}-${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
      "i",
    );
    return pattern.test(opts.storagePath);
  }
  const pattern = new RegExp(
    `^clients/${opts.clientId}/${opts.docType}-${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(opts.storagePath);
}

export function isValidAgreementPath(agreementId: string, storagePath: string): boolean {
  if (!storagePath || hasTraversal(storagePath) || !UUID_EXACT.test(agreementId)) {
    return false;
  }
  const pattern = new RegExp(
    `^agreements/${agreementId}/${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(storagePath);
}

export function isValidMergeProofPath(storagePath: string): boolean {
  if (!storagePath || hasTraversal(storagePath)) return false;
  const pattern = new RegExp(
    `^merge-proofs/${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(storagePath);
}

export function isValidPaymentProofPath(storagePath: string): boolean {
  if (!storagePath || hasTraversal(storagePath)) return false;
  const pattern = new RegExp(
    `^payment-proofs/${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(storagePath);
}

export function isValidTransferProofPath(storagePath: string): boolean {
  if (!storagePath || hasTraversal(storagePath)) return false;
  const pattern = new RegExp(
    `^transfer-proofs/${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(storagePath);
}

export function isValidTransferAgreementPath(
  transferId: string,
  storagePath: string,
): boolean {
  if (!storagePath || hasTraversal(storagePath) || !UUID_EXACT.test(transferId)) {
    return false;
  }
  const pattern = new RegExp(
    `^transfer-agreements/${transferId}/${UUID_PATTERN}\\.${ALLOWED_EXT_PATTERN}$`,
    "i",
  );
  return pattern.test(storagePath);
}
