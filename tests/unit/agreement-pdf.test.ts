import React from "react";
import { describe, expect, it } from "vitest";
import { renderToBuffer } from "@react-pdf/renderer";
import {
  AGREEMENT_PAGE_SIZE,
  LEGAL_HEIGHT_PT,
  LEGAL_WIDTH_PT,
  LETTERHEAD_FOOTER_TOP_PT,
  LETTERHEAD_PADDING_BOTTOM_PT,
  LETTERHEAD_PADDING_TOP_PT,
  LETTERHEAD_START_PAGE,
  SalePurchaseAgreementPdf,
} from "@/features/agreements/pdf/agreement-document";
import { ASSH_LETTERHEAD_DATA_URL } from "@/features/agreements/pdf/letterhead-base64";
import { AGREEMENT_CLAUSES, AGREEMENT_DEFINITIONS } from "@/features/agreements/template";

function collectText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(collectText).join("");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return collectText(node.props.children);
  }
  return "";
}

function findScheduleBTableRows(tree: React.ReactNode): string[][] {
  const tables: string[][][] = [];
  function walk(node: React.ReactNode) {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) {
      node.forEach(walk);
      return;
    }
    if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return;
    const children = React.Children.toArray(node.props.children);
    if (children.length >= 2) {
      const firstRow = children[0];
      if (React.isValidElement<{ children?: React.ReactNode }>(firstRow)) {
        const headerCells = React.Children.toArray(firstRow.props.children).map((c) =>
          collectText(c).trim(),
        );
        if (headerCells[0] === "Sr #") {
          const allRows = children.flatMap((rowNode) => {
            if (!React.isValidElement<{ children?: React.ReactNode }>(rowNode)) return [];
            return [
              React.Children.toArray(rowNode.props.children).map((c) =>
                collectText(c).trim(),
              ),
            ];
          });
          tables.push(allRows);
          return;
        }
      }
    }
    children.forEach(walk);
  }
  walk(tree);
  return tables[0] ?? [];
}

function inspectPdfPages(buf: Buffer) {
  const raw = buf.toString("latin1");
  const objs = new Map<string, string>();
  const objRegex = /(\d+)\s+0\s+obj\s*([\s\S]*?)endobj/g;
  let match: RegExpExecArray | null;
  while ((match = objRegex.exec(raw)) !== null) {
    objs.set(match[1]!, match[2]!);
  }
  const pagesRoot = [...objs.values()].find((body) => /\/Type\s*\/Pages\b/.test(body));
  const kids = pagesRoot
    ? [...pagesRoot.matchAll(/(\d+)\s+0\s+R/g)].map((m) => m[1]!)
    : [];
  const rootMediaBox = pagesRoot?.match(
    /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/,
  );
  const pages = kids.map((id, idx) => {
    const body = objs.get(id) ?? "";
    const resMatch = body.match(/\/Resources\s+(\d+)\s+0\s+R/);
    const resBody = resMatch ? (objs.get(resMatch[1]!) ?? "") : body;
    const pageMediaBox =
      body.match(/\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/) ??
      rootMediaBox;
    const mediaBox = pageMediaBox
      ? [
          Number(pageMediaBox[1]),
          Number(pageMediaBox[2]),
          Number(pageMediaBox[3]),
          Number(pageMediaBox[4]),
        ]
      : null;
    return {
      pageNumber: idx + 1,
      hasImage: /\/XObject\s*<<[\s\S]*?\/I\d+/.test(resBody),
      mediaBox,
    };
  });
  const totalEmbeddedImages = (raw.match(/\/Subtype\s*\/Image\b/g) || []).length;
  return { pages, totalEmbeddedImages };
}

function parseJpegDimensions(dataUrl: string): { width: number; height: number } {
  const b64 = dataUrl.replace(/^data:image\/jpeg;base64,/, "");
  const buf = Buffer.from(b64, "base64");
  let offset = 2; // skip SOI (0xFFD8)
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) break;
    const marker = buf[offset + 1]!;
    const segLen = buf.readUInt16BE(offset + 2);
    if (marker === 0xc0 || marker === 0xc2) {
      return {
        height: buf.readUInt16BE(offset + 5),
        width: buf.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + segLen;
  }
  throw new Error("Could not parse JPEG SOF dimensions");
}

describe("Sale & Purchase Agreement Template & PDF", () => {
  it("contains all 22 clauses and complete definitions table", () => {
    expect(AGREEMENT_CLAUSES).toHaveLength(22);
    expect(AGREEMENT_CLAUSES[0]?.title).toBe("THE PROJECT");
    expect(AGREEMENT_CLAUSES[21]?.title).toBe("SEVERABILITY");
    expect(AGREEMENT_DEFINITIONS.length).toBeGreaterThanOrEqual(20);

    const clause1_2 = AGREEMENT_CLAUSES[0]?.paragraphs[1];
    expect(clause1_2).toBeDefined();
    expect(clause1_2).toContain("• **Residential Apartments (Un Furnished):**");
    expect(clause1_2).toContain("• **Commercial Units/Shops:**");
    expect(clause1_2).toContain("• **Offices (Unfurnished):**");
    expect(clause1_2).not.toContain("Furnished/Semi Furnished");

    const parkingDef = AGREEMENT_DEFINITIONS.find((d) => d.term === "Parking Area");
    expect(parkingDef).toBeDefined();
    expect(parkingDef?.definition).toContain(
      "Dedicated Parking Slots Duly Paid and Purchased by Buyer/Vendee",
    );
    expect(parkingDef?.definition).toContain(
      "Common Parking Area in-front of Sardars Mall Building",
    );
  });

  it("renders a valid multi-page PDF buffer with Apartment No. format and 40-row Schedule-B", async () => {
    const scheduleRows = [
      ...Array.from({ length: 36 }, (_, i) => ({
        seq: i + 1,
        label: `Installment #${i + 1}`,
        type: "REGULAR",
        dueDate: new Date(2026, 2 + i, 18),
        amountPkr: "129800.00",
        status: "PENDING",
      })),
      {
        seq: 37,
        label: "Year 1 Balloon Payment",
        type: "BALLOON",
        dueDate: new Date("2027-02-18T00:00:00Z"),
        amountPkr: "1557600.00",
        status: "PENDING",
      },
      {
        seq: 38,
        label: "Year 2 Balloon Payment",
        type: "BALLOON",
        dueDate: new Date("2028-02-18T00:00:00Z"),
        amountPkr: "1557600.00",
        status: "PENDING",
      },
      {
        seq: 39,
        label: "Year 3 Balloon Payment",
        type: "BALLOON",
        dueDate: new Date("2029-02-18T00:00:00Z"),
        amountPkr: "1557600.00",
        status: "PENDING",
      },
      {
        seq: 40,
        label: "Possession Payment",
        type: "POSSESSION",
        dueDate: new Date("2029-02-18T00:00:00Z"),
        amountPkr: "2336400.00",
        status: "PENDING",
      },
    ];

    const buf = await renderToBuffer(
      SalePurchaseAgreementPdf({
        agreementNo: "SM-AGR-2026-0001",
        agreementDate: new Date("2026-02-18T00:00:00Z"),
        sellerName: "Mr. Afnan Khan",
        anticipatedCompletionDate: "Feb-2029",
        buyer: {
          fullName: "Noreen Feroz",
          relationPrefix: "W/O",
          relationName: "Ghafoor Mahmood Iqbal",
          cnic: "37401-7028130-6",
          nationality: "Pakistani",
          address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
          phone: "+33650846069",
          email: "mahmoodghafoor11@msn.com",
        },
        nominee: {
          name: "Ghafoor Mahmood Iqbal",
          cnic: "37401-3033021-9",
          nationality: "Pakistani",
          address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
        },
        unit: {
          unitCode: "10F-RA1",
          categoryName: "1-BED",
          floorName: "10th Floor",
          grossAreaSqft: "649.00",
        },
        financials: {
          totalPricePkr: "15576000.00",
          bookingAmountPkr: "3894000.00",
          possessionAmountPkr: "2336400.00",
          balloonTotalAmountPkr: "4672800.00",
        },
        witness1Name: "Witness One",
        witness2Name: "Witness Two",
        scheduleRows,
      }),
    );

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(20000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    const pageMatches = buf.toString("latin1").match(/\/Type\s*\/Page\b/g) || [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(8);
  }, 15000);

  it("renders PDF with paid installments and total paid amount", async () => {
    const buf = await renderToBuffer(
      SalePurchaseAgreementPdf({
        agreementNo: "SM-AGR-2026-0002",
        agreementDate: new Date("2026-02-18T00:00:00Z"),
        sellerName: "Mr. Afnan Khan",
        anticipatedCompletionDate: "Feb-2029",
        buyer: {
          fullName: "Noreen Feroz",
          relationPrefix: "W/O",
          relationName: "Ghafoor Mahmood Iqbal",
          cnic: "37401-7028130-6",
          nationality: "Pakistani",
          address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
          phone: "+33650846069",
          email: "mahmoodghafoor11@msn.com",
        },
        nominee: null,
        unit: {
          unitCode: "10F-RA1",
          categoryName: "1-BED",
          floorName: "10th Floor",
          grossAreaSqft: "649.00",
        },
        financials: {
          totalPricePkr: "15576000.00",
          bookingAmountPkr: "3894000.00",
          downPaymentPaidAmountPkr: "3894000.00",
        },
        scheduleRows: [
          {
            seq: 1,
            label: "Installment #1",
            type: "REGULAR",
            dueDate: new Date(2026, 3, 18),
            amountPkr: "129800.00",
            paidAmountPkr: "129800.00",
            status: "PAID",
          },
          {
            seq: 2,
            label: "Installment #2",
            type: "REGULAR",
            dueDate: new Date(2026, 4, 18),
            amountPkr: "129800.00",
            status: "PENDING",
          },
        ],
      }),
    );

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders PDF with Post-Possession Amount in Schedule-A and Schedule-B", async () => {
    const buf = await renderToBuffer(
      SalePurchaseAgreementPdf({
        agreementNo: "SM-AGR-2026-0003",
        agreementDate: new Date("2026-02-18T00:00:00Z"),
        sellerName: "Mr. Afnan Khan",
        anticipatedCompletionDate: "Feb-2029",
        buyer: {
          fullName: "Noreen Feroz",
          relationPrefix: "W/O",
          relationName: "Ghafoor Mahmood Iqbal",
          cnic: "37401-7028130-6",
          nationality: "Pakistani",
          address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
          phone: "+33650846069",
          email: "mahmoodghafoor11@msn.com",
        },
        nominee: null,
        unit: {
          unitCode: "10F-RA1",
          categoryName: "1-BED",
          floorName: "10th Floor",
          grossAreaSqft: "649.00",
        },
        financials: {
          totalPricePkr: "10000000.00",
          bookingAmountPkr: "2500000.00",
          possessionAmountPkr: "1500000.00",
          postPossessionAmountPkr: "1000000.00",
          postPossessionDueDate: "2029-08-18",
        },
        scheduleRows: [
          {
            seq: 1,
            label: "Installment #1",
            type: "REGULAR",
            dueDate: new Date("2026-03-18T00:00:00Z"),
            amountPkr: "5000000.00",
            status: "PENDING",
          },
          {
            seq: 2,
            label: "Possession Payment",
            type: "POSSESSION",
            dueDate: new Date("2029-02-18T00:00:00Z"),
            amountPkr: "1500000.00",
            status: "PENDING",
          },
          {
            seq: 3,
            label: "Post-Possession Payment",
            type: "POST_POSSESSION",
            dueDate: new Date("2029-08-18T00:00:00Z"),
            amountPkr: "1000000.00",
            status: "PENDING",
          },
        ],
      }),
    );

    expect(Buffer.isBuffer(buf)).toBe(true);
    expect(buf.byteLength).toBeGreaterThan(20000);
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("renders every page at US Legal size with deduplicated Legal letterhead across all pages including pages 1-2 and Schedules A & B", async () => {
    expect(AGREEMENT_PAGE_SIZE).toBe("LEGAL");
    expect(LEGAL_WIDTH_PT).toBe(612);
    expect(LEGAL_HEIGHT_PT).toBe(1008);
    expect(LETTERHEAD_START_PAGE).toBe(1);
    expect(LETTERHEAD_PADDING_TOP_PT).toBeGreaterThanOrEqual(165);
    expect(LETTERHEAD_PADDING_BOTTOM_PT).toBeGreaterThanOrEqual(100);
    expect(LETTERHEAD_FOOTER_TOP_PT).toBeGreaterThanOrEqual(900);
    expect(LETTERHEAD_FOOTER_TOP_PT).toBeLessThanOrEqual(925);

    const letterheadDims = parseJpegDimensions(ASSH_LETTERHEAD_DATA_URL);
    expect(letterheadDims).toEqual({ width: 1650, height: 2718 });

    const buf = await renderToBuffer(
      SalePurchaseAgreementPdf({
        agreementNo: "SM-AGR-2026-0004",
        agreementDate: new Date("2026-02-18T00:00:00Z"),
        sellerName: "Mr. Afnan Khan",
        anticipatedCompletionDate: "Feb-2029",
        buyer: {
          fullName: "Noreen Feroz",
          relationPrefix: "W/O",
          relationName: "Ghafoor Mahmood Iqbal",
          cnic: "37401-7028130-6",
          nationality: "Pakistani",
          address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
          phone: "+33650846069",
          email: "mahmoodghafoor11@msn.com",
        },
        nominee: null,
        unit: {
          unitCode: "10F-RA1",
          categoryName: "1-BED",
          floorName: "10th Floor",
          grossAreaSqft: "649.00",
        },
        financials: {
          totalPricePkr: "15576000.00",
          bookingAmountPkr: "3894000.00",
        },
        scheduleRows: Array.from({ length: 12 }, (_, i) => ({
          seq: i + 1,
          label: `Installment #${i + 1}`,
          type: "REGULAR",
          dueDate: new Date(2026, 2 + i, 18),
          amountPkr: "973500.00",
          status: "PENDING",
        })),
      }),
    );

    const { pages, totalEmbeddedImages } = inspectPdfPages(buf);
    expect(pages.length).toBeGreaterThanOrEqual(10);
    expect(totalEmbeddedImages).toBe(1);
    for (const p of pages) {
      expect(p.mediaBox, `Page ${p.pageNumber} should be US Legal (612x1008pt)`).toEqual([
        0,
        0,
        LEGAL_WIDTH_PT,
        LEGAL_HEIGHT_PT,
      ]);
      expect(p.hasImage, `Page ${p.pageNumber} should include the letterhead`).toBe(true);
    }
  }, 15000);

  it("renders Schedule-B with exact 10-column order and shows Balance Due only when due date has passed", () => {
    const element = SalePurchaseAgreementPdf({
      agreementNo: "SM-AGR-2026-0005",
      agreementDate: new Date("2026-10-19T00:00:00Z"),
      asOfDate: new Date("2026-12-02T12:00:00Z"),
      sellerName: "Mr. Afnan Khan",
      anticipatedCompletionDate: "Feb-2029",
      buyer: {
        fullName: "Noreen Feroz",
        relationPrefix: "W/O",
        relationName: "Ghafoor Mahmood Iqbal",
        cnic: "37401-7028130-6",
        nationality: "Pakistani",
        address: "NA160 New Mul Pur Satellite Town, Rawalpindi Pakistan",
        phone: "+33650846069",
        email: "mahmoodghafoor11@msn.com",
      },
      nominee: null,
      unit: {
        unitCode: "10F-RA1",
        categoryName: "1-BED",
        floorName: "10th Floor",
        grossAreaSqft: "649.00",
      },
      financials: {
        totalPricePkr: "1800000.00",
        bookingAmountPkr: "1400000.00",
        downPaymentPaidAmountPkr: "1400000.00",
        downPaymentReceiptNo: "SM-REC-2026-0002",
        downPaymentPaidAt: new Date("2026-10-21T00:00:00Z"),
      },
      scheduleRows: [
        {
          seq: 1,
          label: "Installment #1",
          type: "REGULAR",
          dueDate: new Date("2026-11-01T00:00:00Z"),
          amountPkr: "100000.00",
          paidDate: new Date("2026-11-03T00:00:00Z"),
          paidAmountPkr: "100000.00",
          surchargePkr: "500.00",
          receiptNo: "SM-REC-2026-0009",
          status: "PAID",
        },
        {
          seq: 2,
          label: "Installment #2",
          type: "REGULAR",
          dueDate: new Date("2026-11-18T00:00:00Z"),
          amountPkr: "100000.00",
          status: "PENDING",
        },
        {
          seq: 3,
          label: "Installment #3",
          type: "REGULAR",
          dueDate: new Date("2026-12-02T00:00:00Z"),
          amountPkr: "100000.00",
          status: "PENDING",
        },
        {
          seq: 4,
          label: "Installment #4",
          type: "REGULAR",
          dueDate: new Date("2027-01-18T00:00:00Z"),
          amountPkr: "100000.00",
          status: "PENDING",
        },
      ],
    });

    const rows = findScheduleBTableRows(element);
    const fullText = collectText(element);
    expect(fullText).toContain("SALE AND PURCHASE AGREEMENT");
    expect(fullText).not.toContain("Agreement No. SM-AGR-2026-0005");
    expect(rows.length).toBe(7); // header + down payment + 4 installments + total
    expect(rows[0]).toEqual([
      "Sr #",
      "Payment Milestone",
      "Due Date",
      "Due Amount",
      "Paid Date",
      "Paid Amount",
      "Surcharge",
      "Balance Due",
      "Receipt No",
      "Status",
    ]);

    // Down payment row: Surcharge="—", Balance Due="Rs 0", Receipt No="SM-REC-2026-0002", Status="PAID"
    expect(rows[1]?.[0]).toBe("0");
    expect(rows[1]?.[1]).toBe("Down Payment");
    expect(rows[1]?.[6]).toBe("—");
    expect(rows[1]?.[7]).toBe("Rs 0");
    expect(rows[1]?.[8]).toBe("SM-REC-2026-0002");
    expect(rows[1]?.[9]).toBe("PAID");

    // Paid installment with surcharge: Surcharge="Rs 500", Balance Due="Rs 0", Receipt No="SM-REC-2026-0009", Status="PAID"
    expect(rows[2]?.[0]).toBe("1");
    expect(rows[2]?.[1]).toBe("Installment #1");
    expect(rows[2]?.[6]).toBe("Rs 500");
    expect(rows[2]?.[7]).toBe("Rs 0");
    expect(rows[2]?.[8]).toBe("SM-REC-2026-0009");
    expect(rows[2]?.[9]).toBe("PAID");

    // Past-due pending installment: shows pending amount in Balance Due
    expect(rows[3]?.[0]).toBe("2");
    expect(rows[3]?.[6]).toBe("—");
    expect(rows[3]?.[7]).toBe("Rs 1,00,000");
    expect(rows[3]?.[8]).toBe("—");
    expect(rows[3]?.[9]).toBe("PENDING");

    // Installment due today (not yet passed): displays dash in Balance Due
    expect(rows[4]?.[0]).toBe("3");
    expect(rows[4]?.[7]).toBe("—");

    // Future pending installment: displays dash in Balance Due
    expect(rows[5]?.[0]).toBe("4");
    expect(rows[5]?.[7]).toBe("—");

    // Total row still shows contract-wide totals
    expect(rows[6]?.[1]).toBe("TOTAL PURCHASE PRICE");
    expect(rows[6]?.[3]).toBe("Rs 18,00,000");
    expect(rows[6]?.[5]).toBe("Rs 15,00,000");
    expect(rows[6]?.[6]).toBe("—");
    expect(rows[6]?.[7]).toBe("Rs 3,00,000");
    expect(rows[6]?.[8]).toBe("—");
    expect(rows[6]?.[9]).toBe("—");
  });

  it("justifies agreement body text and packs a 36-month agreement tightly without trailing sparse pages", async () => {
    const scheduleRows = [
      ...Array.from({ length: 36 }, (_, i) => ({
        seq: i + 1,
        label: `Installment #${i + 1}`,
        type: "REGULAR",
        dueDate: new Date(2026, 11 + i, 18),
        amountPkr: "93000.00",
        status: "PENDING",
      })),
      {
        seq: 37,
        label: "Possession Payment",
        type: "POSSESSION",
        dueDate: new Date(2029, 11, 18),
        amountPkr: "837000.00",
        status: "PENDING",
      },
    ];

    const element = SalePurchaseAgreementPdf({
      agreementNo: "SM-AGR-2026-0006",
      agreementDate: new Date("2026-11-19T00:00:00Z"),
      sellerName: "Mr. Afnan Khan",
      anticipatedCompletionDate: "Feb-2029",
      buyer: {
        title: "Mr",
        fullName: "Rahim Baz Khan",
        relationPrefix: "S/O",
        relationName: "Tila Baz Khan",
        cnic: "11101-7634417-1",
        nationality: "Pakistani",
        address: "PO Wana, Dabkot, Tehsil Wana, South Waziristan, Pakistan",
        phone: "03345393490",
        email: "rahimbazkhan413@gmail.com",
      },
      nominee: {
        name: "Faizan Khan",
        cnic: "11101-6325337-5",
        nationality: "Pakistani",
        address: "Pak Ismail Khel Surrani Bannu",
      },
      unit: {
        unitCode: "4F-O8",
        categoryName: "Office",
        floorName: "4th",
        grossAreaSqft: "180.00",
      },
      financials: {
        totalPricePkr: "5580000.00",
        bookingAmountPkr: "1395000.00",
        possessionAmountPkr: "837000.00",
      },
      witness1Name: "Asim Ullah Khan",
      witness2Name: "Syed Asad Jamil",
      scheduleRows,
    });

    const justifiedTexts: string[] = [];
    function findJustified(node: React.ReactNode) {
      if (!node || typeof node !== "object") return;
      if (Array.isArray(node)) {
        node.forEach(findJustified);
        return;
      }
      if (!React.isValidElement<{ style?: unknown; children?: React.ReactNode }>(node)) {
        return;
      }
      const styleList = Array.isArray(node.props.style)
        ? node.props.style
        : node.props.style
          ? [node.props.style]
          : [];
      const isJustified = styleList.some(
        (s) =>
          s &&
          typeof s === "object" &&
          "textAlign" in s &&
          (s as { textAlign?: string }).textAlign === "justify",
      );
      if (isJustified) {
        justifiedTexts.push(collectText(node.props.children));
      }
      findJustified(node.props.children);
    }
    findJustified(element);

    expect(justifiedTexts.some((t) => t.includes("1.1. The Buyer/Vendee"))).toBe(true);
    expect(
      justifiedTexts.some((t) => t.includes("means this Agreement of Sale and Purchase")),
    ).toBe(true);
    expect(
      justifiedTexts.some((t) =>
        t.includes("have read and understood the terms contained herein"),
      ),
    ).toBe(true);

    const buf = await renderToBuffer(element);
    const { pages } = inspectPdfPages(buf);
    expect(pages.length).toBeLessThanOrEqual(12);
    expect(pages.length).toBeGreaterThanOrEqual(10);
  }, 15000);
});
