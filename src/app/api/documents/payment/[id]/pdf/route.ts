import { NextRequest, NextResponse } from "next/server";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { errorMessage, errorStatus } from "@/lib/errors";
import { renderVoucherPdf, resolvePaymentReceipt } from "@/features/billing/resolvers";
import type { VoucherCopyMode } from "@/features/billing/pdf/voucher-document";

export const maxDuration = 60;

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "installments.read");

    const { id } = await context.params;
    const copyParam = request.nextUrl.searchParams.get("copy");
    const copyMode: VoucherCopyMode = copyParam === "client" ? "client" : "dual";
    const download = request.nextUrl.searchParams.get("download") === "1";

    const resolved = await resolvePaymentReceipt(id);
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
