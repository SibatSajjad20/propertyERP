"use server";

import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import { revalidatePath, revalidateTag } from "next/cache";
import { db } from "@/db";
import { auditLog } from "@/db/schema/audit";
import { importBatches } from "@/db/schema/import";
import { blocks, categories, floors } from "@/db/schema/property";
import { bookings, reservations, sales } from "@/db/schema/sales";
import { rateHistory, units, unitStatusHistory } from "@/db/schema/units";
import { normaliseFloorLabel } from "@/features/structure/floor-labels";
import {
  invalidateDashboardBundleCache,
  invalidateNavCountsCache,
} from "@/features/dashboard/queries";
import { requireSession } from "@/lib/auth";
import { ConflictError, NotFoundError, ValidationError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { moneyEquals } from "@/lib/money";
import { assertCan } from "@/lib/permissions";
import { isSellableCategory } from "./cleaning";
import { parseSpreadsheetBuffer, validateFileSize } from "./excel";
import { listImportBatches, loadImportContext } from "./queries";
import { commitImportSchema, importPreviewSchema, rollbackBatchSchema } from "./schema";
import type { CleanedImportRow, ColumnMapping, ImportMode } from "./types";
import { IMPORT_CHUNK_SIZE } from "./types";
import {
  detectHeaderMappingDetailed,
  validateImportBatch,
  type ImportDbContext,
} from "./validation";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function asAuditJson(row: object): Record<string, unknown> {
  return JSON.parse(JSON.stringify(row)) as Record<string, unknown>;
}

export async function previewImport(input: unknown) {
  const parsed = importPreviewSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "units.import");
  return {
    fileName: parsed.fileName,
    message: "Import pipeline ready.",
  };
}

/**
 * Uploads a spreadsheet, parses it server-side, detects header mappings,
 * and loads database context for validation.
 */
export async function uploadAndParseSpreadsheet(formData: FormData) {
  const session = await requireSession();
  assertCan(session.user.role, "units.import");

  const file = formData.get("file");
  if (!file || !(file instanceof File)) {
    throw new ValidationError("No valid spreadsheet file provided.");
  }

  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith(".xls")) {
    throw new ValidationError(
      "Legacy .xls binary spreadsheets are not supported. Please re-save as .xlsx or .csv.",
    );
  }
  const validExtensions = [".xlsx", ".csv"];
  const hasValidExt = validExtensions.some((ext) => lowerName.endsWith(ext));
  if (!hasValidExt) {
    throw new ValidationError("File must be a .xlsx or .csv document.");
  }

  try {
    validateFileSize(file.size);
  } catch (err) {
    throw new ValidationError(
      err instanceof Error ? err.message : "File exceeds maximum allowed size.",
    );
  }

  const buffer = Buffer.from(await file.arrayBuffer());
  const preferredSheet = String(formData.get("sheetName") ?? "") || undefined;
  const parsed = await parseSpreadsheetBuffer(buffer, file.name, {
    sheetName: preferredSheet,
  });
  const sampleRow = parsed.rawRows[0] ?? {};
  const detected = detectHeaderMappingDetailed(parsed.headers, sampleRow);
  const context = await loadImportContext(session.user.role);

  return {
    fileName: parsed.fileName,
    sheetName: parsed.sheetName,
    sheetNames: parsed.sheetNames,
    headers: parsed.headers,
    rawRows: parsed.rawRows,
    totalRows: parsed.totalRows,
    headerRow: parsed.headerRow,
    dataRows: parsed.dataRows,
    blankSkipped: parsed.blankSkipped,
    summarySkipped: parsed.summarySkipped,
    mapping: detected.mapping,
    mappingFields: detected.fields,
    context,
  };
}

interface RecordedUnitChange {
  unitId: string;
  unitCode: string;
  action: "CREATE" | "UPDATE";
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
}

function floorLevelFromName(name: string): number {
  const normalised = normaliseFloorLabel(name);
  if (normalised.toLowerCase() === "ground") return 0;
  const match = normalised.match(/^(-?\d+)/);
  return match?.[1] ? Number(match[1]) : 50;
}

async function ensureBlock(
  tx: Tx,
  context: ImportDbContext,
  name: string,
): Promise<{ id: string; name: string }> {
  const existing = context.blocks.find(
    (b) => b.name.toLowerCase() === name.toLowerCase(),
  );
  if (existing) return existing;
  const now = new Date();
  const [created] = await tx
    .insert(blocks)
    .values({
      propertyId: context.propertyId,
      name,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: blocks.id, name: blocks.name });
  if (!created) {
    throw new ValidationError(`Failed to create block "${name}".`);
  }
  context.blocks.push(created);
  return created;
}

async function ensureFloor(
  tx: Tx,
  context: ImportDbContext,
  block: { id: string; name: string },
  floorName: string,
): Promise<ImportDbContext["floors"][number]> {
  const existing = context.floors.find(
    (f) => f.blockId === block.id && f.name.toLowerCase() === floorName.toLowerCase(),
  );
  if (existing) return existing;
  const now = new Date();
  const [created] = await tx
    .insert(floors)
    .values({
      blockId: block.id,
      name: floorName,
      level: floorLevelFromName(floorName),
      createdAt: now,
      updatedAt: now,
    })
    .returning();
  if (!created) {
    throw new ValidationError(`Failed to create floor "${floorName}".`);
  }
  const row = {
    id: created.id,
    name: created.name,
    blockId: created.blockId,
    blockName: block.name,
    level: created.level,
  };
  context.floors.push(row);
  return row;
}

async function ensureCategory(
  tx: Tx,
  context: ImportDbContext,
  categoryName: string,
): Promise<{ id: string; name: string; isSellableDefault: boolean }> {
  const existing = context.categories.find(
    (c) => c.name.toLowerCase() === categoryName.toLowerCase(),
  );
  if (existing) return existing;
  const now = new Date();
  const isSellableDefault = isSellableCategory(categoryName);
  const [created] = await tx
    .insert(categories)
    .values({
      propertyId: context.propertyId,
      name: categoryName,
      isSellableDefault,
      createdAt: now,
      updatedAt: now,
    })
    .returning({
      id: categories.id,
      name: categories.name,
      isSellableDefault: categories.isSellableDefault,
    });
  if (!created) {
    throw new ValidationError(`Failed to create category "${categoryName}".`);
  }
  context.categories.push(created);
  return created;
}

/**
 * Commits an import batch within a single atomic database transaction.
 * Writes audit log per change, records rate history on rate changes,
 * enforces version locks, and goes through the status invariants.
 */
export async function commitImportBatch(input: unknown) {
  const parsed = commitImportSchema.parse(input);
  const session = await requireSession();
  assertCan(session.user.role, "units.import");

  const context = await loadImportContext(session.user.role);

  // Run validation on the submitted rows
  const mapping: ColumnMapping = {
    unitCode: parsed.mapping.unitCode ?? null,
    unitNumber: parsed.mapping.unitNumber ?? null,
    floor: parsed.mapping.floor ?? null,
    block: parsed.mapping.block ?? null,
    category: parsed.mapping.category ?? null,
    netAreaSqft: parsed.mapping.netAreaSqft ?? null,
    grossAreaSqft: parsed.mapping.grossAreaSqft ?? null,
    ratePerSqftPkr: parsed.mapping.ratePerSqftPkr ?? null,
    status: parsed.mapping.status ?? null,
    buyer: parsed.mapping.buyer ?? null,
    subOwner: parsed.mapping.subOwner ?? null,
    soldPricePkr: parsed.mapping.soldPricePkr ?? null,
    notes: parsed.mapping.notes ?? null,
  };
  const validationResult = validateImportBatch(
    parsed.rows.map((r) => r.originalRow),
    mapping,
    context,
    parsed.mode as ImportMode,
    { createMissingStructure: parsed.createMissingStructure },
  );

  const errorRows = validationResult.rows.filter((r) => r.status === "ERROR");
  const rowsToImport = validationResult.rows
    .filter((r) => r.status === "VALID" || r.status === "WARNING")
    .map((r) => r.cleaned)
    .filter((r): r is CleanedImportRow => r !== null);

  if (rowsToImport.length === 0) {
    throw new ValidationError(
      errorRows.length > 0
        ? `No importable rows. ${errorRows.length} rows have errors — download the error workbook.`
        : "No valid rows to import.",
    );
  }

  const result = await db.transaction(async (tx: Tx) => {
    let createdCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const recordedChanges: RecordedUnitChange[] = [];
    const now = new Date();

    for (let offset = 0; offset < rowsToImport.length; offset += IMPORT_CHUNK_SIZE) {
      const chunk = rowsToImport.slice(offset, offset + IMPORT_CHUNK_SIZE);
      logger.info(
        {
          fileName: parsed.fileName,
          offset,
          chunk: chunk.length,
          total: rowsToImport.length,
        },
        "import chunk",
      );

      // 1. Resolve structure references for this chunk
      const resolvedChunk: Array<{
        row: CleanedImportRow;
        floorId: string;
        categoryId: string;
      }> = [];
      for (const row of chunk) {
        const matchedBlock = parsed.createMissingStructure
          ? await ensureBlock(tx, context, row.blockName)
          : context.blocks.find(
              (b) => b.name.toLowerCase() === row.blockName.toLowerCase(),
            );
        if (!matchedBlock) {
          throw new ValidationError(`Block "${row.blockName}" not found.`);
        }

        const matchedFloor = parsed.createMissingStructure
          ? await ensureFloor(tx, context, matchedBlock, row.floorName)
          : context.floors.find(
              (f) =>
                f.blockId === matchedBlock.id &&
                f.name.toLowerCase() === row.floorName.toLowerCase(),
            );
        if (!matchedFloor) {
          throw new ValidationError(
            `Floor "${row.floorName}" not found in block "${row.blockName}".`,
          );
        }

        const matchedCategory = parsed.createMissingStructure
          ? await ensureCategory(tx, context, row.categoryName)
          : context.categories.find(
              (c) => c.name.toLowerCase() === row.categoryName.toLowerCase(),
            );
        if (!matchedCategory) {
          throw new ValidationError(
            `Category "${row.categoryName}" does not exist. Enable auto-create or add it in Structure.`,
          );
        }

        resolvedChunk.push({
          row,
          floorId: matchedFloor.id,
          categoryId: matchedCategory.id,
        });
      }

      // 2. Batch-fetch and lock all existing units for this chunk in deterministic ID order
      const chunkCodes = [...new Set(resolvedChunk.map((r) => r.row.unitCode))];
      const existingRows =
        chunkCodes.length > 0
          ? await tx
              .select()
              .from(units)
              .where(
                and(
                  eq(units.propertyId, context.propertyId),
                  inArray(units.unitCode, chunkCodes),
                  isNull(units.archivedAt),
                ),
              )
              .orderBy(asc(units.id))
              .for("update")
          : [];
      const existingByCode = new Map(existingRows.map((u) => [u.unitCode, u]));

      const toCreate: Array<{
        row: CleanedImportRow;
        values: typeof units.$inferInsert;
      }> = [];
      const toUpdate: Array<{
        row: CleanedImportRow;
        categoryId: string;
        existing: typeof units.$inferSelect;
      }> = [];

      for (const item of resolvedChunk) {
        const existing = existingByCode.get(item.row.unitCode);
        if (!existing) {
          const isSold = item.row.status === "SOLD";
          toCreate.push({
            row: item.row,
            values: {
              propertyId: context.propertyId,
              unitCode: item.row.unitCode,
              unitNumber: item.row.unitNumber,
              floorId: item.floorId,
              categoryId: item.categoryId,
              netAreaSqft: item.row.netAreaSqft,
              grossAreaSqft: item.row.grossAreaSqft ?? null,
              ratePerSqftPkr: item.row.ratePerSqftPkr,
              priceAdjustmentPkr: "0",
              priceAdjustmentReason: null,
              soldPricePkr: isSold ? item.row.soldPricePkr : null,
              soldAt: isSold ? now : null,
              soldBy: isSold ? session.user.id : null,
              status: item.row.status,
              isSellable: item.row.isSellable,
              ownershipGroup: item.row.buyer ?? null,
              subOwner: item.row.subOwner ?? null,
              bookingRef: isSold ? (item.row.buyer ?? "Excel Import") : null,
              notes: item.row.notes ?? null,
              version: 1,
              createdAt: now,
              updatedAt: now,
            },
          });
        } else if (parsed.mode === "CREATE_ONLY") {
          skippedCount++;
        } else {
          toUpdate.push({
            row: item.row,
            categoryId: item.categoryId,
            existing,
          });
        }
      }

      const statusHistoryBatch: Array<typeof unitStatusHistory.$inferInsert> = [];
      const rateHistoryBatch: Array<typeof rateHistory.$inferInsert> = [];
      const auditBatch: Array<typeof auditLog.$inferInsert> = [];

      // 3. Batch-insert new units for this chunk
      if (toCreate.length > 0) {
        const createdUnits = await tx
          .insert(units)
          .values(toCreate.map((c) => c.values))
          .returning();

        if (createdUnits.length !== toCreate.length) {
          throw new ValidationError("Failed to create one or more imported units.");
        }

        const createRowByCode = new Map(toCreate.map((c) => [c.row.unitCode, c.row]));
        for (const created of createdUnits) {
          const sourceRow = createRowByCode.get(created.unitCode);
          const isSold = created.status === "SOLD";
          if (isSold) {
            statusHistoryBatch.push({
              unitId: created.id,
              fromStatus: "AVAILABLE",
              toStatus: "SOLD",
              reason: "Initial import as SOLD",
              bookingRef: sourceRow?.buyer ?? "Excel Import",
              soldPricePkr: sourceRow?.soldPricePkr ?? created.soldPricePkr,
              actorId: session.user.id,
              createdAt: now,
            });
          }

          auditBatch.push({
            actorId: session.user.id,
            entity: "unit",
            entityId: created.id,
            action: isSold ? "SALE" : "CREATE",
            before: null,
            after: asAuditJson(created),
            createdAt: now,
          });

          recordedChanges.push({
            unitId: created.id,
            unitCode: created.unitCode,
            action: "CREATE",
            before: null,
            after: asAuditJson(created),
          });
          createdCount++;
        }
      }

      // 4. Update existing units (rate permission checked upfront; history/audit batched)
      for (const { row, categoryId, existing } of toUpdate) {
        const currentVersion = existing.version;
        let nextStatus = existing.status;
        let nextSoldPrice = existing.soldPricePkr;
        let nextSoldAt = existing.soldAt;
        let nextSoldBy = existing.soldBy;
        let nextBookingRef = existing.bookingRef;

        const isBecomingSold = existing.status === "AVAILABLE" && row.status === "SOLD";
        if (isBecomingSold) {
          if (!existing.isSellable) {
            throw new ValidationError(`Unit ${existing.unitCode} is not sellable.`);
          }
          nextStatus = "SOLD";
          nextSoldPrice = row.soldPricePkr;
          nextSoldAt = now;
          nextSoldBy = session.user.id;
          nextBookingRef = row.buyer ?? "Excel Import";

          statusHistoryBatch.push({
            unitId: existing.id,
            fromStatus: "AVAILABLE",
            toStatus: "SOLD",
            reason: "Batch import status change",
            bookingRef: nextBookingRef,
            soldPricePkr: nextSoldPrice,
            actorId: session.user.id,
            createdAt: now,
          });
        }

        const rateChanged = !moneyEquals(existing.ratePerSqftPkr, row.ratePerSqftPkr);
        if (rateChanged) {
          assertCan(session.user.role, "units.update_rate");
          rateHistoryBatch.push({
            unitId: existing.id,
            oldRatePerSqftPkr: existing.ratePerSqftPkr,
            ratePerSqftPkr: row.ratePerSqftPkr,
            reason: `Excel batch import (${parsed.fileName})`,
            actorId: session.user.id,
            createdAt: now,
          });
        }

        const [updated] = await tx
          .update(units)
          .set({
            unitNumber: row.unitNumber,
            categoryId,
            netAreaSqft: row.netAreaSqft,
            grossAreaSqft: row.grossAreaSqft ?? null,
            ratePerSqftPkr: row.ratePerSqftPkr,
            isSellable: row.isSellable,
            status: nextStatus,
            soldPricePkr: nextSoldPrice,
            soldAt: nextSoldAt,
            soldBy: nextSoldBy,
            bookingRef: nextBookingRef,
            notes: row.notes ?? existing.notes,
            ownershipGroup: row.buyer ?? existing.ownershipGroup,
            subOwner: row.subOwner ?? existing.subOwner,
            version: currentVersion + 1,
            updatedAt: now,
          })
          .where(and(eq(units.id, existing.id), eq(units.version, currentVersion)))
          .returning();

        if (!updated) {
          throw new ConflictError(
            `Unit ${existing.unitCode} was modified by another user concurrently.`,
          );
        }

        auditBatch.push({
          actorId: session.user.id,
          entity: "unit",
          entityId: updated.id,
          action: isBecomingSold ? "SALE" : "UPDATE",
          before: asAuditJson(existing),
          after: asAuditJson(updated),
          createdAt: now,
        });

        recordedChanges.push({
          unitId: updated.id,
          unitCode: updated.unitCode,
          action: "UPDATE",
          before: asAuditJson(existing),
          after: asAuditJson(updated),
        });

        updatedCount++;
      }

      // 5. Flush batched history and audit entries for this chunk
      if (statusHistoryBatch.length > 0) {
        await tx.insert(unitStatusHistory).values(statusHistoryBatch);
      }
      if (rateHistoryBatch.length > 0) {
        await tx.insert(rateHistory).values(rateHistoryBatch);
      }
      if (auditBatch.length > 0) {
        await tx.insert(auditLog).values(auditBatch);
      }
    }

    const allWarnings = validationResult.rows.flatMap((r) => r.warnings);
    const skippedValidation = validationResult.skippedCount;

    // Record import_batches row
    const [batchRow] = await tx
      .insert(importBatches)
      .values({
        originalFilePath: parsed.fileName,
        rawRows: recordedChanges as unknown as Record<string, unknown>[],
        rowCount: parsed.rows.length,
        createdCount,
        updatedCount,
        skippedCount: skippedCount + skippedValidation,
        warningCount: validationResult.warningCount,
        errorCount: errorRows.length,
        warnings: allWarnings,
        errors: errorRows.flatMap((r) => r.errors),
        actorId: session.user.id,
        createdAt: now,
      })
      .returning();

    if (!batchRow) {
      throw new ValidationError("Failed to record import batch receipt.");
    }

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "import_batch",
      entityId: batchRow.id,
      action: "IMPORT",
      before: null,
      after: {
        id: batchRow.id,
        originalFilePath: batchRow.originalFilePath,
        rowCount: batchRow.rowCount,
        createdCount: batchRow.createdCount,
        updatedCount: batchRow.updatedCount,
        skippedCount: batchRow.skippedCount,
        warningCount: batchRow.warningCount,
        errorCount: batchRow.errorCount,
      },
      createdAt: now,
    });

    return {
      batchId: batchRow.id,
      totalCount: parsed.rows.length,
      createdCount,
      updatedCount,
      skippedCount: skippedCount + skippedValidation,
      warningCount: validationResult.warningCount,
      errorCount: errorRows.length,
    };
  });

  logger.info(
    {
      batchId: result.batchId,
      createdCount: result.createdCount,
      updatedCount: result.updatedCount,
    },
    "excel import batch committed",
  );

  invalidateDashboardBundleCache();
  invalidateNavCountsCache();
  revalidateTag("dashboard", "max");
  revalidatePath("/import");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");

  return result;
}

/**
 * Soft-reverts the latest active import batch using the audit trail and recorded snapshot.
 */
export async function rollbackLatestBatch(input?: unknown) {
  if (input) {
    rollbackBatchSchema.parse(input);
  }
  const session = await requireSession();
  assertCan(session.user.role, "units.import");

  const reverted = await db.transaction(async (tx: Tx) => {
    // 1. Lock the latest active batch
    const [batch] = await tx
      .select()
      .from(importBatches)
      .where(isNull(importBatches.rolledBackAt))
      .orderBy(desc(importBatches.createdAt))
      .limit(1)
      .for("update");

    if (!batch) {
      throw new NotFoundError("No active import batch available to roll back.");
    }

    const recordedChanges = (batch.rawRows ?? []) as unknown as RecordedUnitChange[];
    const now = new Date();

    // Block rollback if any affected unit now has reservations, bookings, or sales records
    const affectedUnitIds = [...new Set(recordedChanges.map((c) => c.unitId))];
    if (affectedUnitIds.length > 0) {
      const [[linkedBooking], [linkedSale], [linkedReservation]] = await Promise.all([
        tx
          .select({ unitId: bookings.unitId })
          .from(bookings)
          .where(inArray(bookings.unitId, affectedUnitIds))
          .limit(1),
        tx
          .select({ unitId: sales.unitId })
          .from(sales)
          .where(inArray(sales.unitId, affectedUnitIds))
          .limit(1),
        tx
          .select({ unitId: reservations.unitId })
          .from(reservations)
          .where(inArray(reservations.unitId, affectedUnitIds))
          .limit(1),
      ]);

      if (linkedBooking || linkedSale || linkedReservation) {
        throw new ConflictError(
          "Cannot roll back import batch because one or more imported units have linked reservations, bookings, or sales.",
        );
      }
    }

    for (const change of recordedChanges) {
      const expectedAfterVersion = Number(
        (change.after as { version?: unknown } | null)?.version,
      );

      if (change.action === "CREATE") {
        // Soft-delete the created unit only if untouched since import
        const [current] = await tx
          .select()
          .from(units)
          .where(and(eq(units.id, change.unitId), isNull(units.archivedAt)))
          .for("update");

        if (current) {
          if (
            Number.isInteger(expectedAfterVersion) &&
            current.version !== expectedAfterVersion
          ) {
            throw new ConflictError(
              `Cannot roll back batch: unit ${current.unitCode} was modified after import.`,
            );
          }
          if (current.status === "SOLD") {
            assertCan(session.user.role, "units.reverse_sale");
          } else if (current.status !== "AVAILABLE") {
            throw new ConflictError(
              `Cannot roll back batch: unit ${current.unitCode} is currently ${current.status}.`,
            );
          }

          const [archived] = await tx
            .update(units)
            .set({
              archivedAt: now,
              version: current.version + 1,
              updatedAt: now,
            })
            .where(eq(units.id, current.id))
            .returning();

          if (archived) {
            await tx.insert(auditLog).values({
              actorId: session.user.id,
              entity: "unit",
              entityId: current.id,
              action: "DELETE",
              before: asAuditJson(current),
              after: asAuditJson(archived),
              createdAt: now,
            });
          }
        }
      } else if (change.action === "UPDATE" && change.before) {
        // Restore prior snapshot only if untouched since import
        const [current] = await tx
          .select()
          .from(units)
          .where(and(eq(units.id, change.unitId), isNull(units.archivedAt)))
          .for("update");

        if (current) {
          if (
            Number.isInteger(expectedAfterVersion) &&
            current.version !== expectedAfterVersion
          ) {
            throw new ConflictError(
              `Cannot roll back batch: unit ${current.unitCode} was modified after import.`,
            );
          }

          const before = change.before as typeof units.$inferSelect;

          // If status was changed from AVAILABLE to SOLD in this batch, enforce reverse_sale permission
          if (current.status === "SOLD" && before.status === "AVAILABLE") {
            assertCan(session.user.role, "units.reverse_sale");
            await tx.insert(unitStatusHistory).values({
              unitId: current.id,
              fromStatus: "SOLD",
              toStatus: "AVAILABLE",
              reason: `Rollback of import batch ${batch.id}`,
              bookingRef: current.bookingRef,
              soldPricePkr: current.soldPricePkr,
              actorId: session.user.id,
              createdAt: now,
            });
          }

          // If rate was changed in this batch, revert back
          if (!moneyEquals(current.ratePerSqftPkr, before.ratePerSqftPkr)) {
            await tx.insert(rateHistory).values({
              unitId: current.id,
              oldRatePerSqftPkr: current.ratePerSqftPkr,
              ratePerSqftPkr: before.ratePerSqftPkr,
              reason: `Rollback of import batch ${batch.id}`,
              actorId: session.user.id,
              createdAt: now,
            });
          }

          const [restored] = await tx
            .update(units)
            .set({
              unitNumber: before.unitNumber,
              categoryId: before.categoryId,
              floorId: before.floorId,
              netAreaSqft: before.netAreaSqft,
              grossAreaSqft: before.grossAreaSqft,
              ratePerSqftPkr: before.ratePerSqftPkr,
              priceAdjustmentPkr: before.priceAdjustmentPkr,
              status: before.status,
              soldPricePkr: before.soldPricePkr,
              soldAt: before.soldAt ? new Date(before.soldAt) : null,
              soldBy: before.soldBy,
              bookingRef: before.bookingRef,
              notes: before.notes,
              ownershipGroup: before.ownershipGroup,
              subOwner: before.subOwner,
              version: current.version + 1,
              updatedAt: now,
            })
            .where(eq(units.id, current.id))
            .returning();

          if (restored) {
            await tx.insert(auditLog).values({
              actorId: session.user.id,
              entity: "unit",
              entityId: current.id,
              action: "UPDATE",
              before: asAuditJson(current),
              after: asAuditJson(restored),
              createdAt: now,
            });
          }
        }
      }
    }

    // Mark batch as rolled back
    const [updatedBatch] = await tx
      .update(importBatches)
      .set({
        rolledBackAt: now,
        rolledBackBy: session.user.id,
      })
      .where(eq(importBatches.id, batch.id))
      .returning();

    await tx.insert(auditLog).values({
      actorId: session.user.id,
      entity: "import_batch",
      entityId: batch.id,
      action: "UPDATE",
      before: asAuditJson(batch),
      after: asAuditJson(updatedBatch ?? { id: batch.id, rolledBackAt: now }),
      createdAt: now,
    });

    return { batchId: batch.id, originalFilePath: batch.originalFilePath };
  });

  logger.info({ batchId: reverted.batchId }, "import batch soft-reverted");

  invalidateDashboardBundleCache();
  invalidateNavCountsCache();
  revalidateTag("dashboard", "max");
  revalidatePath("/import");
  revalidatePath("/inventory");
  revalidatePath("/dashboard");

  return reverted;
}

export async function getImportBatches() {
  const session = await requireSession();
  assertCan(session.user.role, "units.import");
  return listImportBatches();
}
