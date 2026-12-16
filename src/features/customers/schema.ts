import { z } from "zod";
import { clientSchema } from "@/features/sales/schema";

export const customerFilters = ["all", "overdue", "booked", "reserved", "sold"] as const;
export type CustomerFilter = (typeof customerFilters)[number];

export const listCustomersSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  filter: z.enum(customerFilters).optional().default("all"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(100).optional().default(25),
});

export type ListCustomersInput = z.input<typeof listCustomersSchema>;

export const updateCustomerSchema = clientSchema.extend({
  clientId: z.string().uuid("Invalid client ID"),
});

export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
