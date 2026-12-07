"use server";

import { and, asc, eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { account, session as sessionTable, user } from "@/db/schema/auth";
import { clearUserFlagsCache, requireSession } from "@/lib/auth";
import { ValidationError } from "@/lib/errors";
import { assertCan } from "@/lib/permissions";
import {
  createUserSchema,
  resetUserPasswordSchema,
  setUserDisabledSchema,
  updateUserRoleSchema,
} from "./schema";

function asAuditJson(row: object): Record<string, unknown> {
  return JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
}

type UsersTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

async function writeAudit(
  tx: UsersTx,
  actorId: string,
  entityId: string,
  action: "CREATE" | "UPDATE",
  before: object | null,
  after: object | null,
) {
  await tx.insert(auditLog).values({
    actorId,
    entity: "user",
    entityId,
    action,
    before: before ? asAuditJson(before) : null,
    after: after ? asAuditJson(after) : null,
  });
}

async function lockActiveAdmins(tx: UsersTx) {
  return tx
    .select({ id: user.id })
    .from(user)
    .where(and(eq(user.role, "ADMIN"), eq(user.disabled, false)))
    .orderBy(asc(user.id))
    .for("update");
}

function publicUser(row: typeof user.$inferSelect) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    disabled: row.disabled,
    mustChangePassword: row.mustChangePassword,
  };
}

export async function createUser(input: unknown) {
  const parsed = createUserSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "users.manage");

  const email = parsed.email.toLowerCase();
  const userId = randomUUID();
  const passwordHash = await hashPassword(parsed.temporaryPassword);

  const created = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: user.id })
      .from(user)
      .where(eq(user.email, email))
      .limit(1);
    if (existing) {
      throw new ValidationError("A user with that email already exists.");
    }

    const [inserted] = await tx
      .insert(user)
      .values({
        id: userId,
        name: parsed.name,
        email,
        emailVerified: true,
        role: parsed.role,
        mustChangePassword: true,
      })
      .returning();
    if (!inserted) {
      throw new ValidationError("Could not create user.");
    }
    await tx.insert(account).values({
      id: randomUUID(),
      accountId: userId,
      providerId: "credential",
      userId,
      password: passwordHash,
    });
    await writeAudit(tx, session.user.id, inserted.id, "CREATE", null, {
      ...publicUser(inserted),
      change: "created",
    });
    return inserted;
  });

  revalidatePath("/settings/users");
  revalidatePath("/users");
  revalidatePath("/audit");
  return publicUser(created);
}

export async function updateUserRole(input: unknown) {
  const parsed = updateUserRoleSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "users.manage");
  if (parsed.id === session.user.id) {
    throw new ValidationError("You cannot change your own role.");
  }

  const updated = await db.transaction(async (tx) => {
    const activeAdmins = await lockActiveAdmins(tx);
    const [current] = await tx
      .select()
      .from(user)
      .where(eq(user.id, parsed.id))
      .for("update");
    if (!current) {
      throw new ValidationError("User not found.");
    }
    if (current.role === "ADMIN" && parsed.role !== "ADMIN" && !current.disabled) {
      const remaining = activeAdmins.filter((a) => a.id !== current.id).length;
      if (remaining < 1) {
        throw new ValidationError("Keep at least one active administrator.");
      }
    }
    const [row] = await tx
      .update(user)
      .set({ role: parsed.role, updatedAt: new Date() })
      .where(eq(user.id, parsed.id))
      .returning();
    if (!row) {
      throw new ValidationError("Could not update role.");
    }
    await writeAudit(tx, session.user.id, row.id, "UPDATE", publicUser(current), {
      ...publicUser(row),
      change: "role",
    });
    return row;
  });

  clearUserFlagsCache(parsed.id);
  revalidatePath("/settings/users");
  revalidatePath("/audit");
  return publicUser(updated);
}

export async function setUserDisabled(input: unknown) {
  const parsed = setUserDisabledSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "users.manage");
  if (parsed.id === session.user.id) {
    throw new ValidationError("You cannot disable your own account.");
  }

  const updated = await db.transaction(async (tx) => {
    const activeAdmins = await lockActiveAdmins(tx);
    const [current] = await tx
      .select()
      .from(user)
      .where(eq(user.id, parsed.id))
      .for("update");
    if (!current) {
      throw new ValidationError("User not found.");
    }
    if (parsed.disabled && current.role === "ADMIN" && !current.disabled) {
      const remaining = activeAdmins.filter((a) => a.id !== current.id).length;
      if (remaining < 1) {
        throw new ValidationError("Keep at least one active administrator.");
      }
    }
    const [row] = await tx
      .update(user)
      .set({ disabled: parsed.disabled, updatedAt: new Date() })
      .where(eq(user.id, parsed.id))
      .returning();
    if (!row) {
      throw new ValidationError("Could not update user.");
    }
    if (parsed.disabled) {
      await tx.delete(sessionTable).where(eq(sessionTable.userId, parsed.id));
    }
    await writeAudit(tx, session.user.id, row.id, "UPDATE", publicUser(current), {
      ...publicUser(row),
      change: parsed.disabled ? "disabled" : "enabled",
    });
    return row;
  });

  clearUserFlagsCache(parsed.id);
  revalidatePath("/settings/users");
  revalidatePath("/audit");
  return publicUser(updated);
}

export async function resetUserPassword(input: unknown) {
  const parsed = resetUserPasswordSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "users.manage");
  const passwordHash = await hashPassword(parsed.temporaryPassword);

  const result = await db.transaction(async (tx) => {
    const [current] = await tx
      .select()
      .from(user)
      .where(eq(user.id, parsed.id))
      .for("update");
    if (!current) {
      throw new ValidationError("User not found.");
    }
    const [accountRow] = await tx
      .select({ id: account.id })
      .from(account)
      .where(eq(account.userId, parsed.id))
      .limit(1);
    if (accountRow) {
      await tx
        .update(account)
        .set({ password: passwordHash, updatedAt: new Date() })
        .where(eq(account.id, accountRow.id));
    } else {
      await tx.insert(account).values({
        id: randomUUID(),
        accountId: parsed.id,
        providerId: "credential",
        userId: parsed.id,
        password: passwordHash,
      });
    }
    const [updated] = await tx
      .update(user)
      .set({ mustChangePassword: true, updatedAt: new Date() })
      .where(eq(user.id, parsed.id))
      .returning();
    await tx.delete(sessionTable).where(eq(sessionTable.userId, parsed.id));
    if (updated) {
      await writeAudit(tx, session.user.id, updated.id, "UPDATE", publicUser(current), {
        ...publicUser(updated),
        change: "password_reset",
      });
    }
    return updated ?? current;
  });

  clearUserFlagsCache(parsed.id);
  revalidatePath("/settings/users");
  revalidatePath("/audit");
  return publicUser(result);
}

export async function inviteUser(input: unknown) {
  const session = await requireSession();
  assertCan(session.user.role, "users.manage");
  return createUser({
    ...(typeof input === "object" && input ? input : {}),
    temporaryPassword:
      typeof input === "object" && input && "password" in input
        ? (input as { password?: string }).password
        : undefined,
  });
}
