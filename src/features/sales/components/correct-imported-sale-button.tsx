"use client";

import * as React from "react";
import { ArrowUUpLeft } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { CorrectImportedSaleDialog } from "./correct-imported-sale-dialog";

interface CorrectImportedSaleButtonProps {
  unitId: string;
  unitCode: string;
  expectedVersion: number;
}

export function CorrectImportedSaleButton({
  unitId,
  unitCode,
  expectedVersion,
}: CorrectImportedSaleButtonProps) {
  const [open, setOpen] = React.useState(false);

  return (
    <>
      <Button variant="secondary" size="md" onClick={() => setOpen(true)}>
        <ArrowUUpLeft weight="light" className="size-4" />
        Correct imported sale
      </Button>
      <CorrectImportedSaleDialog
        open={open}
        onOpenChange={setOpen}
        unitId={unitId}
        unitCode={unitCode}
        expectedVersion={expectedVersion}
      />
    </>
  );
}
