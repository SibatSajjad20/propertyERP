import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { errorMessage, errorStatus } from "@/lib/errors";
import {
  renderVoucherPdf,
  resolveDownPaymentReceipt,
  resolvePaymentReceipt,
  resolveSaleReceipt,
  resolveTokenReceipt,
} from "@/features/billing/resolvers";
import type { VoucherCopyMode } from "@/features/billing/pdf/voucher-document";

export const maxDuration = 60;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ source: string; id: string }> },
) {
  try {
    const session = await requireSession({ redirect: false });
    const { source, id } = await context.params;
    const copyParam = request.nextUrl.searchParams.get("copy");
    const copyMode: VoucherCopyMode = copyParam === "client" ? "client" : "dual";
    const download = request.nextUrl.searchParams.get("download") === "1";
    const signatoryId = request.nextUrl.searchParams.get("signatoryId");

    let resolved: {
      voucher: Awaited<ReturnType<typeof resolvePaymentReceipt>>["voucher"];
      filename: string;
    };

    if (source === "payment") {
      assertCan(session.user.role, "payments.read");
      resolved = await resolvePaymentReceipt(id);
    } else if (source === "token") {
      assertCan(session.user.role, "reservations.read");
      resolved = await resolveTokenReceipt(id);
    } else if (source === "down-payment") {
      assertCan(session.user.role, "bookings.read");
      resolved = await resolveDownPaymentReceipt(id, {
        signatoryId,
        actorId: session.user.id,
      });
    } else if (source === "sale") {
      assertCan(session.user.role, "sales.read");
      resolved = await resolveSaleReceipt(id, {
        signatoryId,
        actorId: session.user.id,
      });
    } else {
      return new NextResponse("Unknown receipt source", { status: 400 });
    }

    const pdfBuffer = await renderVoucherPdf(resolved.voucher, copyMode);
    const disposition = download ? "attachment" : "inline";

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${resolved.filename}"`,
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch (err) {
    return new NextResponse(errorMessage(err), { status: errorStatus(err) });
  }
}
