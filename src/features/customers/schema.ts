import { z } from "zod";
import {
  clientRelationPrefixSchema,
  clientTitleSchema,
  CNIC_REGEX,
  formatCnic,
} from "@/features/sales/schema";

export const customerFilters = ["all", "overdue", "booked", "reserved", "sold"] as const;
export type CustomerFilter = (typeof customerFilters)[number];

export const listCustomersSchema = z.object({
  q: z.string().trim().max(120).optional().default(""),
  filter: z.enum(customerFilters).optional().default("all"),
  page: z.coerce.number().int().min(1).optional().default(1),
  pageSize: z.coerce.number().int().min(10).max(100).optional().default(25),
});

export type ListCustomersInput = z.input<typeof listCustomersSchema>;

const PERSON_NAME_REGEX = /^[A-Za-z][A-Za-z\s.'-]*$/;
const TWO_LETTERS_REGEX = /[A-Za-z].*[A-Za-z]/;
const PAK_MOBILE_REGEX = /^(?:\+92|0092|0)3\d{9}$/;
const PAK_LANDLINE_REGEX = /^0[1-9]\d{7,9}$/;
const INTL_PHONE_REGEX = /^\+[1-9]\d{9,14}$/;

function stripPhoneSeparators(value: string): string {
  return value.replace(/[\s().-]/g, "");
}

export function isValidMobilePhone(value: string): boolean {
  const cleaned = stripPhoneSeparators(value.trim());
  return PAK_MOBILE_REGEX.test(cleaned) || INTL_PHONE_REGEX.test(cleaned);
}

export function isValidLandlineOrMobile(value: string): boolean {
  const cleaned = stripPhoneSeparators(value.trim());
  return (
    PAK_MOBILE_REGEX.test(cleaned) ||
    PAK_LANDLINE_REGEX.test(cleaned) ||
    INTL_PHONE_REGEX.test(cleaned)
  );
}

function personNameSchema(label: string) {
  return z
    .string()
    .trim()
    .min(1, `${label} is required`)
    .min(2, `${label} must be at least 2 characters`)
    .max(120, `${label} must be at most 120 characters`)
    .refine(
      (val) => PERSON_NAME_REGEX.test(val) && TWO_LETTERS_REGEX.test(val),
      `${label} can only contain letters, spaces, dots, hyphens, or apostrophes`,
    );
}

const optionalMobileSchema = z
  .string()
  .trim()
  .max(20, "Mobile number is too long")
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => val == null || isValidMobilePhone(val),
    "Enter a valid mobile number (e.g. 0300-1234567 or +92 300 1234567)",
  );

const optionalLandlineSchema = z
  .string()
  .trim()
  .max(20, "Phone number is too long")
  .or(z.literal(""))
  .transform((val) => (val === "" ? null : val))
  .nullable()
  .optional()
  .refine(
    (val) => val == null || isValidLandlineOrMobile(val),
    "Enter a valid phone number (e.g. 051-1234567 or 0300-1234567)",
  );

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
    .refine(
      isValidMobilePhone,
      "Enter a valid mobile number (e.g. 0300-1234567 or +92 300 1234567)",
    ),
  mobile2: optionalMobileSchema,
  phoneOffice: optionalLandlineSchema,
  phoneRes: optionalLandlineSchema,
  email: z
    .string()
    .trim()
    .max(120, "Email must be at most 120 characters")
    .email("Enter a valid email address (e.g. name@example.com)")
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
