"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Pill } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { formatPkr } from "@/lib/money";
import { approveDiscount, rejectDiscount } from "@/features/sales/actions";
import type { PendingDiscountApproval } from "@/features/sales/queries";
import type { MergeRequestListItem } from "@/features/units/merge-queries";
import type { TransferListItem } from "@/features/transfers/queries";

interface RequestsScreenProps {
  discounts: PendingDiscountApproval[];
  merges: MergeRequestListItem[];
  transfers: TransferListItem[];
}

export function RequestsScreen({ discounts, merges, transfers }: RequestsScreenProps) {
  const router = useRouter();
  const pendingCount = discounts.length + merges.length + transfers.length;
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [rejecting, setRejecting] = React.useState<PendingDiscountApproval | null>(null);
  const [rejectReason, setRejectReason] = React.useState("");

  async function handleApprove(bookingId: string) {
    setBusyId(bookingId);
    try {
      await approveDiscount({ bookingId });
      toast.success("Discount approved. The booking is now active.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not approve the discount.");
    } finally {
      setBusyId(null);
    }
  }

  async function handleReject() {
    if (!rejecting) return;
    setBusyId(rejecting.bookingId);
    try {
      await rejectDiscount({ bookingId: rejecting.bookingId, reason: rejectReason });
      toast.success("Discount rejected. The unit is available again.");
      setRejecting(null);
      setRejectReason("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not reject the discount.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Requests"
        description="Approve or reject items that need an administrator. Discount, merge, and transfer requests appear here."
      />

      <p className="text-[13px] text-ink-muted">
        {pendingCount === 0
          ? "Nothing is waiting for approval."
          : `${pendingCount} waiting for approval`}
      </p>

      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-[14px] font-semibold text-ink">Discount approvals</h2>
          <p className="text-[12px] text-ink-muted">
            Bookings with a discount above 10% stay pending until you decide.
          </p>
        </div>
        {discounts.length === 0 ? (
          <EmptyState
            title="No discount requests"
            description="When sales staff or an inventory manager submits a discount above 10%, it will show here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-[13px]">
              <thead className="h-[38px] border-b border-line bg-[#FAFBFC] text-[12px] font-medium text-ink-muted">
                <tr>
                  <th className="px-4 font-medium">Booking</th>
                  <th className="px-4 font-medium">Unit</th>
                  <th className="px-4 font-medium">Client</th>
                  <th className="px-4 text-right font-medium">List / net</th>
                  <th className="px-4 font-medium">Reason</th>
                  <th className="px-4 font-medium">Requested by</th>
                  <th className="px-4 font-medium"> </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {discounts.map((row) => (
                  <tr key={row.bookingId} className="align-top">
                    <td className="px-4 py-3">
                      <Link
                        href={`/bookings/${row.bookingId}` as never}
                        className="font-medium text-primary hover:underline"
                      >
                        {row.bookingNo}
                      </Link>
                    </td>
                    <td className="px-4 py-3">
                      <span className="unit-code">{row.unitCode}</span>
                    </td>
                    <td className="px-4 py-3">{row.clientName}</td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      <div>{formatPkr(row.listPrice)}</div>
                      <div className="text-[12px] text-ink-muted">
                        {formatPkr(row.netPrice)}
                      </div>
                    </td>
                    <td className="max-w-[220px] px-4 py-3 text-ink-muted">
                      {row.discountReason || "—"}
                    </td>
                    <td className="px-4 py-3">{row.requestedByName || "—"}</td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          disabled={busyId === row.bookingId}
                          onClick={() => {
                            setRejecting(row);
                            setRejectReason("");
                          }}
                        >
                          Reject
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={busyId === row.bookingId}
                          loading={busyId === row.bookingId}
                          onClick={() => handleApprove(row.bookingId)}
                        >
                          Approve
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-[14px] font-semibold text-ink">Unit merge requests</h2>
        </div>
        {merges.length === 0 ? (
          <EmptyState
            title="No merge requests"
            description="Pending unit merges will show here."
          />
        ) : (
          <ul className="divide-y divide-line">
            {merges.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 px-5 py-3"
              >
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    Merge into <span className="unit-code">{row.proposedUnitCode}</span>
                  </p>
                  <p className="text-[12px] text-ink-muted">
                    {row.requestedByName || "Staff"} · {row.reason}
                  </p>
                </div>
                <Button variant="secondary" size="sm" asChild>
                  <Link href={"/inventory/merges" as never}>Review</Link>
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card overflow-hidden">
        <div className="border-b border-line px-5 py-3">
          <h2 className="text-[14px] font-semibold text-ink">Transfer requests</h2>
        </div>
        {transfers.length === 0 ? (
          <EmptyState
            title="No transfer requests"
            description="Pending unit transfers will show here."
          />
        ) : (
          <ul className="divide-y divide-line">
            {transfers.map((row) => (
              <li
                key={row.id}
                className="flex items-center justify-between gap-3 px-5 py-3"
              >
                <div>
                  <p className="text-[13px] font-medium text-ink">
                    {row.transferNo} · <span className="unit-code">{row.unitCode}</span>
                  </p>
                  <p className="text-[12px] text-ink-muted">
                    {row.fromName} → {row.toName}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Pill tone="warn">Pending approval</Pill>
                  <Button variant="secondary" size="sm" asChild>
                    <Link href={`/transfers/${row.id}` as never}>Review</Link>
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog
        open={Boolean(rejecting)}
        onOpenChange={(open) => !open && setRejecting(null)}
      >
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Reject discount</DialogTitle>
            <DialogDescription>
              The booking will be cancelled, recorded payments will be voided, and the
              unit will return to Available.
            </DialogDescription>
          </DialogHeader>
          <div>
            <Label htmlFor="reject-discount-reason">Reason</Label>
            <Textarea
              id="reject-discount-reason"
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Why this discount cannot be approved"
              className="mt-1"
            />
          </div>
          <DialogFooter>
            <Button variant="secondary" size="md" onClick={() => setRejecting(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              size="md"
              disabled={
                rejectReason.trim().length < 10 || busyId === rejecting?.bookingId
              }
              loading={busyId === rejecting?.bookingId}
              onClick={handleReject}
            >
              Reject discount
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
