import { pgEnum } from "drizzle-orm/pg-core";

export const userRoles = ["ADMIN", "INVENTORY_MANAGER", "SALES"] as const;
export type UserRole = (typeof userRoles)[number];
export const userRoleEnum = pgEnum("user_role", userRoles);

export const unitStatuses = ["AVAILABLE", "RESERVED", "BOOKED", "SOLD"] as const;
export type UnitStatus = (typeof unitStatuses)[number];
export const unitStatusEnum = pgEnum("unit_status", unitStatuses);

export const reservationStatuses = [
  "ACTIVE",
  "CONVERTED",
  "EXPIRED",
  "CANCELLED",
] as const;
export type ReservationStatus = (typeof reservationStatuses)[number];
export const reservationStatusEnum = pgEnum("reservation_status", reservationStatuses);

export const bookingStatuses = [
  "PENDING_DISCOUNT",
  "ACTIVE",
  "COMPLETED",
  "CANCELLED",
  "RETURNED",
] as const;
export type BookingStatus = (typeof bookingStatuses)[number];
export const bookingStatusEnum = pgEnum("booking_status", bookingStatuses);

export const installmentStatuses = [
  "PENDING",
  "PARTIAL",
  "PAID",
  "OVERDUE",
  "CANCELLED",
] as const;
export type InstallmentStatus = (typeof installmentStatuses)[number];
export const installmentStatusEnum = pgEnum("installment_status", installmentStatuses);

export const paymentMethods = ["CASH", "CHEQUE", "BANK_TRANSFER", "PAY_ORDER"] as const;
export type PaymentMethod = (typeof paymentMethods)[number];
export const paymentMethodEnum = pgEnum("payment_method", paymentMethods);

export const reservationPaymentTypes = ["TOKEN", "DOWN_PAYMENT"] as const;
export type ReservationPaymentType = (typeof reservationPaymentTypes)[number];
export const reservationPaymentTypeEnum = pgEnum(
  "reservation_payment_type",
  reservationPaymentTypes,
);

export const paymentPlans = ["MONTHLY", "QUARTERLY", "SEMI_ANNUAL"] as const;
export type PaymentPlan = (typeof paymentPlans)[number];
export const paymentPlanEnum = pgEnum("payment_plan", paymentPlans);

export const discountTypes = ["AMOUNT", "PERCENT"] as const;
export type DiscountType = (typeof discountTypes)[number];
export const discountTypeEnum = pgEnum("discount_type", discountTypes);

export const saleStatuses = ["ACTIVE", "BOUGHT_BACK", "CORRECTED"] as const;
export type SaleStatus = (typeof saleStatuses)[number];
export const saleStatusEnum = pgEnum("sale_status", saleStatuses);

export const documentOwnerTypes = ["CLIENT", "KIN"] as const;
export type DocumentOwnerType = (typeof documentOwnerTypes)[number];
export const documentOwnerTypeEnum = pgEnum("document_owner_type", documentOwnerTypes);

export const documentTypes = [
  "PHOTO",
  "CNIC_FRONT",
  "CNIC_BACK",
  "KIN_PHOTO",
  "LIVE_PHOTO",
  "KIN_LIVE_PHOTO",
  "THUMB_IMPRESSION",
  "KIN_THUMB_IMPRESSION",
] as const;
export type DocumentType = (typeof documentTypes)[number];
export const documentTypeEnum = pgEnum("document_type", documentTypes);

export const installmentTypes = [
  "REGULAR",
  "BALLOON",
  "POSSESSION",
  "POST_POSSESSION",
] as const;
export type InstallmentType = (typeof installmentTypes)[number];
export const installmentTypeEnum = pgEnum("installment_type", installmentTypes);

export const paymentCategories = [
  "TOKEN",
  "DOWN_PAYMENT",
  "INSTALLMENT",
  "POSSESSION",
  "POST_POSSESSION",
  "BALLOON",
  "SURCHARGE",
  "TRANSFER_FEE",
] as const;
export type PaymentCategory = (typeof paymentCategories)[number];
export const paymentCategoryEnum = pgEnum("payment_category", paymentCategories);

export const transferRequestStatuses = [
  "PENDING_APPROVAL",
  "APPROVED",
  "SIGNED_UPLOADED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
] as const;
export type TransferRequestStatus = (typeof transferRequestStatuses)[number];
export const transferRequestStatusEnum = pgEnum(
  "transfer_request_status",
  transferRequestStatuses,
);

export const mergeRequestStatuses = ["PENDING", "APPROVED", "REJECTED"] as const;
export type MergeRequestStatus = (typeof mergeRequestStatuses)[number];
export const mergeRequestStatusEnum = pgEnum(
  "merge_request_status",
  mergeRequestStatuses,
);

export const agreementStatuses = ["DRAFT", "GENERATED", "SIGNED_UPLOADED"] as const;
export type AgreementStatus = (typeof agreementStatuses)[number];
export const agreementStatusEnum = pgEnum("agreement_status", agreementStatuses);

export const invoiceStatuses = [
  "UNPAID",
  "PARTIAL",
  "PAID",
  "OVERDUE",
  "CANCELLED",
] as const;
export type InvoiceStatus = (typeof invoiceStatuses)[number];
export const invoiceStatusEnum = pgEnum("invoice_status", invoiceStatuses);

export const invoiceCategories = [
  "TOKEN",
  "DOWN_PAYMENT",
  "INSTALLMENT",
  "BALLOON",
  "POSSESSION",
  "POST_POSSESSION",
  "SURCHARGE",
  "CONSOLIDATED",
] as const;
export type InvoiceCategory = (typeof invoiceCategories)[number];
export const invoiceCategoryEnum = pgEnum("invoice_category", invoiceCategories);

export const commissionStatuses = [
  "PENDING",
  "PARTIAL",
  "PAID",
  "RECOVERED",
  "CANCELLED",
] as const;
export type CommissionStatus = (typeof commissionStatuses)[number];
export const commissionStatusEnum = pgEnum("commission_status", commissionStatuses);

export const auditActions = [
  "CREATE",
  "UPDATE",
  "DELETE",
  "STATUS_CHANGE",
  "SALE",
  "REVERSE_SALE",
  "IMPORT",
  "RESERVATION_CREATE",
  "RESERVATION_CANCEL",
  "RESERVATION_EXTEND",
  "BOOKING_CREATE",
  "DISCOUNT_APPROVE",
  "DISCOUNT_REJECT",
  "BOOKING_CANCEL",
  "BOOKING_RETURN",
  "PAYMENT_RECORD",
  "BUYBACK",
  "IMPORT_SALE_CORRECT",
  "PAYMENT_VOID",
  "PAYMENT_EDIT",
  "INSTALLMENT_RESCHEDULE",
  "UNIT_MERGE_REQUEST",
  "UNIT_MERGE_APPROVE",
  "UNIT_MERGE_REJECT",
  "UNIT_RESTRUCTURE",
  "SURCHARGE_WAIVE",
  "SURCHARGE_EXEMPT",
  "AGREEMENT_CREATE",
  "AGREEMENT_UPLOAD",
  "INVOICE_CREATE",
  "INVOICE_CANCEL",
  "RESERVATION_PAYMENT_RECORD",
  "RESERVATION_PAYMENT_VOID",
  "DOWN_PAYMENT_ADJUST",
  "COMMISSION_CREATE",
  "COMMISSION_PAYOUT",
  "COMMISSION_VOID",
  "TRANSFER_CREATE",
  "TRANSFER_APPROVE",
  "TRANSFER_REJECT",
  "TRANSFER_CANCEL",
  "TRANSFER_UPLOAD",
  "TRANSFER_COMPLETE",
  "BIOMETRIC_ENROLL",
  "BIOMETRIC_REVOKE",
  "BIOMETRIC_VERIFY",
  "BIOMETRIC_VERIFY_FAIL",
  "BIOMETRIC_OVERRIDE",
  "DOCUMENT_APPROVE",
] as const;
export type AuditAction = (typeof auditActions)[number];
export const auditActionEnum = pgEnum("audit_action", auditActions);

export const biometricFingers = [
  "RIGHT_THUMB",
  "LEFT_THUMB",
  "RIGHT_INDEX",
  "LEFT_INDEX",
] as const;
export type BiometricFinger = (typeof biometricFingers)[number];
export const biometricFingerEnum = pgEnum("biometric_finger", biometricFingers);

export const biometricVerificationPurposes = [
  "DOCUMENT_APPROVAL",
  "BOOKING_RETURN",
  "BUYBACK",
  "TRANSFER_APPROVAL",
  "TRANSFER_COMPLETION",
  "RESERVATION_CANCEL",
  "IDENTITY_CHECK",
] as const;
export type BiometricVerificationPurpose = (typeof biometricVerificationPurposes)[number];
export const biometricVerificationPurposeEnum = pgEnum(
  "biometric_verification_purpose",
  biometricVerificationPurposes,
);

export const biometricVerificationStatuses = [
  "CHALLENGE",
  "VERIFIED",
  "CONSUMED",
  "OVERRIDDEN",
  "FAILED",
  "EXPIRED",
] as const;
export type BiometricVerificationStatus = (typeof biometricVerificationStatuses)[number];
export const biometricVerificationStatusEnum = pgEnum(
  "biometric_verification_status",
  biometricVerificationStatuses,
);
