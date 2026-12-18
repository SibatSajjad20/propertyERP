import { NextResponse } from "next/server";
import {
  parseUploadedSpreadsheet,
  readUploadFromFormData,
} from "@/features/import/parse-upload";
import { requireSession } from "@/lib/auth";
import { errorMessage, errorStatus } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";

export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST(req: Request) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "units.import");

    const formData = await req.formData();
    const upload = readUploadFromFormData(formData);
    const buffer = Buffer.from(await upload.blob.arrayBuffer());
    const result = await parseUploadedSpreadsheet({
      fileName: upload.fileName,
      buffer,
      sheetName: upload.sheetName,
      role: session.user.role,
    });

    return NextResponse.json(result);
  } catch (error) {
    return NextResponse.json(
      { error: errorMessage(error) },
      { status: errorStatus(error) },
    );
  }
}
