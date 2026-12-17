export const DEFAULT_TRANSFER_FEE_PKR = "150000.00";

export const OPEN_TRANSFER_STATUSES = [
  "PENDING_APPROVAL",
  "APPROVED",
  "SIGNED_UPLOADED",
] as const;

export type OpenTransferStatus = (typeof OPEN_TRANSFER_STATUSES)[number];

export const TRANSFER_COUNTER_KEY = "TRANSFER";
export const TRANSFER_AGREEMENT_COUNTER_KEY = "TRFAGR";

export const TRANSFER_OPEN_ERROR =
  "This unit has an open transfer request. Finish, reject, or cancel that request before making other changes.";
