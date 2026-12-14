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

const optionalPhone = z
  .string()
  .trim()
  .max(20)
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional();

export const clientSchema = z.object({
  title: clientTitleSchema,
  fullName: z.string().trim().min(2, "Full name is required").max(120),
  relationPrefix: clientRelationPrefixSchema,
  relationName: z.string().trim().min(2, "Father/husband name is required").max(120),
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
  phone: z.string().trim().min(10, "Phone number is required").max(20),
  phoneOffice: optionalPhone,
  phoneRes: optionalPhone,
  mobile2: optionalPhone,
  email: z
    .string()
    .trim()
    .email("Invalid email address")
    .max(120)
    .or(z.literal(""))
    .transform((val) => (val === "" ? null : val))
    .nullable()
    .optional(),
  homeAddress: z.string().trim().min(5, "Home address is required").max(300),
  postalAddress: z.string().trim().min(5, "Postal address is required").max(300),
});

export const nextOfKinSchema = z.object({
  name: z.string().trim().min(2, "Next of kin name is required").max(120),
  relationPrefix: kinRelationPrefixSchema,
  relationName: z
    .string()
    .trim()
    .min(2, "Next of kin father/husband name is required")
    .max(120),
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
  phone: z.string().trim().min(10, "Phone number is required").max(20),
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
  name: z.string().trim().min(2, "Next of kin name is required").max(120),
  relationPrefix: kinRelationPrefixSchema,
  relationName: z
    .string()
    .trim()
    .min(2, "Next of kin father/husband name is required")
    .max(120),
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
  phone: z.string().trim().min(10, "Phone number is required").max(20),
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

export const createReservationSchema = z.object({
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
});

export const cancelReservationSchema = z.object({
  reservationId: z.string().uuid(),
  reason: z.string().trim().min(5, "A reason of at least 5 characters is required"),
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
  brokerPhone: z.string().trim().min(10, "Middleman phone number is required").max(20),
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

export const createBookingSchema = z.object({
  unitId: z.string().uuid(),
  reservationId: z.string().uuid().optional(),
  client: clientSchema,
  nextOfKin: requiredNextOfKinSchema,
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
});

export const createDirectSaleSchema = z.object({
  unitId: z.string().uuid(),
  client: clientSchema,
  nextOfKin: requiredNextOfKinSchema,
  salePricePkr: moneyField("Sale price must be valid"),
  priceAdjustmentReason: z.string().trim().max(300).optional(),
  notes: z.string().trim().max(1000).optional(),
  paymentMethod: z.enum(paymentMethods).default("CASH"),
  chequeNo: z.string().trim().max(50).optional(),
  bank: z.string().trim().max(100).optional(),
  proofPath: z.string().trim().max(300).optional().nullable(),
  proofMimeType: z.string().trim().max(100).optional().nullable(),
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
});

export type ClientInput = z.infer<typeof clientSchema>;
export type NextOfKinInput = z.infer<typeof nextOfKinSchema>;
export type RequiredNextOfKinInput = z.infer<typeof requiredNextOfKinSchema>;
export type CreateReservationInput = z.infer<typeof createReservationSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type RecordPaymentInput = z.infer<typeof recordPaymentSchema>;
export type ReturnBookingInput = z.infer<typeof returnBookingSchema>;
export type CreateDirectSaleInput = z.infer<typeof createDirectSaleSchema>;
export type BuybackSaleInput = z.infer<typeof buybackSaleSchema>;
export type BookingCommissionInput = z.infer<typeof bookingCommissionSchema>;
export type RecordCommissionPayoutInput = z.infer<typeof recordCommissionPayoutSchema>;
export type VoidCommissionPaymentInput = z.infer<typeof voidCommissionPaymentSchema>;
