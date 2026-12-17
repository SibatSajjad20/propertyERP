import { describe, expect, it } from "vitest";
import { emptyClientDraft, emptyKinDraft } from "@/features/sales/buyer-draft";
import {
  clientFieldIssues,
  duplicateBuyerIssues,
  kinFieldIssues,
  missingRequiredDocIssues,
} from "@/features/sales/buyer-validation";

function filledClient() {
  return {
    ...emptyClientDraft(),
    fullName: "Muhammad Tariq",
    relationName: "Ahmed Khan",
    cnic: "35201-1234567-1",
    phone: "0300-1234567",
    homeAddress: "Phase 8 Bahria Town",
    postalAddress: "Phase 8 Bahria Town",
  };
}

describe("booking buyer validation", () => {
  it("names each missing client field", () => {
    const issues = clientFieldIssues(emptyClientDraft(), "Buyer 1", "");
    expect(issues.map((item) => item.field)).toEqual([
      "fullName",
      "relationName",
      "cnic",
      "phone",
      "homeAddress",
      "postalAddress",
    ]);
    expect(issues[2]?.message).toContain("currently 0");
  });

  it("accepts a complete client", () => {
    expect(clientFieldIssues(filledClient(), "Buyer 1", "")).toEqual([]);
  });

  it("flags a co-buyer copied from buyer 1", () => {
    const client = filledClient();
    const issues = duplicateBuyerIssues([
      { label: "Buyer 1", keyPrefix: "", client },
      { label: "Co-buyer 2", keyPrefix: "joint_0_", client },
    ]);
    expect(issues.some((item) => item.message.includes("same CNIC"))).toBe(true);
    expect(issues.some((item) => item.key === "joint_0_cnic")).toBe(true);
  });

  it("flags the same name and mobile when CNICs differ", () => {
    const first = filledClient();
    const second = { ...filledClient(), cnic: "35202-1234567-1" };
    const issues = duplicateBuyerIssues([
      { label: "Buyer 1", keyPrefix: "", client: first },
      { label: "Co-buyer 2", keyPrefix: "joint_0_", client: second },
    ]);
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain("same name and mobile");
  });

  it("requires passport photo and both CNIC sides", () => {
    const issues = missingRequiredDocIssues({}, "Buyer 1", "client", "");
    expect(issues.map((item) => item.key)).toEqual(["PHOTO", "CNIC_FRONT", "CNIC_BACK"]);
  });

  it("treats an existing file as uploaded", () => {
    const issues = missingRequiredDocIssues(
      {
        PHOTO: { id: "doc-1" },
        CNIC_FRONT: { id: "doc-2" },
        CNIC_BACK: { id: "pending:CLIENT:CNIC_BACK", pendingFile: {} },
      },
      "Buyer 1",
      "client",
      "",
    );
    expect(issues).toEqual([]);
  });

  it("requires nominee documents with distinct error keys", () => {
    const issues = missingRequiredDocIssues({}, "Buyer 1 nominee", "kin", "");
    expect(issues.map((item) => item.key)).toEqual([
      "KIN_PHOTO",
      "KIN_CNIC_FRONT",
      "KIN_CNIC_BACK",
    ]);
  });

  it("lists incomplete nominee fields", () => {
    const issues = kinFieldIssues(emptyKinDraft(), "Buyer 1 nominee", "");
    expect(issues.map((item) => item.field)).toEqual([
      "name",
      "kinRelationName",
      "relation",
      "kinPhone",
      "kinCnic",
    ]);
  });

  it("rejects a numeric-only name and a non-mobile phone", () => {
    const issues = clientFieldIssues(
      {
        ...filledClient(),
        fullName: "12345",
        phone: "not-a-phone",
        email: "bad-email",
      },
      "Buyer 1",
      "",
    );
    expect(issues.some((item) => item.field === "fullName")).toBe(true);
    expect(issues.some((item) => item.field === "phone")).toBe(true);
    expect(issues.some((item) => item.field === "email")).toBe(true);
  });

  it("does not require an untouched optional nominee", () => {
    expect(kinFieldIssues(emptyKinDraft(), "Nominee", "", { required: false })).toEqual(
      [],
    );
  });
});
