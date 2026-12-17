"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { clients } from "@/db/schema/sales";
import { requireSession } from "@/lib/auth";
import { ConflictError, errorMessage, NotFoundError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import { updateCustomerSchema, type UpdateCustomerInput } from "./schema";

export type UpdateCustomerResult =
  | { ok: true; clientId: string }
  | { ok: false; error: string; fieldErrors?: Record<string, string> };

export async function updateCustomer(
  rawInput: UpdateCustomerInput,
): Promise<UpdateCustomerResult> {
  try {
    const session = await requireSession({ redirect: false });
    assertCan(session.user.role, "customers.manage");

    const parsed = updateCustomerSchema.safeParse(rawInput);
    if (!parsed.success) {
      const fieldErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "");
        if (key && !fieldErrors[key]) {
          fieldErrors[key] = issue.message;
        }
      }
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? "Invalid client details",
        fieldErrors,
      };
    }

    const { clientId, ...fields } = parsed.data;

    await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(clients)
        .where(eq(clients.id, clientId))
        .limit(1);

      if (!existing) {
        throw new NotFoundError("Client not found");
      }

      if (fields.cnic !== existing.cnic) {
        const [duplicate] = await tx
          .select({ id: clients.id })
          .from(clients)
          .where(and(eq(clients.cnic, fields.cnic), ne(clients.id, clientId)))
          .limit(1);

        if (duplicate) {
          throw new ConflictError("Another client with this CNIC already exists");
        }
      }

      const now = new Date();
      const [updated] = await tx
        .update(clients)
        .set({
          title: fields.title,
          fullName: fields.fullName,
          relationPrefix: fields.relationPrefix,
          relationName: fields.relationName,
          cnic: fields.cnic,
          phone: fields.phone,
          phoneOffice: fields.phoneOffice ?? null,
          phoneRes: fields.phoneRes ?? null,
          mobile2: fields.mobile2 ?? null,
          email: fields.email ?? null,
          homeAddress: fields.homeAddress,
          postalAddress: fields.postalAddress,
          updatedAt: now,
        })
        .where(eq(clients.id, clientId))
        .returning();

      await tx.insert(auditLog).values({
        actorId: session.user.id,
        entity: "client",
        entityId: clientId,
        action: "UPDATE",
        before: {
          title: existing.title,
          fullName: existing.fullName,
          relationPrefix: existing.relationPrefix,
          relationName: existing.relationName,
          cnic: existing.cnic,
          phone: existing.phone,
          phoneOffice: existing.phoneOffice,
          phoneRes: existing.phoneRes,
          mobile2: existing.mobile2,
          email: existing.email,
          homeAddress: existing.homeAddress,
          postalAddress: existing.postalAddress,
        },
        after: updated
          ? {
              title: updated.title,
              fullName: updated.fullName,
              relationPrefix: updated.relationPrefix,
              relationName: updated.relationName,
              cnic: updated.cnic,
              phone: updated.phone,
              phoneOffice: updated.phoneOffice,
              phoneRes: updated.phoneRes,
              mobile2: updated.mobile2,
              email: updated.email,
              homeAddress: updated.homeAddress,
              postalAddress: updated.postalAddress,
            }
          : null,
      });
    });

    revalidatePath("/customers");
    revalidatePath(`/customers/${clientId}`);
    return { ok: true, clientId };
  } catch (err) {
    const message = errorMessage(err);
    if (err instanceof ConflictError && message.toLowerCase().includes("cnic")) {
      return {
        ok: false,
        error: message,
        fieldErrors: { cnic: message },
      };
    }
    return { ok: false, error: message };
  }
}
