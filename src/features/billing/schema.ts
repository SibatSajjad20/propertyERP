import { z } from "zod";

export const createInvoiceSchema = z.object({
  bookingId: z.string().uuid().optional(),
  reservationId: z.string().uuid().optional(),
  mode: z.enum(["INSTALLMENTS", "DOWN_PAYMENT", "CONSOLIDATED_DUE", "RESERVATION_TOKEN"]),
  installmentIds: z.array(z.string().uuid()).optional(),
  includeSurcharge: z.boolean().default(true),
  dueDate: z.string().optional(),
  notes: z.string().max(400).optional(),
  signatoryId: z.string().uuid().optional(),
});

export type CreateInvoiceInput = z.input<typeof createInvoiceSchema>;

export const cancelInvoiceSchema = z.object({
  invoiceId: z.string().uuid(),
  reason: z.string().trim().min(3, "Reason must be at least 3 characters").max(400),
});

export type CancelInvoiceInput = z.input<typeof cancelInvoiceSchema>;
