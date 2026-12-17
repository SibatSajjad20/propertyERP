import type { ClientInput, NextOfKinInput } from "./schema";
import type { DocSlotMap } from "@/features/documents/components/document-fields";
import { MAX_JOINT_BUYERS } from "./schema";

export type BuyerDraft = {
  client: ClientInput;
  nextOfKin: NextOfKinInput;
  clientId: string | null;
  kinId: string | null;
  clientDocs: DocSlotMap;
  kinDocs: DocSlotMap;
};

export const emptyClientDraft = (): ClientInput => ({
  title: "Mr",
  fullName: "",
  relationPrefix: "S/O",
  relationName: "",
  cnic: "",
  phone: "",
  phoneOffice: "",
  phoneRes: "",
  mobile2: "",
  email: "",
  homeAddress: "",
  postalAddress: "",
});

export const emptyKinDraft = (): NextOfKinInput => ({
  name: "",
  relationPrefix: "S/O",
  relationName: "",
  relation: "",
  cnic: "",
  phone: "",
  address: "",
});

export function emptyBuyerDraft(overrides?: Partial<BuyerDraft>): BuyerDraft {
  return {
    client: emptyClientDraft(),
    nextOfKin: emptyKinDraft(),
    clientId: null,
    kinId: null,
    clientDocs: {},
    kinDocs: {},
    ...overrides,
  };
}

export { MAX_JOINT_BUYERS };
