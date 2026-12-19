"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { correctImportedSale } from "../actions";

interface CorrectImportedSaleDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  unitId: string;
  unitCode: string;
  expectedVersion: number;
  onCorrected?: () => void;
}

export function CorrectImportedSaleDialog({
  open,
  onOpenChange,
  unitId,
  unitCode,
  expectedVersion,
  onCorrected,
}: CorrectImportedSaleDialogProps) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [reason, setReason] = React.useState("");
  const [pending, setPending] = React.useState(false);

  React.useEffect(() => {
    if (!open) {
      setReason("");
      setPending(false);
    }
  }, [open]);

  async function handleConfirm() {
    if (reason.trim().length < 10) {
      toast.error("Please enter a reason of at least 10 characters");
      return;
    }

    setPending(true);
    try {
      await correctImportedSale({
        unitId,
        expectedVersion,
        reason: reason.trim(),
      });
      toast.success(`${unitCode} is Available again and removed from Sold.`);
      onOpenChange(false);
      await queryClient.invalidateQueries({ queryKey: ["inventory"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      await queryClient.invalidateQueries({ queryKey: ["unit-detail", unitId] });
      onCorrected?.();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not correct imported sale");
    } finally {
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Correct imported sale</DialogTitle>
        </DialogHeader>
        <div className="space-y-3 py-1 text-[13px]">
          <p className="text-ink-muted">
            {unitCode} was marked Sold from an Excel import, not from a sale in this app.
            Correcting it returns the unit to Available and removes it from Sold.
          </p>
          <div>
            <Label htmlFor="correct-imported-sale-reason" className="text-[12px]">
              Reason <span className="text-bad">* (min 10 chars)</span>
            </Label>
            <Input
              id="correct-imported-sale-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="Imported as sold by mistake"
              className="mt-1"
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleConfirm}
            disabled={pending || reason.trim().length < 10}
            loading={pending}
          >
            Mark available
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
