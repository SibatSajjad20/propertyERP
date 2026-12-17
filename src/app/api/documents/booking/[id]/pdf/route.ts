import { NextResponse } from "next/server";
import { getBookingDetail } from "@/features/sales/queries";
import { enclosureFromDownPayment } from "@/features/documents/pdf/enclosure";
import { renderFormPdf } from "@/features/documents/pdf/render";
import { effectivePricingArea } from "@/lib/area";
import { summarizePricing } from "@/lib/money";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { errorMessage, errorStatus } from "@/lib/errors";
import { sanitizeDownloadFilename } from "@/lib/http-filename";

export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "bookings.read");

    const { id } = await params;
    const data = await getBookingDetail(id);
    if (!data) return new NextResponse("Not found", { status: 404 });

    const url = new URL(request.url);
    const includeAppendix = url.searchParams.get("appendix") !== "0";
    const download = url.searchParams.get("download") === "1";
    const disposition = download ? "attachment" : "inline";
    const downPayment = [...data.payments]
      .filter((p) => !p.isVoided)
      .sort((a, b) => new Date(a.paidAt).getTime() - new Date(b.paidAt).getTime())[0];
    const pricingArea = effectivePricingArea(
      data.booking.grossAreaSqft,
      data.booking.netAreaSqft,
    );
    const pricing = summarizePricing({
      listPricePkr: data.booking.listPrice,
      netPricePkr: data.booking.netPrice,
      areaSqft: pricingArea,
      listRatePerSqftPkr: data.booking.ratePerSqftPkr,
    });

    const pdf = await renderFormPdf({
      kind: "booking",
      cacheKey: {
        kind: "booking",
        id: data.booking.id,
        version: String(
          new Date(data.booking.updatedAt ?? data.booking.createdAt).getTime(),
        ),
      },
      serialNo: data.booking.serialNo,
      applicationFormNo: data.booking.applicationFormNo,
      registrationNo: data.booking.registrationNo,
      documentNo: data.booking.bookingNo,
      date: data.booking.createdAt,
      printDate: new Date(),
      clientId: data.booking.clientId,
      kinId: data.nextOfKin?.id ?? null,
      includeAppendix,
      unit: {
        unitCode: data.booking.unitCode,
        floorName: data.booking.floorName,
        categoryName: data.booking.categoryName,
        grossAreaSqft: String(
          effectivePricingArea(data.booking.grossAreaSqft, data.booking.netAreaSqft),
        ),
        ratePerSqftPkr: String(data.booking.ratePerSqftPkr),
      },
      client: {
        name: data.booking.clientName,
        relationPrefix: data.booking.clientRelationPrefix,
        relationName: data.booking.clientRelationName,
        cnic: data.booking.clientCnic,
        phone: data.booking.clientPhone,
        phoneOffice: data.booking.clientPhoneOffice ?? "",
        phoneRes: data.booking.clientPhoneRes ?? "",
        mobile2: data.booking.clientMobile2 ?? "",
        email: data.booking.clientEmail ?? "",
        address: data.booking.homeAddress,
        postalAddress: data.booking.postalAddress,
        residentialAddress: data.booking.homeAddress,
      },
      nextOfKin: data.nextOfKin
        ? {
            name: data.nextOfKin.name,
            relationPrefix: data.nextOfKin.relationPrefix,
            relationName: data.nextOfKin.relationName,
            cnic: data.nextOfKin.cnic ?? "",
            phone: data.nextOfKin.phone,
            address: data.nextOfKin.address ?? "",
            relation: data.nextOfKin.relation,
          }
        : null,
      jointApplicants: (data.parties ?? []).slice(1).map(
        (party: {
          client: {
            id: string;
            fullName: string;
            relationPrefix: string;
            relationName: string;
            cnic: string;
            phone: string;
            homeAddress: string;
            postalAddress: string;
          };
          nextOfKin: {
            name: string;
            relationPrefix: string;
            relationName: string;
            cnic: string | null;
            phone: string;
            address: string | null;
            relation: string;
          } | null;
        }) => ({
          clientId: party.client.id,
          client: {
            name: party.client.fullName,
            relationPrefix: party.client.relationPrefix,
            relationName: party.client.relationName,
            cnic: party.client.cnic,
            phone: party.client.phone,
            address: party.client.homeAddress,
            postalAddress: party.client.postalAddress,
            residentialAddress: party.client.homeAddress,
          },
          nextOfKin: party.nextOfKin
            ? {
                name: party.nextOfKin.name,
                relationPrefix: party.nextOfKin.relationPrefix,
                relationName: party.nextOfKin.relationName,
                cnic: party.nextOfKin.cnic ?? "",
                phone: party.nextOfKin.phone,
                address: party.nextOfKin.address ?? "",
                relation: party.nextOfKin.relation,
              }
            : null,
        }),
      ),
      payment: {
        listPrice: data.booking.listPrice,
        netPrice: data.booking.netPrice,
        discount: pricing.discountAmountPkr,
        downPayment: data.booking.downPayment,
        plan: data.booking.plan,
        installmentCount: data.booking.installmentCount,
        balloonTotalAmount: data.booking.balloonTotalAmount,
        balloonAmountPerYear: data.booking.balloonAmountPerYear,
        possessionAmount: data.booking.possessionAmount,
        postPossessionAmount: data.booking.postPossessionAmount,
        postPossessionDueDate: data.booking.postPossessionDueDate,
        surchargeAmount:
          data.payments.reduce(
            (sum, p) => sum + (p.isVoided ? 0 : Number(p.surchargeAmount || 0)),
            0,
          ) > 0
            ? String(
                data.payments.reduce(
                  (sum, p) => sum + (p.isVoided ? 0 : Number(p.surchargeAmount || 0)),
                  0,
                ),
              )
            : undefined,
      },
      enclosure: enclosureFromDownPayment(downPayment),
      installments: data.installments.map((inst) => ({
        seq: inst.seq,
        label: inst.label || undefined,
        type: inst.type,
        dueDate: inst.dueDate,
        amount: inst.amount,
        status: String(inst.status),
        surchargeAmount: inst.surchargePaidAmount || undefined,
      })),
    });

    const filename = sanitizeDownloadFilename(
      `${data.booking.applicationFormNo}-booking-form.pdf`,
    );
    return new NextResponse(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `${disposition}; filename="${filename}"`,
      },
    });
  } catch (error) {
    return new NextResponse(errorMessage(error), { status: errorStatus(error) });
  }
}
