import { z } from "zod";
import { paymentCategories, paymentMethods } from "@/db/schema/enums";
import { paymentInstrumentIssues } from "@/lib/payment-instrument";

const moneyPattern = z
  .string()
  .min(1, "Amount is required")
  .transform((v) => v.replace(/,/g, ""))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), "Invalid PKR amount format");

const optionalMoneyPattern = z
  .string()
  .transform((v) => v.replace(/,/g, ""))
  .refine((v) => v === "" || /^\d+(\.\d{1,2})?$/.test(v), "Invalid PKR amount format")
  .optional()
  .nullable();

export const recordInstallmentPaymentSchema = z
  .object({
    bookingId: z.string().uuid("Valid booking ID is required"),
    amountPkr: moneyPattern,
    surchargeAmountPkr: optionalMoneyPattern,
    category: z.enum(paymentCategories).optional(),
    method: z.enum(paymentMethods, {
      message: "Valid payment method is required",
    }),
    chequeNo: z.string().optional().nullable(),
    bank: z.string().optional().nullable(),
    paidAt: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    idempotencyKey: z.string().trim().min(8).max(128).optional().nullable(),
    proofPath: z.string().trim().max(300).optional().nullable(),
    proofMimeType: z.string().trim().max(100).optional().nullable(),
  })
  .superRefine((data, ctx) => {
    for (const issue of paymentInstrumentIssues(data.method, data.chequeNo, data.bank)) {
      ctx.addIssue({
        code: "custom",
        path: [issue.field],
        message: issue.message,
      });
    }
  });

export const waiveInstallmentSurchargeSchema = z.object({
  installmentId: z.string().uuid("Valid installment ID is required"),
  waiveFull: z.boolean().default(true),
  waiveAmountPkr: optionalMoneyPattern,
  reason: z.string().trim().min(5, "Waiver reason must be at least 5 characters"),
});

export const toggleBookingSurchargeExemptSchema = z.object({
  bookingId: z.string().uuid("Valid booking ID is required"),
  exempt: z.boolean(),
  reason: z.string().trim().min(5, "Reason must be at least 5 characters"),
});

export type RecordInstallmentPaymentInput = z.infer<
  typeof recordInstallmentPaymentSchema
>;

export const editPaymentSchema = z
  .object({
    paymentId: z.string().uuid("Valid payment ID is required"),
    amountPkr: moneyPattern,
    method: z.enum(paymentMethods, {
      message: "Valid payment method is required",
    }),
    chequeNo: z.string().optional().nullable(),
    bank: z.string().optional().nullable(),
    paidAt: z.string().optional().nullable(),
    notes: z.string().optional().nullable(),
    proofPath: z.string().trim().max(300).optional().nullable(),
    proofMimeType: z.string().trim().max(100).optional().nullable(),
    clearProof: z.boolean().optional(),
    reason: z.string().min(5, "Reason must be at least 5 characters"),
  })
  .superRefine((data, ctx) => {
    for (const issue of paymentInstrumentIssues(data.method, data.chequeNo, data.bank)) {
      ctx.addIssue({
        code: "custom",
        path: [issue.field],
        message: issue.message,
      });
    }
  });

export type EditPaymentInput = z.infer<typeof editPaymentSchema>;

export const voidPaymentSchema = z.object({
  paymentId: z.string().uuid("Valid payment ID is required"),
  reason: z.string().min(5, "Reason must be at least 5 characters"),
});

export type VoidPaymentInput = z.infer<typeof voidPaymentSchema>;

export const rescheduleInstallmentsSchema = z.object({
  bookingId: z.string().uuid("Valid booking ID is required"),
  installments: z
    .array(
      z.object({
        seq: z.number().int().positive(),
        dueDate: z.string().min(1, "Due date is required"),
        amountPkr: z
          .string()
          .transform((v) => v.replace(/,/g, ""))
          .refine(
            (v) => /^\d+(\.\d{1,2})?$/.test(v),
            "Invalid installment amount format",
          ),
      }),
    )
    .min(1, "At least one installment is required"),
  reason: z.string().min(5, "Reason must be at least 5 characters"),
});

export type RescheduleInstallmentsInput = z.infer<typeof rescheduleInstallmentsSchema>;

export const searchInstallmentsSchema = z.object({
  q: z.string().optional(),
});

export type SearchInstallmentsInput = z.infer<typeof searchInstallmentsSchema>;
