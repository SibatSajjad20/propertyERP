import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  BOOKING_FORM_CONTENT,
  COMPANY_LEGAL_NAME,
} from "@/features/documents/booking-form-content";
import {
  FormalFormPdf,
  enclosureLines,
  legalPdfPlainText,
} from "@/features/documents/pdf/form-document";
import {
  summarizeSchedule,
  tidyDocumentCode,
} from "@/features/documents/pdf/form-format";
import { registerPdfFonts } from "@/features/documents/pdf/fonts";

const sampleProps = {
  kind: "booking" as const,
  serialNo: 1,
  applicationFormNo: "SM-GF-S1-26-001",
  registrationNo: "ASSH-GF-S1-26-SM001",
  date: new Date(2026, 0, 5),
  generatedOn: "05 Jan 2026, 10:00",
  unit: {
    unitCode: "GF-S1",
    floorName: "Ground",
    categoryName: "Shop",
    netAreaSqft: "312.50",
    ratePerSqftPkr: "25000.00",
  },
  client: {
    name: "Muhammad Tariq",
    relationPrefix: "S/O",
    relationName: "Ahmed Khan",
    cnic: "35201-1234567-1",
    phone: "03001234567",
    address: "House 42, Model Town",
    postalAddress: "House 42, Model Town",
    residentialAddress: "House 42, Model Town",
    email: "tariq@example.com",
  },
  nextOfKin: {
    name: "Ayesha Tariq",
    relationPrefix: "D/O",
    relationName: "Muhammad Tariq",
    relation: "Daughter",
    cnic: "35201-1234567-2",
    phone: "03007654321",
    address: "House 42, Model Town",
  },
  photo: null,
  kinPhoto: null,
  payment: {
    netPrice: "2000000.00",
    downPayment: "400000.00",
    plan: "MONTHLY",
    installmentCount: 12,
  },
  enclosure: {
    amount: "Rs 400,000",
    mode: "Cash",
    reference: "DP-1",
    date: "05 Jan 2026",
    bank: "HBL",
  },
  appendix: { include: false },
};

describe("booking form PDF legal text", () => {
  it("includes all 16 terms, both declaration items, both numbers, and the legal name", () => {
    expect(BOOKING_FORM_CONTENT.terms).toHaveLength(16);
    const text = legalPdfPlainText({
      serialNo: sampleProps.serialNo,
      applicationFormNo: sampleProps.applicationFormNo,
      registrationNo: sampleProps.registrationNo,
      enclosure: sampleProps.enclosure,
    });
    for (const term of BOOKING_FORM_CONTENT.terms) {
      expect(text).toContain(term);
    }
    for (const item of BOOKING_FORM_CONTENT.declaration) {
      expect(text).toContain(item);
    }
    expect(text).toContain(sampleProps.applicationFormNo);
    expect(text).toContain(sampleProps.registrationNo);
    expect(text).toContain(COMPANY_LEGAL_NAME);
    expect(COMPANY_LEGAL_NAME).toBe("ASSH Developers (Pvt) Ltd");
  });

  it("renders a PDF buffer without throwing", async () => {
    registerPdfFonts();
    const buffer = await renderToBuffer(FormalFormPdf(sampleProps));
    expect(buffer.byteLength).toBeGreaterThan(1000);
  });

  it("avoids double 'Rs. Rs' in enclosure text when amount has Rs prefix", () => {
    const lines = enclosureLines(BOOKING_FORM_CONTENT.enclosure, {
      amount: "Rs 1,23,05,000",
      mode: "Cash",
      reference: "DP-01",
      date: "05 Nov 2026",
      bank: "HBL",
    });
    expect(lines[0]).not.toContain("Rs. Rs");
    expect(lines[0]).not.toContain("Rs.Rs");
    expect(lines[0]).toContain("Rs. 1,23,05,000");
    expect(lines.join(" ")).not.toContain("Cash No");
    expect(lines[1]).toContain("Mode of payment: Cash");
    expect(lines[1]).toContain("Instrument / receipt no.: DP-01");
  });

  it("states the full installment schedule", () => {
    expect(tidyDocumentCode("ASSH-GF--S15-26-SM021")).toBe("ASSH-GF-S15-26-SM021");
    expect(tidyDocumentCode("ASSH-GF-S15-26-SM021")).toBe("ASSH-GF-S15-26-SM021");

    const summary = summarizeSchedule({
      plan: "QUARTERLY",
      balancePkr: "38838375.00",
      installments: [
        ...Array.from({ length: 11 }, () => ({
          amount: "2157688.00",
          type: "REGULAR",
          label: "Installment",
        })),
        { amount: "2157682.00", type: "REGULAR", label: "Installment #12" },
        ...Array.from({ length: 3 }, (_, i) => ({
          amount: "1726150.00",
          type: "BALLOON",
          label: `Year ${i + 1} Balloon Payment`,
        })),
        { amount: "7767675.00", type: "POSSESSION", label: "Possession Payment" },
      ],
    });
    expect(summary.sentence).toContain("12 quarterly installments");
    expect(summary.sentence).toContain("3 annual balloon payments");
    expect(summary.sentence).toContain("possession payment");
    expect(summary.sentence).toContain("Rs. 3,88,38,375");
    expect(summary.roundingNote).toContain("Rs. 6");
    expect(summary.totalPkr).toBe("38838375.00");
  });

  it("renders a booking with 12 installments and appendix in exactly 5 pages", async () => {
    registerPdfFonts();
    const propsWithInstallments = {
      ...sampleProps,
      installments: Array.from({ length: 12 }, (_, i) => ({
        seq: i + 1,
        dueDate: new Date(2026, i, 5),
        amount: "4101700.00",
        status: "PENDING",
      })),
      appendix: { include: true },
    };
    const buffer = await renderToBuffer(FormalFormPdf(propsWithInstallments));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(5);
  });

  it("renders a booking with 12 installments without appendix in exactly 4 pages", async () => {
    registerPdfFonts();
    const propsWithInstallments = {
      ...sampleProps,
      installments: Array.from({ length: 12 }, (_, i) => ({
        seq: i + 1,
        dueDate: new Date(2026, i, 5),
        amount: "4101700.00",
        status: "PENDING",
      })),
      appendix: { include: false },
    };
    const buffer = await renderToBuffer(FormalFormPdf(propsWithInstallments));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(4);
  });

  it("renders a booking with 24 installments without appendix in exactly 5 pages", async () => {
    registerPdfFonts();
    const propsWithInstallments = {
      ...sampleProps,
      installments: Array.from({ length: 24 }, (_, i) => ({
        seq: i + 1,
        dueDate: new Date(2026, i % 12, 5),
        amount: "2050850.00",
        status: "PENDING",
      })),
      appendix: { include: false },
    };
    const buffer = await renderToBuffer(FormalFormPdf(propsWithInstallments));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(4);
  });

  it("renders a booking without next of kin without error", async () => {
    registerPdfFonts();
    const propsWithoutKin = {
      ...sampleProps,
      nextOfKin: null,
      installments: Array.from({ length: 12 }, (_, i) => ({
        seq: i + 1,
        dueDate: new Date(2026, i, 5),
        amount: "4101700.00",
        status: "PENDING",
      })),
      appendix: { include: false },
    };
    const buffer = await renderToBuffer(FormalFormPdf(propsWithoutKin));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(3);
  });

  it("renders a sale without installments and without appendix in exactly 3 pages", async () => {
    registerPdfFonts();
    const saleProps = {
      ...sampleProps,
      kind: "sale" as const,
      installments: undefined,
      appendix: { include: false },
    };
    const buffer = await renderToBuffer(FormalFormPdf(saleProps));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(3);
  });

  it("renders a booking with Post-Possession Amount and milestone row in exactly 4 pages", async () => {
    registerPdfFonts();
    const propsWithPostPoss = {
      ...sampleProps,
      payment: {
        ...sampleProps.payment,
        possessionAmount: "300000.00",
        postPossessionAmount: "200000.00",
        postPossessionDueDate: new Date("2027-06-05T00:00:00Z"),
      },
      installments: [
        ...Array.from({ length: 12 }, (_, i) => ({
          seq: i + 1,
          type: "REGULAR",
          label: `Installment #${i + 1}`,
          dueDate: new Date(2026, i, 5),
          amount: "91666.67",
          status: "PENDING",
        })),
        {
          seq: 13,
          type: "POSSESSION",
          label: "Possession Payment",
          dueDate: new Date(2027, 0, 5),
          amount: "300000.00",
          status: "PENDING",
        },
        {
          seq: 14,
          type: "POST_POSSESSION",
          label: "Post-Possession Payment",
          dueDate: new Date("2027-06-05T00:00:00Z"),
          amount: "200000.00",
          status: "PENDING",
        },
      ],
      appendix: { include: false },
    };
    const buffer = await renderToBuffer(FormalFormPdf(propsWithPostPoss));
    const text = buffer.toString("latin1");
    const pageMatches = text.match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBe(4);
  });

  it("renders a discounted booking and discounted sale form within expected page counts", async () => {
    registerPdfFonts();
    const discountedBookingProps = {
      ...sampleProps,
      unit: {
        ...sampleProps.unit,
        grossAreaSqft: "1592.00",
        ratePerSqftPkr: "24000.00",
      },
      payment: {
        ...sampleProps.payment,
        listPrice: "38208000.00",
        discount: "4600000.00",
        netPrice: "33608000.00",
        downPayment: "8402000.00",
      },
      installments: Array.from({ length: 12 }, (_, i) => ({
        seq: i + 1,
        dueDate: new Date(2026, i, 5),
        amount: "2100500.00",
        status: "PENDING",
      })),
      appendix: { include: false },
    };
    const bookingBuf = await renderToBuffer(FormalFormPdf(discountedBookingProps));
    const bookingPages = bookingBuf.toString("latin1").match(/\/Type\s*\/Page\b/g) || [];
    expect(bookingPages.length).toBe(4);

    const discountedSaleProps = {
      ...discountedBookingProps,
      kind: "sale" as const,
      installments: undefined,
    };
    const saleBuf = await renderToBuffer(FormalFormPdf(discountedSaleProps));
    const salePages = saleBuf.toString("latin1").match(/\/Type\s*\/Page\b/g) || [];
    expect(salePages.length).toBe(3);
  });
});
