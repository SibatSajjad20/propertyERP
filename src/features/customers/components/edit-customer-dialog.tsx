"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  clientRelationPrefixes,
  clientTitles,
  formatCnic,
} from "@/features/sales/schema";
import { updateCustomer } from "../actions";
import type { CustomerProfileData } from "../queries";

export interface EditCustomerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: CustomerProfileData["client"];
}

export function EditCustomerDialog({
  open,
  onOpenChange,
  client,
}: EditCustomerDialogProps) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);

  const [title, setTitle] = React.useState(client.title || "Mr");
  const [fullName, setFullName] = React.useState(client.fullName);
  const [relationPrefix, setRelationPrefix] = React.useState(
    client.relationPrefix || "S/O",
  );
  const [relationName, setRelationName] = React.useState(client.relationName);
  const [cnic, setCnic] = React.useState(client.cnic);
  const [phone, setPhone] = React.useState(client.phone);
  const [mobile2, setMobile2] = React.useState(client.mobile2 ?? "");
  const [phoneOffice, setPhoneOffice] = React.useState(client.phoneOffice ?? "");
  const [phoneRes, setPhoneRes] = React.useState(client.phoneRes ?? "");
  const [email, setEmail] = React.useState(client.email ?? "");
  const [homeAddress, setHomeAddress] = React.useState(client.homeAddress);
  const [postalAddress, setPostalAddress] = React.useState(client.postalAddress);

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true);
    try {
      const result = await updateCustomer({
        clientId: client.id,
        title: (clientTitles.includes(title as (typeof clientTitles)[number])
          ? title
          : "Mr") as (typeof clientTitles)[number],
        fullName,
        relationPrefix: (clientRelationPrefixes.includes(
          relationPrefix as (typeof clientRelationPrefixes)[number],
        )
          ? relationPrefix
          : "S/O") as (typeof clientRelationPrefixes)[number],
        relationName,
        cnic: formatCnic(cnic),
        phone,
        mobile2: mobile2.trim() || null,
        phoneOffice: phoneOffice.trim() || null,
        phoneRes: phoneRes.trim() || null,
        email: email.trim() || null,
        homeAddress,
        postalAddress,
      });

      if (!result.ok) {
        toast.error(result.error);
        return;
      }

      toast.success("Client details updated");
      onOpenChange(false);
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto rounded-[16px]">
        <DialogHeader>
          <DialogTitle>Edit Client Details</DialogTitle>
          <DialogDescription>
            Update personal and contact details for this client. Changes are logged in the
            audit trail.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[96px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-title">Title</Label>
              <select
                id="edit-client-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="flex h-9 w-full rounded-[8px] border border-border bg-surface px-2.5 text-[13px] text-ink focus:outline-2 focus:outline-[var(--focus-ring)]"
              >
                {clientTitles.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-name">Full Name</Label>
              <Input
                id="edit-client-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[96px_1fr]">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-rel-prefix">Relation</Label>
              <select
                id="edit-client-rel-prefix"
                value={relationPrefix}
                onChange={(e) => setRelationPrefix(e.target.value)}
                className="flex h-9 w-full rounded-[8px] border border-border bg-surface px-2.5 text-[13px] text-ink focus:outline-2 focus:outline-[var(--focus-ring)]"
              >
                {clientRelationPrefixes.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-rel-name">Father / Husband Name</Label>
              <Input
                id="edit-client-rel-name"
                value={relationName}
                onChange={(e) => setRelationName(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-cnic">CNIC</Label>
              <Input
                id="edit-client-cnic"
                value={cnic}
                onChange={(e) => setCnic(e.target.value)}
                onBlur={() => setCnic((prev) => formatCnic(prev))}
                placeholder="12345-1234567-1"
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-email">Email</Label>
              <Input
                id="edit-client-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@example.com"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-phone">Primary Phone</Label>
              <Input
                id="edit-client-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-mobile2">Secondary Mobile</Label>
              <Input
                id="edit-client-mobile2"
                value={mobile2}
                onChange={(e) => setMobile2(e.target.value)}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-office">Office Phone</Label>
              <Input
                id="edit-client-office"
                value={phoneOffice}
                onChange={(e) => setPhoneOffice(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="edit-client-res">Residence Phone</Label>
              <Input
                id="edit-client-res"
                value={phoneRes}
                onChange={(e) => setPhoneRes(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-client-home">Present / Home Address</Label>
            <Textarea
              id="edit-client-home"
              rows={2}
              value={homeAddress}
              onChange={(e) => setHomeAddress(e.target.value)}
              required
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="edit-client-postal">Postal / Permanent Address</Label>
            <Textarea
              id="edit-client-postal"
              rows={2}
              value={postalAddress}
              onChange={(e) => setPostalAddress(e.target.value)}
              required
            />
          </div>

          <DialogFooter className="pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onOpenChange(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save Changes"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
