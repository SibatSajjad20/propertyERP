import {
  CLIENT_REQUIRED_DOC_TYPES,
  DOC_TYPE_LABELS,
  KIN_REQUIRED_DOC_TYPES,
} from "@/features/documents/constants";
import type { DocumentType, PaymentMethod } from "@/db/schema/enums";
import {
  EMAIL_MESSAGE,
  isValidLandlineOrMobile,
  isValidMobilePhone,
  isValidOptionalEmail,
  isValidPersonName,
  LANDLINE_PHONE_MESSAGE,
  MOBILE_PHONE_MESSAGE,
  PERSON_NAME_MESSAGE,
} from "@/lib/person";
import { paymentInstrumentIssues } from "@/lib/payment-instrument";
import { CNIC_REGEX, formatCnic, type ClientInput, type NextOfKinInput } from "./schema";

export type StepIssue = {
  key: string;
  field?: string;
  message: string;
};

type DocSlot = { id?: string; pendingFile?: unknown } | null | undefined;
export type DocPresenceMap = Partial<Record<string, DocSlot>>;

function issue(key: string, field: string | undefined, message: string): StepIssue {
  return field ? { key, field, message } : { key, message };
}

function nameIssue(
  who: string,
  value: string,
  key: string,
  field: string,
  label: string,
) {
  const trimmed = value.trim();
  if (trimmed.length < 2) {
    return issue(key, field, `${who}: enter the ${label}.`);
  }
  if (!isValidPersonName(trimmed)) {
    return issue(key, field, `${who}: ${PERSON_NAME_MESSAGE}.`);
  }
  return null;
}

function mobileIssue(
  who: string,
  value: string,
  key: string,
  field: string,
  label: string,
) {
  const trimmed = value.trim();
  if (!trimmed) {
    return issue(key, field, `${who}: ${label} is required.`);
  }
  if (!isValidMobilePhone(trimmed)) {
    return issue(key, field, `${who}: ${MOBILE_PHONE_MESSAGE}`);
  }
  return null;
}

export function slotHasFile(slot: DocSlot): boolean {
  if (!slot) return false;
  if (slot.pendingFile) return true;
  return Boolean(slot.id);
}

export function clientFieldIssues(
  client: ClientInput,
  who: string,
  keyPrefix: string,
): StepIssue[] {
  const issues: StepIssue[] = [];
  const fullName = nameIssue(
    who,
    client.fullName,
    `${keyPrefix}fullName`,
    "fullName",
    "full name",
  );
  if (fullName) issues.push(fullName);
  const relationName = nameIssue(
    who,
    client.relationName,
    `${keyPrefix}relationName`,
    "relationName",
    "father or husband name next to S/O, D/O, or W/O",
  );
  if (relationName) issues.push(relationName);
  const digits = client.cnic.replace(/\D/g, "").length;
  if (!CNIC_REGEX.test(formatCnic(client.cnic))) {
    issues.push(
      issue(
        `${keyPrefix}cnic`,
        "cnic",
        `${who}: CNIC must be 13 digits in the form 12345-1234567-1 (currently ${digits}).`,
      ),
    );
  }
  const phone = mobileIssue(who, client.phone, `${keyPrefix}phone`, "phone", "mobile");
  if (phone) issues.push(phone);
  if (!isValidOptionalEmail(client.email)) {
    issues.push(issue(`${keyPrefix}email`, "email", `${who}: ${EMAIL_MESSAGE}`));
  }
  if (client.mobile2?.trim() && !isValidMobilePhone(client.mobile2)) {
    issues.push(
      issue(`${keyPrefix}mobile2`, "mobile2", `${who}: ${MOBILE_PHONE_MESSAGE}`),
    );
  }
  if (client.phoneOffice?.trim() && !isValidLandlineOrMobile(client.phoneOffice)) {
    issues.push(
      issue(
        `${keyPrefix}phoneOffice`,
        "phoneOffice",
        `${who}: ${LANDLINE_PHONE_MESSAGE}`,
      ),
    );
  }
  if (client.phoneRes?.trim() && !isValidLandlineOrMobile(client.phoneRes)) {
    issues.push(
      issue(`${keyPrefix}phoneRes`, "phoneRes", `${who}: ${LANDLINE_PHONE_MESSAGE}`),
    );
  }
  if (client.homeAddress.trim().length < 5) {
    issues.push(
      issue(
        `${keyPrefix}homeAddress`,
        "homeAddress",
        `${who}: home address must be at least 5 characters.`,
      ),
    );
  }
  if (client.postalAddress.trim().length < 5) {
    issues.push(
      issue(
        `${keyPrefix}postalAddress`,
        "postalAddress",
        `${who}: postal address is required. Tick “Same as home address” if it matches.`,
      ),
    );
  }
  return issues;
}

export function isKinStarted(kin: NextOfKinInput): boolean {
  return Boolean(
    kin.name.trim() ||
    kin.relationName.trim() ||
    kin.relation.trim() ||
    kin.phone.trim() ||
    kin.cnic?.trim() ||
    kin.address?.trim(),
  );
}

export function kinFieldIssues(
  kin: NextOfKinInput,
  who: string,
  keyPrefix: string,
  options: { required?: boolean } = { required: true },
): StepIssue[] {
  const required = options.required !== false;
  if (!required && !isKinStarted(kin)) return [];

  const issues: StepIssue[] = [];
  const name = nameIssue(who, kin.name, `${keyPrefix}name`, "name", "nominee name");
  if (name) issues.push(name);
  const relationName = nameIssue(
    who,
    kin.relationName,
    `${keyPrefix}kinRelationName`,
    "kinRelationName",
    "nominee’s father or husband name",
  );
  if (relationName) issues.push(relationName);
  if (kin.relation.trim().length < 2) {
    issues.push(
      issue(
        `${keyPrefix}relation`,
        "relation",
        `${who}: enter how the nominee is related (for example Spouse, Son, Brother).`,
      ),
    );
  }
  const phone = mobileIssue(
    who,
    kin.phone,
    `${keyPrefix}kinPhone`,
    "kinPhone",
    "nominee phone",
  );
  if (phone) issues.push(phone);
  const digits = (kin.cnic || "").replace(/\D/g, "").length;
  if (!kin.cnic?.trim() || !CNIC_REGEX.test(formatCnic(kin.cnic))) {
    issues.push(
      issue(
        `${keyPrefix}kinCnic`,
        "kinCnic",
        `${who}: nominee CNIC must be 13 digits (currently ${digits}).`,
      ),
    );
  }
  return issues;
}

export function instrumentStepIssues(
  method: PaymentMethod | undefined,
  chequeNo: string,
  bank: string,
  who = "Payment",
  keyPrefix = "",
): StepIssue[] {
  return paymentInstrumentIssues(method, chequeNo, bank).map((item) =>
    issue(`${keyPrefix}${item.field}`, item.field, `${who}: ${item.message}`),
  );
}

export function duplicateBuyerIssues(
  buyers: Array<{ label: string; keyPrefix: string; client: ClientInput }>,
): StepIssue[] {
  const issues: StepIssue[] = [];
  const byCnic = new Map<string, string>();
  const byIdentity = new Map<string, string>();

  for (const buyer of buyers) {
    const cnic = formatCnic(buyer.client.cnic);
    if (CNIC_REGEX.test(cnic)) {
      const previous = byCnic.get(cnic);
      if (previous) {
        issues.push(
          issue(
            `${buyer.keyPrefix}cnic`,
            "cnic",
            `${buyer.label} has the same CNIC as ${previous}. Each buyer must be a different person.`,
          ),
        );
      } else {
        byCnic.set(cnic, buyer.label);
      }
    }

    const name = buyer.client.fullName.trim().toLowerCase();
    const phone = buyer.client.phone.replace(/\D/g, "");
    if (name.length < 2 || phone.length < 10) continue;
    const identity = `${name}|${phone}`;
    const previous = byIdentity.get(identity);
    const cnicAlreadyFlagged = issues.some(
      (item) =>
        item.key === `${buyer.keyPrefix}cnic` && item.message.includes("same CNIC"),
    );
    if (previous && !cnicAlreadyFlagged) {
      issues.push(
        issue(
          `${buyer.keyPrefix}fullName`,
          "fullName",
          `${buyer.label} matches ${previous} (same name and mobile). Enter the other buyer’s own details, or remove the co-buyer.`,
        ),
      );
    } else if (!previous) {
      byIdentity.set(identity, buyer.label);
    }
  }

  return issues;
}

function docLabel(kind: "client" | "kin", docType: DocumentType) {
  if (kind === "kin") {
    return docType === "KIN_PHOTO"
      ? "nominee passport photo"
      : `nominee ${DOC_TYPE_LABELS[docType].toLowerCase()}`;
  }
  return DOC_TYPE_LABELS[docType].toLowerCase();
}

export function missingRequiredDocIssues(
  docs: DocPresenceMap,
  who: string,
  kind: "client" | "kin",
  keyPrefix: string,
): StepIssue[] {
  const required = kind === "client" ? CLIENT_REQUIRED_DOC_TYPES : KIN_REQUIRED_DOC_TYPES;
  const issues: StepIssue[] = [];
  for (const docType of required) {
    if (slotHasFile(docs[docType])) continue;
    const key =
      kind === "kin" && docType === "CNIC_FRONT"
        ? `${keyPrefix}KIN_CNIC_FRONT`
        : kind === "kin" && docType === "CNIC_BACK"
          ? `${keyPrefix}KIN_CNIC_BACK`
          : `${keyPrefix}${docType}`;
    issues.push(
      issue(
        key,
        "document",
        `${who}: upload the ${docLabel(kind, docType)}. It is required.`,
      ),
    );
  }
  return issues;
}

export function fieldErrorsForPrefix(
  issues: StepIssue[],
  keyPrefix: string,
): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  for (const item of issues) {
    if (!item.field || item.field === "document") continue;
    const matches =
      keyPrefix === "" ? !item.key.includes("_") : item.key.startsWith(keyPrefix);
    if (!matches) continue;
    const detail = item.message.includes(": ")
      ? item.message.slice(item.message.indexOf(": ") + 2)
      : item.message;
    errors[item.field] = detail;
  }
  return errors;
}

export function documentErrorsFromIssues(
  issues: StepIssue[],
): Partial<Record<string, string>> {
  const errors: Partial<Record<string, string>> = {};
  for (const item of issues) {
    if (item.field !== "document") continue;
    errors[item.key] = "Required";
  }
  return errors;
}
