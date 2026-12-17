"use client";

import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { InventoryRow, StatusHistoryEntry } from "../types";
import { UnitRead } from "./unit-read";

interface UnitStatusActionsProps {
  unit: InventoryRow;
  history?: StatusHistoryEntry[];
  canSell: boolean;
  canReverse: boolean;
  children?: ReactNode;
}

export function UnitStatusActions({
  unit,
  history,
  canSell,
  canReverse,
  children,
}: UnitStatusActionsProps) {
  const [prevUnit, setPrevUnit] = useState(unit);
  const [currentUnit, setCurrentUnit] = useState<InventoryRow>(unit);
  if (unit !== prevUnit) {
    setPrevUnit(unit);
    setCurrentUnit(unit);
  }

  const [prevHistory, setPrevHistory] = useState(history);
  const [currentHistory, setCurrentHistory] = useState<StatusHistoryEntry[]>(
    history ?? [],
  );
  if (history !== prevHistory) {
    setPrevHistory(history);
    setCurrentHistory(history ?? []);
  }

  const showSell =
    currentUnit.status === "AVAILABLE" && canSell && currentUnit.isSellable;
  const showReverse = currentUnit.status === "SOLD" && canReverse;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {history ? <UnitRead unit={currentUnit} history={currentHistory} /> : children}
      {showSell || showReverse ? (
        <div className="flex h-[56px] shrink-0 items-center justify-end gap-2.5 border-t border-line bg-surface px-5">
          {showSell ? (
            <Button variant="primary" size="md" asChild>
              <Link href={`/sold/new?unitId=${currentUnit.id}`}>Direct sale</Link>
            </Button>
          ) : null}
          {showReverse ? (
            <Button variant="danger" size="md" asChild>
              <Link href={`/sold?q=${encodeURIComponent(currentUnit.unitCode)}`}>
                Buyback
              </Link>
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
