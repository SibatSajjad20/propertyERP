import { NextResponse } from "next/server";
import { renderToBuffer } from "@react-pdf/renderer";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { errorMessage, errorStatus } from "@/lib/errors";
import { getTransferDetail } from "@/features/transfers/queries";
import { TransferAgreementPdf } from "@/features/transfers/pdf/transfer-agreement-document";

export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "transfers.read");
    const { id } = await params;
    const detail = await getTransferDetail(id);
    if (!detail) return new NextResponse("Transfer not found", { status: 404 });
    if (
      detail.transfer.status === "PENDING_APPROVAL" ||
      detail.transfer.status === "REJECTED" ||
      detail.transfer.status === "CANCELLED"
    ) {
      return new NextResponse("Agreement is generated after approval.", { status: 409 });
    }

    const pdfBuffer = await renderToBuffer(
      TransferAgreementPdf({
        transferNo: detail.transfer.transferNo,
        agreementNo: detail.transfer.agreementNo,
        agreementDate: detail.transfer.agreementDate ?? new Date(),
        unitCode: detail.transfer.unitCodeSnapshot,
        floorName: detail.transfer.floorNameSnapshot,
        categoryName: detail.transfer.categoryNameSnapshot,
        originalAgreementNo: detail.transfer.originalAgreementNo,
        originalAgreementDate: detail.transfer.originalAgreementDate,
        listPricePkr: detail.transfer.frozenListPricePkr ?? "0.00",
        netPricePkr: detail.transfer.frozenNetPricePkr ?? "0.00",
        paidTotalPkr: detail.transfer.frozenPaidTotalPkr ?? "0.00",
        balancePkr: detail.transfer.frozenBalancePkr ?? "0.00",
        feeAmountPkr: detail.transfer.feeAmountPkr,
        assignors: detail.assignors.map((assignor) => ({
          title: assignor.title,
          fullName: assignor.fullName,
          relationPrefix: assignor.relationPrefix,
          relationName: assignor.relationName,
          cnic: assignor.cnic,
          address: assignor.address,
          hasAttorney: assignor.hasAttorney,
          attorneyName: assignor.attorneyName,
          attorneyRelationPrefix: assignor.attorneyRelationPrefix,
          attorneyRelationName: assignor.attorneyRelationName,
          attorneyCnic: assignor.attorneyCnic,
          attorneyAddress: assignor.attorneyAddress,
        })),
        assignee: {
          title: detail.transfer.toTitle,
          fullName: detail.transfer.toFullName,
          relationPrefix: detail.transfer.toRelationPrefix,
          relationName: detail.transfer.toRelationName,
          cnic: detail.transfer.toCnic,
          address: detail.transfer.toAddress,
          hasAttorney: detail.transfer.toHasAttorney,
          attorneyName: detail.transfer.toAttorneyName,
          attorneyRelationPrefix: detail.transfer.toAttorneyRelationPrefix,
          attorneyRelationName: detail.transfer.toAttorneyRelationName,
          attorneyCnic: detail.transfer.toAttorneyCnic,
          attorneyAddress: detail.transfer.toAttorneyAddress,
        },
        witness1Name: detail.transfer.witness1Name,
        witness2Name: detail.transfer.witness2Name,
      }),
    );

    const download = new URL(request.url).searchParams.get("download") === "1";
    const disposition = download ? "attachment" : "inline";
    const filename = `${detail.transfer.agreementNo ?? detail.transfer.transferNo}-transfer-agreement.pdf`;

    return new NextResponse(new Uint8Array(pdfBuffer), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${filename}"`,
        "X-Frame-Options": "SAMEORIGIN",
        "Content-Security-Policy": "frame-ancestors 'self'",
      },
    });
  } catch (error) {
    return new NextResponse(errorMessage(error), { status: errorStatus(error) });
  }
}
