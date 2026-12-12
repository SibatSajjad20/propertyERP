import { describe, expect, it } from "vitest";
import { isValidPaymentProofPath } from "@/features/documents/storage-paths";
import { resolveOptionalPaymentProof } from "@/features/documents/payment-proof-helpers";
import {
  editPaymentSchema,
  recordInstallmentPaymentSchema,
} from "@/features/installments/schema";
import {
  createBookingSchema,
  createDirectSaleSchema,
  createReservationSchema,
  recordReservationTokenPaymentSchema,
} from "@/features/sales/schema";

const SAMPLE_UUID = "123e4567-e89b-12d3-a456-426614174000";

describe("payment proof path validation", () => {
  it("accepts valid payment-proofs paths for jpg, png, webp, pdf", () => {
    expect(isValidPaymentProofPath(`payment-proofs/${SAMPLE_UUID}.jpg`)).toBe(true);
    expect(isValidPaymentProofPath(`payment-proofs/${SAMPLE_UUID}.png`)).toBe(true);
    expect(isValidPaymentProofPath(`payment-proofs/${SAMPLE_UUID}.webp`)).toBe(true);
    expect(isValidPaymentProofPath(`payment-proofs/${SAMPLE_UUID}.pdf`)).toBe(true);
  });

  it("rejects traversal, wrong folder, and unsupported extensions", () => {
    expect(isValidPaymentProofPath(`../payment-proofs/${SAMPLE_UUID}.jpg`)).toBe(false);
    expect(isValidPaymentProofPath(`payment-proofs\\${SAMPLE_UUID}.jpg`)).toBe(false);
    expect(isValidPaymentProofPath(`clients/${SAMPLE_UUID}/doc.jpg`)).toBe(false);
    expect(isValidPaymentProofPath(`payment-proofs/${SAMPLE_UUID}.exe`)).toBe(false);
    expect(isValidPaymentProofPath("")).toBe(false);
  });

  it("resolveOptionalPaymentProof returns nulls when omitted and throws on invalid path", () => {
    expect(resolveOptionalPaymentProof(null, null)).toEqual({
      proofPath: null,
      proofMimeType: null,
      proofUploadedAt: null,
    });
    expect(() => resolveOptionalPaymentProof("bad/path.jpg", "image/jpeg")).toThrow(
      "Invalid payment proof path",
    );

    const resolved = resolveOptionalPaymentProof(
      `payment-proofs/${SAMPLE_UUID}.jpg`,
      "image/jpeg",
    );
    expect(resolved.proofPath).toBe(`payment-proofs/${SAMPLE_UUID}.jpg`);
    expect(resolved.proofMimeType).toBe("image/jpeg");
    expect(resolved.proofUploadedAt).toBeInstanceOf(Date);
  });
});

describe("payment schemas accept optional proof fields", () => {
  const proofPath = `payment-proofs/${SAMPLE_UUID}.jpg`;

  it("recordInstallmentPaymentSchema and editPaymentSchema accept proof fields", () => {
    const rec = recordInstallmentPaymentSchema.parse({
      bookingId: SAMPLE_UUID,
      amountPkr: "50000",
      method: "CHEQUE",
      chequeNo: "CHQ-101",
      proofPath,
      proofMimeType: "image/jpeg",
    });
    expect(rec.proofPath).toBe(proofPath);
    expect(rec.proofMimeType).toBe("image/jpeg");

    const edit = editPaymentSchema.parse({
      paymentId: SAMPLE_UUID,
      amountPkr: "55000",
      method: "BANK_TRANSFER",
      reason: "Updated per bank slip",
      proofPath,
      proofMimeType: "image/jpeg",
      clearProof: false,
    });
    expect(edit.proofPath).toBe(proofPath);
    expect(edit.clearProof).toBe(false);
  });

  it("sales schemas accept optional proof fields", () => {
    const client = {
      title: "Mr" as const,
      fullName: "Ali Khan",
      relationPrefix: "S/O" as const,
      relationName: "Tariq Khan",
      cnic: "35201-1234567-1",
      phone: "03001234567",
      homeAddress: "House 12, Street 4, Lahore",
      postalAddress: "House 12, Street 4, Lahore",
    };
    const nextOfKin = {
      name: "Sara Khan",
      relationPrefix: "W/O" as const,
      relationName: "Ali Khan",
      relation: "Spouse",
      cnic: "35201-7654321-2",
      phone: "03007654321",
    };

    const res = createReservationSchema.parse({
      unitId: SAMPLE_UUID,
      client,
      durationDays: 14,
      tokenAmount: "100000",
      tokenPaymentMethod: "CHEQUE",
      tokenProofPath: proofPath,
      tokenProofMimeType: "image/jpeg",
    });
    expect(res.tokenProofPath).toBe(proofPath);

    const tranche = recordReservationTokenPaymentSchema.parse({
      reservationId: SAMPLE_UUID,
      amountPkr: "50000",
      method: "PAY_ORDER",
      proofPath,
      proofMimeType: "image/jpeg",
    });
    expect(tranche.proofPath).toBe(proofPath);

    const booking = createBookingSchema.parse({
      unitId: SAMPLE_UUID,
      client,
      nextOfKin,
      plan: "MONTHLY",
      installmentCount: 24,
      startDate: "2027-01-01",
      paymentMethod: "BANK_TRANSFER",
      proofPath,
      proofMimeType: "image/jpeg",
    });
    expect(booking.proofPath).toBe(proofPath);

    const sale = createDirectSaleSchema.parse({
      unitId: SAMPLE_UUID,
      client,
      nextOfKin,
      salePricePkr: "5000000",
      paymentMethod: "CHEQUE",
      proofPath,
      proofMimeType: "image/jpeg",
    });
    expect(sale.proofPath).toBe(proofPath);
  });
});
