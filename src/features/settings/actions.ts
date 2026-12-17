"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { authorizedSignatories, companySettings } from "@/db/schema/sales";
import { requireSession } from "@/lib/auth";
import { assertCan } from "@/lib/permissions";
import { saveCompanySettingsSchema } from "./schema";
import { getCompanySettingsRow } from "@/features/documents/receipts";
import { revalidatePath } from "next/cache";

export async function saveCompanySettings(input: unknown) {
  const parsed = saveCompanySettingsSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "settings.manage");

  const settings = await getCompanySettingsRow();

  await db.transaction(async (tx) => {
    const [beforeSettings] = await tx
      .select()
      .from(companySettings)
      .where(eq(companySettings.id, settings.id))
      .for("update");
    const beforeSignatories = await tx.select().from(authorizedSignatories).for("update");

    const now = new Date();
    await tx
      .update(companySettings)
      .set({
        bankName: parsed.bankName,
        accountTitle: parsed.accountTitle,
        iban: parsed.iban,
        transferFeePkr: parsed.transferFeePkr,
        updatedAt: now,
      })
      .where(eq(companySettings.id, settings.id));

    const incomingIds = parsed.signatories
      .map((row) => row.id)
      .filter(Boolean) as string[];
    const incomingSet = new Set(incomingIds);

    for (const row of beforeSignatories) {
      if (!incomingSet.has(row.id)) {
        await tx
          .update(authorizedSignatories)
          .set({ isActive: false })
          .where(eq(authorizedSignatories.id, row.id));
      }
    }

    for (const [index, row] of parsed.signatories.entries()) {
      if (row.id) {
        await tx
          .update(authorizedSignatories)
          .set({
            name: row.name,
            designation: row.designation,
            sortOrder: row.sortOrder ?? index,
            isActive: row.isActive ?? true,
          })
          .where(eq(authorizedSignatories.id, row.id));
      } else {
        await tx.insert(authorizedSignatories).values({
          name: row.name,
          designation: row.designation,
          sortOrder: row.sortOrder ?? index,
          isActive: row.isActive ?? true,
        });
      }
    }

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "company_settings",
      entityId: settings.id,
      action: "UPDATE",
      before: {
        bankName: beforeSettings?.bankName ?? settings.bankName,
        accountTitle: beforeSettings?.accountTitle ?? settings.accountTitle,
        iban: beforeSettings?.iban ?? settings.iban,
        transferFeePkr: beforeSettings?.transferFeePkr ?? settings.transferFeePkr,
        signatories: beforeSignatories.map((s) => ({
          id: s.id,
          name: s.name,
          designation: s.designation,
          isActive: s.isActive,
        })),
      },
      after: {
        bankName: parsed.bankName,
        accountTitle: parsed.accountTitle,
        iban: parsed.iban,
        transferFeePkr: parsed.transferFeePkr,
        signatories: parsed.signatories.map((s) => ({
          id: s.id ?? null,
          name: s.name,
          designation: s.designation,
          isActive: s.isActive ?? true,
        })),
      },
    });
  });

  revalidatePath("/settings/company");
  revalidatePath("/audit");
  return { ok: true };
}
