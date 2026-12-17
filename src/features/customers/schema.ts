import { z } from "zod";
import {
  clientRelationPrefixSchema,
  clientTitleSchema,
  CNIC_REGEX,
  formatCnic,
} from "@/features/sales/schema";
import {
  EMAIL_MESSAGE,
  isValidLandlineOrMobile,
  isValidMobilePhone,
  isValidPersonName,
  LANDLINE_PHONE_MESSAGE,
  MOBILE_PHONE_MESSAGE,
  PERSON_NAME_MESSAGE,
} from "@/lib/person";

export const customerFilters = ["all", "overdue", "booked", "reserved", "sold"] as const;
export type CustomerFilter = (typeof customerFilters)[number];

export const listCustomersSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  filter: z.enum(customerFilters).optional().default("all"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(100).optional().default(25),
});

export type ListCustomersInput = z.input<typeof listCustomersSchema>;

export { isValidLandlineOrMobile, isValidMobilePhone } from "@/lib/person";

function personNameSchema(label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .min(2, `${label} must be at least 2 characters`)
    .max(120, `${label} must be at most 120 characters`)
    .refine((val) => isValidPersonName(val), `${label}: ${PERSON_NAME_MESSAGE}`);
}

const optionalMobileSchema = z
  .string()
  .trim()
  .max(20, "Mobile number is too long")
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine((val) => val == null || isValidMobilePhone(val), MOBILE_PHONE_MESSAGE);

const optionalLandlineSchema = z
  .string()
  .trim()
  .max(20, "Phone number is too long")
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine((val) => val == null || isValidLandlineOrMobile(val), LANDLINE_PHONE_MESSAGE);

export const customerFormSchema = z.object({
  title: clientTitleSchema,
  fullName: personNameSchema("Full name"),
  relationPrefix: clientRelationPrefixSchema,
  relationName: personNameSchema("Father / husband name"),
  cnic: z.preprocess(
    formatCnic,
    z
      .string()
      .trim()
      .min(1, "CNIC is required")
      .regex(CNIC_REGEX, "CNIC must be 13 digits (e.g. 12345-1234567-1)"),
  ),
  phone: z
    .string()
    .trim()
    .min(1, "Primary phone is required")
    .max(20, "Phone number is too long")
    .refine(isValidMobilePhone, MOBILE_PHONE_MESSAGE),
  mobile2: optionalMobileSchema,
  phoneOffice: optionalLandlineSchema,
  phoneRes: optionalLandlineSchema,
  email: z
    .string()
    .trim()
    .max(120, "Email must be at most 120 characters")
    .email(EMAIL_MESSAGE)
    .or(z.literal(""))
    .transform((val) => (val === "" ? null : val))
    .nullable()
    .optional(),
  homeAddress: z
    .string()
    .trim()
    .min(1, "Present / home address is required")
    .min(5, "Address must be at least 5 characters")
    .max(300, "Address must be at most 300 characters"),
  postalAddress: z
    .string()
    .trim()
    .min(1, "Postal / permanent address is required")
    .min(5, "Address must be at least 5 characters")
    .max(300, "Address must be at most 300 characters"),
});

export type CustomerFormInput = z.input<typeof customerFormSchema>;

export const updateCustomerSchema = customerFormSchema.extend({
  clientId: z.string().uuid("Invalid client ID"),
});

export type UpdateCustomerInput = z.input<typeof updateCustomerSchema>;
