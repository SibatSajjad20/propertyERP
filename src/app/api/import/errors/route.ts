import { NextResponse } from "next/server";
import { z } from "zod";
import { requireSession } from "@/lib/auth";
import { errorMessage, errorStatus } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { generateErrorRowsWorkbook } from "@/features/import/excel";
import type { ValidatedImportRow } from "@/features/import/types";

const importErrorsPayloadSchema = z.object({
  headers: z.array(z.string().max(200)).min(1).max(50),
  errorRows: z
    .array(
      z.object({
        rowIndex: z.number().int().nonnegative().optional(),
        raw: z.record(z.string(), z.unknown()).optional(),
        errors: z.array(z.string().max(1000)).max(50),
        warnings: z.array(z.string().max(1000)).max(50).optional().default([]),
      }),
    )
    .max(5000),
});

export async function POST(req: Request) {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "units.import");

    const rawBody: unknown = await req.json();
    const parsed = importErrorsPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 },
      );
    }

    const buffer = await generateErrorRowsWorkbook(
      parsed.data.headers,
      parsed.data.errorRows as unknown as ValidatedImportRow[],
    );

    return new Response(buffer as unknown as BodyInit, {
      status: 200,
      headers: {
        "Content-Type":
          "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="import-errors-${Date.now()}.xlsx"`,
      },
    });
  } catch (error) {
    return NextResponse.json(
      { error: errorMessage(error) },
      { status: errorStatus(error) },
    );
  }
}
