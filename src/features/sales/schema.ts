/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unused-vars */
import { z } from "zod";
import {
  bookingStatuses,
  discountTypes,
  paymentMethods,
  paymentPlans,
  reservationPaymentTypes,
  reservationStatuses,
} from "@/db/schema/enums";
import {
  balloonTypes,
  installmentRoundingModes,
  optionalMilestoneModes,
} from "./calculator";
import {
  EMAIL_MESSAGE,
  isValidLandlineOrMobile,
  isValidMobilePhone,
  isValidPersonName,
  LANDLINE_PHONE_MESSAGE,
  MOBILE_PHONE_MESSAGE,
  PERSON_NAME_MESSAGE,
} from "@/lib/person";
import { paymentInstrumentIssues } from "@/lib/payment-instrument";
import type { PaymentMethod } from "@/db/schema/enums";

export const CNIC_REGEX = /^\d{5}-\d{7}-\d{1}$/;
export const PHONE_REGEX = /^((\+92)|(0092)|(0))?3\d{2}[-.\s]?\d{7}$/;
export const DECIMAL_PATTERN = /^-?\d+(\.\d{1,2})?$/;
export const POSITIVE_DECIMAL_PATTERN = /^\d+(\.\d{1,2})?$/;

/**
 * Normalizes any 13-digit string into the standard Pakistani CNIC format (12345-1234567-1).
 * If the input already has dashes or is not exactly 13 digits, it trims whitespace.
 */
export function formatCnic(val: unknown): string {
  if (typeof val !== "string") return "";
  const trimmed = val.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (digits.length === 13) {
    return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
  }
  return trimmed;
}

export const clientTitles = ["Mr", "Mrs", "Ms"] as const;
export type ClientTitle = (typeof clientTitles)[number];
export const clientTitleSchema = z.enum(clientTitles).default("Mr");

export const clientRelationPrefixes = ["S/O", "D/O", "W/O"] as const;
export const kinRelationPrefixes = ["S/O", "D/O", "W/O"] as const;
export const clientRelationPrefixSchema = z.enum(clientRelationPrefixes);
export const kinRelationPrefixSchema = z.enum(kinRelationPrefixes);

const personNameField = (requiredMessage: string) =>
  z
    .string()
    .trim()
    .min(2, requiredMessage)
    .max(120)
    .refine((val) => isValidPersonName(val), PERSON_NAME_MESSAGE);

const mobileField = z
  .string()
  .trim()
  .min(1, "Mobile number is required")
  .max(20)
  .refine(isValidMobilePhone, MOBILE_PHONE_MESSAGE);

const optionalPhone = z
  .string()
  .trim()
  .max(20)
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine((val) => val == null || isValidLandlineOrMobile(val), LANDLINE_PHONE_MESSAGE);

const optionalMobile = z
  .string()
  .trim()
  .max(20)
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine((val) => val == null || isValidMobilePhone(val), MOBILE_PHONE_MESSAGE);

export const clientSchema = z.object({
  title: clientTitleSchema,
  fullName: personNameField("Full name is required"),
  relationPrefix: clientRelationPrefixSchema,
  relationName: personNameField("Father/husband name is required"),
  cnic: z.preprocess(
    formatCnic,
    z
      .string()
      .trim()
      .regex(
        CNIC_REGEX,
        "CNIC must be 13 digits matching format 12345-1234567-1 (e.g. 35201-1234567-1)",
      ),
  ),
  phone: mobileField,
  phoneOffice: optionalPhone,
  phoneRes: optionalPhone,
  mobile2: optionalMobile,
  email: z
    .string()
    .trim()
    .max(120)
    .email(EMAIL_MESSAGE)
    .or(z.literal(""))
    .transform((val) => (val === "" ? null : val))
    .nullable()
    .optional(),
  homeAddress: z.string().trim().min(5, "Home address is required").max(300),
  postalAddress: z.string().trim().min(5, "Postal address is required").max(300),
});

export const nextOfKinSchema = z.object({
  name: personNameField("Next of kin name is required"),
  relationPrefix: kinRelationPrefixSchema,
  relationName: personNameField("Next of kin father/husband name is required"),
  relation: z.string().trim().min(2, "Relation is required").max(60),
  cnic: z.preprocess(
    (val) => (typeof val === "string" && val.trim() ? formatCnic(val) : val),
    z
      .string()
      .trim()
      .regex(
        CNIC_REGEX,
        "CNIC must be 13 digits matching format 12345-1234567-1 (e.g. 35201-1234567-1)",
      )
      .or(z.literal(""))
      .transform((val) => (val === "" ? null : val))
      .nullable()
      .optional(),
  ),
  phone: mobileField,
  address: z
    .string()
    .trim()
    .max(300)
    .or(z.literal(""))
    .transform((val) => (val === "" ? null : val))
    .nullable()
    .optional(),
});

export const requiredNextOfKinSchema = z.object({
  name: personNameField("Next of kin name is required"),
  relationPrefix: kinRelationPrefixSchema,
  relationName: personNameField("Next of kin father/husband name is required"),
  relation: z.string().trim().min(2, "Relation is required").max(60),
  cnic: z.preprocess(
    formatCnic,
    z
      .string()
      .trim()
      .regex(
        CNIC_REGEX,
        "Nominee CNIC must be 13 digits matching format 12345-1234567-1",
      ),
  ),
  phone: mobileField,
  address: z
    .string()
    .trim()
    .max(300)
    .or(z.literal(""))
    .transform((val) => (val === "" ? null : val))
    .nullable()
    .optional(),
});

const moneyField = (msg: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/,/g, ""))
    .refine((v) => POSITIVE_DECIMAL_PATTERN.test(v), msg);

const optionalMoneyField = (msg: string) =>
  z
    .string()
    .trim()
    .transform((v) => v.replace(/,/g, ""))
    .refine((v) => v === "" || POSITIVE_DECIMAL_PATTERN.test(v), msg)
    .optional();

function refineInstrument(
  method: PaymentMethod | undefined,
  chequeNo: string | undefined,
  bank: string | undefined,
  ctx: z.RefinementCtx,
  pathPrefix: Array<string | number> = [],
) {
  for (const issue of paymentInstrumentIssues(method, chequeNo, bank)) {
    ctx.addIssue({
      code: "custom",
      path: [...pathPrefix, issue.field],
      message: issue.message,
    });
  }
}

export const createReservationSchema = z
  .object({
    unitId: z.string().uuid(),
    client: clientSchema,
    nextOfKin: nextOfKinSchema.optional(),
    durationDays: z.number().int().min(1).max(365),
    customExpiryDate: z.string().optional(),
    tokenAmount: optionalMoneyField("Token amount must be a valid non-negative amount"),
    tokenPaymentType: z.enum(reservationPaymentTypes).optional().default("TOKEN"),
    targetDownPayment: optionalMoneyField(
      "Target down payment must be a valid non-negative amount",
    ),
    tokenPaymentMethod: z.enum(paymentMethods).optional(),
    tokenChequeNo: z.string().trim().max(50).optional(),
    tokenBank: z.string().trim().max(100).optional(),
    tokenReference: z.string().trim().max(120).optional(),
    tokenProofPath: z.string().trim().max(300).optional().nullable(),
    tokenProofMimeType: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(1000).optional(),
  })
  .superRefine((data, ctx) => {
    const token = data.tokenAmount?.replace(/,/g, "").trim();
    if (!token || token === "0" || token === "0.00") return;
    for (const issue of paymentInstrumentIssues(
      data.tokenPaymentMethod,
      data.tokenChequeNo,
      data.tokenBank,
    )) {
      ctx.addIssue({
        code: "custom",
        path: [issue.field === "chequeNo" ? "tokenChequeNo" : "tokenBank"],
        message: issue.message,
      });
    }
  });

export const cancelReservationSchema = z.object({
  reservationId: z.string().uuid(),
  reason: z.string().trim().min(5, "A reason of at least 5 characters is required"),
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export const extendReservationSchema = z.object({
  reservationId: z.string().uuid(),
  additionalDays: z.number().int().min(1).max(180),
});

export const recordReservationTokenPaymentSchema = z.object({
  reservationId: z.string().uuid(),
  amountPkr: moneyField("Payment amount must be greater than 0"),
  paymentType: z.enum(reservationPaymentTypes).optional().default("TOKEN"),
  method: z.enum(paymentMethods),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  reference: z.string().trim().max(120).optional(),
  paidAt: z.string().optional(),
  proofPath: z.string().trim().max(300).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional(),
  extendHold: z.boolean().optional().default(true),
  extendDays: z.number().int().min(1).max(180).optional().default(7),
});

export const voidReservationTokenPaymentSchema = z.object({
  paymentId: z.string().uuid(),
  reason: z.string().trim().min(5, "A reason of at least 5 characters is required"),
});

export const adjustDownPaymentShortfallSchema = z.object({
  bookingId: z.string().uuid(),
  rolloverAmountPkr: optionalMoneyField("Adjustment amount must be valid"),
  strategy: z.enum(["SPREAD_EVENLY", "DEDICATED_INSTALLMENT", "ADD_TO_POSSESSION"]),
  dedicatedDueDate: z.string().optional(),
  reason: z.string().trim().min(5, "A reason of at least 5 characters is required"),
});

export const bookingCommissionDisabledSchema = z.object({
  enabled: z.literal(false),
});

export const bookingCommissionEnabledSchema = z.object({
  enabled: z.literal(true),
  brokerName: z.string().trim().min(2, "Middleman full name is required").max(120),
  brokerCnic: z.preprocess(
    formatCnic,
    z
      .string()
      .trim()
      .regex(
        CNIC_REGEX,
        "Middleman CNIC must be 13 digits matching format 12345-1234567-1",
      ),
  ),
  brokerPhone: mobileField,
  commissionType: z.enum(discountTypes).default("PERCENT"),
  commissionValue: moneyField("Commission value must be valid"),
  paidNowPkr: optionalMoneyField("Commission paid amount must be valid"),
  method: z.enum(paymentMethods).default("CASH"),
  receiptNo: z.string().trim().max(80).optional(),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  proofPath: z.string().trim().max(300).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional(),
});

export const bookingCommissionSchema = z.discriminatedUnion("enabled", [
  bookingCommissionDisabledSchema,
  bookingCommissionEnabledSchema,
]);

export const recordCommissionPayoutSchema = z.object({
  commissionId: z.string().uuid(),
  amountPkr: moneyField("Payout amount must be greater than 0"),
  method: z.enum(paymentMethods),
  receiptNo: z.string().trim().max(80).optional(),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  paidAt: z.string().optional(),
  proofPath: z.string().trim().max(300).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional(),
});

export const voidCommissionPaymentSchema = z.object({
  paymentId: z.string().uuid(),
  reason: z.string().trim().min(5, "A reason of at least 5 characters is required"),
});

export const MAX_JOINT_BUYERS = 5;

export function formatJointNames(names: string[]): string {
  const cleaned = names.map((n) => n.trim()).filter(Boolean);
  if (cleaned.length <= 1) return cleaned[0] ?? "";
  if (cleaned.length === 2) return `${cleaned[0]} & ${cleaned[1]}`;
  return `${cleaned.slice(0, -1).join(", ")} & ${cleaned[cleaned.length - 1]}`;
}

export const jointBuyerSchema = z.object({
  client: clientSchema,
  nextOfKin: requiredNextOfKinSchema,
});

const uniqueJointCnics = (
  data: { client: { cnic: string }; jointBuyers?: Array<{ client: { cnic: string } }> },
  ctx: z.RefinementCtx,
) => {
  const extra = data.jointBuyers ?? [];
  if (extra.length > 4) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["jointBuyers"],
      message: "A unit can have at most 5 buyers.",
    });
  }
  const cnics = [data.client.cnic, ...extra.map((b) => b.client.cnic)].map((c) =>
    c.trim(),
  );
  if (new Set(cnics).size !== cnics.length) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["jointBuyers"],
      message: "Each joint buyer must have a distinct CNIC.",
    });
  }
};

export const createBookingSchema = z
  .object({
    unitId: z.string().uuid(),
    reservationId: z.string().uuid().optional(),
    client: clientSchema,
    nextOfKin: requiredNextOfKinSchema,
    jointBuyers: z.array(jointBuyerSchema).max(4).optional(),
    discountType: z.enum(discountTypes).optional(),
    discountValue: optionalMoneyField("Invalid discount value"),
    discountReason: z.string().trim().max(300).optional(),
    downPaymentType: z.enum(discountTypes).default("PERCENT"),
    downPaymentValue: optionalMoneyField("Down payment must be a valid amount"),
    downPaymentPkr: optionalMoneyField("Down payment must be a valid amount"),
    possessionType: z.enum(discountTypes).default("PERCENT"),
    possessionValue: optionalMoneyField("Possession amount must be a valid amount"),
    possessionAmountPkr: optionalMoneyField("Possession amount must be a valid amount"),
    optionalMilestoneMode: z.enum(optionalMilestoneModes).optional(),
    balloonType: z.enum(balloonTypes).default("PERCENT"),
    balloonValue: optionalMoneyField("Balloon payment must be a valid amount"),
    postPossessionType: z.enum(discountTypes).default("PERCENT"),
    postPossessionValue: optionalMoneyField(
      "Post-possession amount must be a valid amount",
    ),
    postPossessionDueDate: z.string().trim().optional(),
    adjustTokenAmount: z.boolean().optional().default(true),
    amountReceivedNowPkr: optionalMoneyField(
      "Amount received now must be a valid non-negative amount",
    ),
    plan: z.enum(paymentPlans),
    installmentCount: z.number().int().min(1).max(120),
    installmentRounding: z.enum(installmentRoundingModes).default("NEAREST_100"),
    bookingDate: z
      .string()
      .trim()
      .refine((val) => {
        if (val === "") return true;
        const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(val);
        if (!match) return false;
        const y = Number(match[1]);
        const m = Number(match[2]);
        const d = Number(match[3]);
        const dt = new Date(Date.UTC(y, m - 1, d));
        return (
          dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d
        );
      }, "Booking date must be a valid YYYY-MM-DD date")
      .optional(),
    startDate: z.string().min(1, "Start date is required"),
    paymentMethod: z.enum(paymentMethods).default("CASH"),
    chequeNo: z.string().trim().max(50).optional(),
    bank: z.string().trim().max(100).optional(),
    proofPath: z.string().trim().max(300).optional().nullable(),
    proofMimeType: z.string().trim().max(100).optional().nullable(),
    notes: z.string().trim().max(1000).optional(),
    commission: bookingCommissionSchema.optional(),
  })
  .superRefine(uniqueJointCnics)
  .superRefine((data, ctx) => {
    refineInstrument(data.paymentMethod, data.chequeNo, data.bank, ctx);
    if (data.commission?.enabled) {
      refineInstrument(
        data.commission.method,
        data.commission.chequeNo,
        data.commission.bank,
        ctx,
        ["commission"],
      );
    }
  });

export const recordPaymentSchema = z.object({
  bookingId: z.string().uuid(),
  amountPkr: moneyField("Amount must be greater than 0"),
  method: z.enum(paymentMethods),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  paidAt: z.string().optional(),
  proofPath: z.string().trim().max(300).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
  notes: z.string().trim().max(500).optional(),
});

export const returnBookingSchema = z.object({
  bookingId: z.string().uuid(),
  deductionType: z.enum(["AMOUNT", "PERCENT"]),
  deductionValue: moneyField("Deduction value must be valid"),
  commissionDeductedPkr: optionalMoneyField("Commission deduction must be valid"),
  method: z.enum(paymentMethods),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(10, "A reason of at least 10 characters is required"),
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export const createDirectSaleSchema = z
  .object({
    unitId: z.string().uuid(),
    client: clientSchema,
    nextOfKin: requiredNextOfKinSchema,
    jointBuyers: z.array(jointBuyerSchema).max(4).optional(),
    salePricePkr: moneyField("Sale price must be valid"),
    priceAdjustmentReason: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(1000).optional(),
    paymentMethod: z.enum(paymentMethods).default("CASH"),
    chequeNo: z.string().trim().max(50).optional(),
    bank: z.string().trim().max(100).optional(),
    proofPath: z.string().trim().max(300).optional().nullable(),
    proofMimeType: z.string().trim().max(100).optional().nullable(),
  })
  .superRefine(uniqueJointCnics)
  .superRefine((data, ctx) => {
    refineInstrument(data.paymentMethod, data.chequeNo, data.bank, ctx);
  });

export const correctImportedSaleSchema = z.object({
  unitId: z.string().uuid(),
  expectedVersion: z.number().int().positive(),
  reason: z.string().trim().min(10, "A reason of at least 10 characters is required"),
});

export const approveDiscountSchema = z.object({
  bookingId: z.string().uuid(),
});

export const rejectDiscountSchema = z.object({
  bookingId: z.string().uuid(),
  reason: z.string().trim().min(10, "A reason of at least 10 characters is required"),
});

export const buybackSaleSchema = z.object({
  unitId: z.string().uuid(),
  saleId: z.string().uuid().optional(),
  bookingId: z.string().uuid().optional(),
  grossBuybackAmountPkr: optionalMoneyField("Gross buyback amount must be valid"),
  commissionDeductedPkr: optionalMoneyField("Commission deduction must be valid"),
  buybackAmountPkr: moneyField("Buyback amount must be valid"),
  method: z.enum(paymentMethods),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  paidAt: z.string().optional(),
  reason: z.string().trim().min(10, "A reason of at least 10 characters is required"),
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export type ClientInput = z.infer<typeof clientSchema>;
export type NextOfKinInput = z.infer<typeof nextOfKinSchema>;
export type RequiredNextOfKinInput = z.infer<typeof requiredNextOfKinSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type ReturnBookingInput = z.infer<typeof returnBookingSchema>;
export type JointBuyerInput = z.infer<typeof jointBuyerSchema>;
export type CreateDirectSaleInput = z.infer<typeof createDirectSaleSchema>;
export type CorrectImportedSaleInput = z.infer<typeof correctImportedSaleSchema>;
export type ApproveDiscountInput = z.infer<typeof approveDiscountSchema>;
export type RejectDiscountInput = z.infer<typeof rejectDiscountSchema>;
export type BuybackSaleInput = z.infer<typeof buybackSaleSchema>;
export type BookingCommissionInput = z.infer<typeof bookingCommissionSchema>;
export type RecordCommissionPayoutInput = z.infer<typeof recordCommissionPayoutSchema>;
export type VoidCommissionPaymentInput = z.infer<typeof voidCommissionPaymentSchema>;
