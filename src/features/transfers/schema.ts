import { z } from "zod";
import { paymentMethods } from "@/db/schema/enums";
import { paymentInstrumentIssues } from "@/lib/payment-instrument";
import {
  clientSchema,
  formatCnic,
  CNIC_REGEX,
  clientRelationPrefixSchema,
  requiredNextOfKinSchema,
} from "@/features/sales/schema";

const moneyPattern = z
  .string()
  .min(1, "Amount is required")
  .transform((v) => v.replace(/,/g, ""))
  .refine((v) => /^\d+(\.\d{1,2})?$/.test(v), "Invalid PKR amount format");

const optionalText = z
  .string()
  .trim()
  .max(300)
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional();

const attorneySchema = z.object({
  name: z.string().trim().min(2, "Attorney name is required").max(120),
  relationPrefix: clientRelationPrefixSchema,
  relationName: z.string().trim().min(2, "Father/husband name is required").max(120),
  cnic: z.preprocess(
    formatCnic,
    z.string().trim().regex(CNIC_REGEX, "CNIC must match 12345-1234567-1"),
  ),
  address: z.string().trim().min(5, "Address is required").max(300),
  proofPath: z.string().trim().min(8, "Power of attorney scan is required").max(400),
  proofMimeType: z.string().trim().min(3).max(100),
  proofFileName: z.string().trim().max(180).optional().nullable(),
});

export const assignorAttorneyInputSchema = z.object({
  clientId: z.string().uuid(),
  hasAttorney: z.boolean(),
  attorney: attorneySchema.optional().nullable(),
});

export const createTransferRequestSchema = z
  .object({
    fromClientId: z.string().uuid(),
    unitId: z.string().uuid(),
    assignors: z.array(assignorAttorneyInputSchema).min(1).max(5),
    existingToClientId: z.string().uuid().optional().nullable(),
    newBuyer: clientSchema.optional().nullable(),
    newBuyerKin: requiredNextOfKinSchema.optional().nullable(),
    toHasAttorney: z.boolean().default(false),
    toAttorney: attorneySchema.optional().nullable(),
    feeAmountPkr: moneyPattern,
    feeWaiverReason: optionalText,
    feeMethod: z.enum(paymentMethods, { message: "Payment method is required" }),
    feeChequeNo: z.string().trim().max(80).optional().nullable(),
    feeBank: z.string().trim().max(120).optional().nullable(),
    feeReference: z.string().trim().max(160).optional().nullable(),
    feePaidAt: z.string().optional().nullable(),
    feeProofPath: z.string().trim().max(400).optional().nullable(),
    feeProofMimeType: z.string().trim().max(100).optional().nullable(),
    notes: optionalText,
    witness1Name: optionalText,
    witness2Name: optionalText,
  })
  .superRefine((data, ctx) => {
    if (!data.existingToClientId && !data.newBuyer) {
      ctx.addIssue({
        code: "custom",
        path: ["newBuyer"],
        message: "Select an existing client or enter the new buyer's details.",
      });
    }
    if (data.newBuyer && !data.newBuyerKin) {
      ctx.addIssue({
        code: "custom",
        path: ["newBuyerKin"],
        message: "Next of kin is required for a new buyer.",
      });
    }
    for (const [index, assignor] of data.assignors.entries()) {
      if (assignor.hasAttorney && !assignor.attorney) {
        ctx.addIssue({
          code: "custom",
          path: ["assignors", index, "attorney"],
          message: "Attorney details and a power of attorney scan are required.",
        });
      }
    }
    if (data.toHasAttorney && !data.toAttorney) {
      ctx.addIssue({
        code: "custom",
        path: ["toAttorney"],
        message: "Buyer attorney details and a power of attorney scan are required.",
      });
    }
    const feePaisa = Number(data.feeAmountPkr);
    if (feePaisa > 0 && !data.feeProofPath) {
      ctx.addIssue({
        code: "custom",
        path: ["feeProofPath"],
        message: "Upload payment proof for the transfer fee.",
      });
    }
    if (feePaisa === 0 && !(data.feeWaiverReason && data.feeWaiverReason.length >= 5)) {
      ctx.addIssue({
        code: "custom",
        path: ["feeWaiverReason"],
        message: "A waiver reason is required when the transfer fee is Rs 0.",
      });
    }
    if (feePaisa > 0) {
      for (const issue of paymentInstrumentIssues(
        data.feeMethod,
        data.feeChequeNo,
        data.feeBank,
      )) {
        ctx.addIssue({
          code: "custom",
          path: [issue.field === "chequeNo" ? "feeChequeNo" : "feeBank"],
          message: issue.message,
        });
      }
    }
  });

export const approveTransferSchema = z.object({
  transferId: z.string().uuid(),
  agreementDate: z.string().trim().min(8).optional().nullable(),
  witness1Name: optionalText,
  witness2Name: optionalText,
  notes: optionalText,
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export const rejectTransferSchema = z.object({
  transferId: z.string().uuid(),
  reason: z.string().trim().min(8, "Rejection reason must be at least 8 characters"),
});

export const cancelTransferSchema = z.object({
  transferId: z.string().uuid(),
  reason: z.string().trim().min(8, "Cancel reason must be at least 8 characters"),
});

export const completeTransferSchema = z.object({
  transferId: z.string().uuid(),
  biometricVerificationId: z.string().uuid().optional().nullable(),
  biometricOverrideReason: z.string().trim().max(400).optional().nullable(),
});

export const completeSignedTransferUploadSchema = z.object({
  transferId: z.string().uuid(),
  storagePath: z.string().trim().min(8).max(400),
  mimeType: z.string().trim().min(3).max(100),
  fileName: z.string().trim().max(180).optional().nullable(),
});

export const createTransferProofUrlSchema = z.object({
  mimeType: z.enum(["image/jpeg", "image/png", "image/webp", "application/pdf"], {
    message: "File must be a JPG, PNG, WebP image or PDF",
  }),
  kind: z.enum(["POA", "SIGNED_AGREEMENT"]).default("POA"),
  transferId: z.string().uuid().optional(),
  fileExt: z.string().trim().min(1).max(10).optional(),
  sizeBytes: z
    .number()
    .int()
    .positive()
    .max(5 * 1024 * 1024),
});

export const saveTransferFeeSettingSchema = z.object({
  transferFeePkr: moneyPattern,
});

export type CreateTransferRequestInput = z.infer<typeof createTransferRequestSchema>;
