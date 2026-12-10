import { NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { errorMessage, errorStatus } from "@/lib/errors";
import {
  renderVoucherPdf,
  resolveDownPaymentReceipt,
} from "@/features/billing/resolvers";
import type { VoucherCopyMode } from "@/features/billing/pdf/voucher-document";

export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "bookings.read");

    const { id } = await params;
    const url = new URL(request.url);
    const signatory = url.searchParams.get("signatory");
    const copyMode: VoucherCopyMode =
      url.searchParams.get("copy") === "client" ? "client" : "dual";
    const download = url.searchParams.get("download") !== "0";

    const resolved = await resolveDownPaymentReceipt(id, {
      signatoryId: signatory,
      actorId: session.user.id,
    });
    const pdf = await renderVoucherPdf(resolved.voucher, copyMode);
    const disposition = download ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${resolved.receiptNo}-down-payment-receipt.pdf"`,
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch (err) {
    return new NextResponse(errorMessage(err), { status: errorStatus(err) });
  }
}
