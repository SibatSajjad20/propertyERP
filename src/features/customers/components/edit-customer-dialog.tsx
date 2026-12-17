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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { formatCnicInput } from "@/features/sales/components/client-form";
import {
  clientRelationPrefixes,
  clientTitles,
  formatCnic,
} from "@/features/sales/schema";
import { cn } from "@/lib/cn";
import { updateCustomer } from "../actions";
import type { CustomerProfileData } from "../queries";
import { customerFormSchema, type CustomerFormInput } from "../schema";

export interface EditCustomerDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  client: CustomerProfileData["client"];
}

type FieldKey = keyof CustomerFormInput;
type FieldErrors = Partial<Record<FieldKey, string>>;

function normalizeTitle(val: string): (typeof clientTitles)[number] {
  return clientTitles.includes(val as (typeof clientTitles)[number])
    ? (val as (typeof clientTitles)[number])
    : "Mr";
}

function normalizeRelationPrefix(val: string): (typeof clientRelationPrefixes)[number] {
  return clientRelationPrefixes.includes(val as (typeof clientRelationPrefixes)[number])
    ? (val as (typeof clientRelationPrefixes)[number])
    : "S/O";
}

function FieldError({ message, id }: { message?: string; id: string }) {
  if (!message) return null;
  return (
    <p id={id} role="alert" className="text-[11.5px] font-medium text-bad">
      {message}
    </p>
  );
}

const errorInputClass = "border-bad focus:border-bad focus-visible:border-bad";

export function EditCustomerDialog({
  open,
  onOpenChange,
  client,
}: EditCustomerDialogProps) {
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

        {open ? (
          <EditCustomerForm
            key={client.id}
            client={client}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function EditCustomerForm({
  client,
  onClose,
}: {
  client: CustomerProfileData["client"];
  onClose: () => void;
}) {
  const router = useRouter();
  const [saving, setSaving] = React.useState(false);
  const [errors, setErrors] = React.useState<FieldErrors>({});

  const [title, setTitle] = React.useState(normalizeTitle(client.title || "Mr"));
  const [fullName, setFullName] = React.useState(client.fullName);
  const [relationPrefix, setRelationPrefix] = React.useState(
    normalizeRelationPrefix(client.relationPrefix || "S/O"),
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

  function buildPayload(overrides: Partial<CustomerFormInput> = {}): CustomerFormInput {
    return {
      title,
      fullName,
      relationPrefix,
      relationName,
      cnic: formatCnic(cnic),
      phone,
      mobile2: mobile2.trim() || null,
      phoneOffice: phoneOffice.trim() || null,
      phoneRes: phoneRes.trim() || null,
      email: email.trim() || null,
      homeAddress,
      postalAddress,
      ...overrides,
    };
  }

  function validateField(field: FieldKey, valueOverride?: string) {
    const overrides: Partial<CustomerFormInput> = {};
    if (valueOverride !== undefined) {
      if (field === "cnic") {
        overrides.cnic = formatCnic(valueOverride);
      } else if (
        field === "mobile2" ||
        field === "phoneOffice" ||
        field === "phoneRes" ||
        field === "email"
      ) {
        overrides[field] = valueOverride.trim() || null;
      } else if (field === "title") {
        overrides.title = normalizeTitle(valueOverride);
      } else if (field === "relationPrefix") {
        overrides.relationPrefix = normalizeRelationPrefix(valueOverride);
      } else {
        overrides[field] = valueOverride;
      }
    }

    const parsed = customerFormSchema.safeParse(buildPayload(overrides));
    setErrors((prev) => {
      const next = { ...prev };
      if (parsed.success) {
        delete next[field];
        return next;
      }
      const fieldIssue = parsed.error.issues.find((i) => i.path[0] === field);
      if (fieldIssue) {
        next[field] = fieldIssue.message;
      } else {
        delete next[field];
      }
      return next;
    });
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    const payload = buildPayload();
    const parsed = customerFormSchema.safeParse(payload);
    if (!parsed.success) {
      const nextErrors: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0] as FieldKey | undefined;
        if (key && !nextErrors[key]) {
          nextErrors[key] = issue.message;
        }
      }
      setErrors(nextErrors);
      toast.error(parsed.error.issues[0]?.message ?? "Please fix the highlighted fields");
      return;
    }

    setErrors({});
    setSaving(true);
    try {
      const result = await updateCustomer({
        clientId: client.id,
        ...payload,
      });

      if (!result.ok) {
        if (result.fieldErrors) {
          setErrors(result.fieldErrors as FieldErrors);
        }
        toast.error(result.error);
        return;
      }

      toast.success("Client details updated");
      onClose();
      router.refresh();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[104px_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-title">Title</Label>
          <Select value={title} onValueChange={(val) => setTitle(normalizeTitle(val))}>
            <SelectTrigger id="edit-client-title">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clientTitles.map((t) => (
                <SelectItem key={t} value={t}>
                  {t}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-name">
            Full Name <span className="text-bad">*</span>
          </Label>
          <Input
            id="edit-client-name"
            value={fullName}
            onChange={(e) => {
              const val = e.target.value;
              setFullName(val);
              if (errors.fullName) validateField("fullName", val);
            }}
            onBlur={() => validateField("fullName")}
            aria-invalid={Boolean(errors.fullName)}
            aria-describedby={errors.fullName ? "edit-client-name-err" : undefined}
            className={cn(errors.fullName && errorInputClass)}
            required
          />
          <FieldError id="edit-client-name-err" message={errors.fullName} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[104px_1fr]">
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-rel-prefix">Relation</Label>
          <Select
            value={relationPrefix}
            onValueChange={(val) => setRelationPrefix(normalizeRelationPrefix(val))}
          >
            <SelectTrigger id="edit-client-rel-prefix">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {clientRelationPrefixes.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-rel-name">
            Father / Husband Name <span className="text-bad">*</span>
          </Label>
          <Input
            id="edit-client-rel-name"
            value={relationName}
            onChange={(e) => {
              const val = e.target.value;
              setRelationName(val);
              if (errors.relationName) validateField("relationName", val);
            }}
            onBlur={() => validateField("relationName")}
            aria-invalid={Boolean(errors.relationName)}
            aria-describedby={
              errors.relationName ? "edit-client-rel-name-err" : undefined
            }
            className={cn(errors.relationName && errorInputClass)}
            required
          />
          <FieldError id="edit-client-rel-name-err" message={errors.relationName} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-cnic">
            CNIC <span className="text-bad">*</span>
          </Label>
          <Input
            id="edit-client-cnic"
            value={cnic}
            onChange={(e) => {
              const formatted = formatCnicInput(e.target.value);
              setCnic(formatted);
              if (errors.cnic) validateField("cnic", formatted);
            }}
            onBlur={() => {
              const formatted = formatCnic(cnic);
              setCnic(formatted);
              validateField("cnic", formatted);
            }}
            maxLength={15}
            placeholder="12345-1234567-1"
            aria-invalid={Boolean(errors.cnic)}
            aria-describedby={errors.cnic ? "edit-client-cnic-err" : undefined}
            className={cn("tabular-nums", errors.cnic && errorInputClass)}
            required
          />
          <FieldError id="edit-client-cnic-err" message={errors.cnic} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-email">Email</Label>
          <Input
            id="edit-client-email"
            type="email"
            value={email}
            onChange={(e) => {
              const val = e.target.value;
              setEmail(val);
              if (errors.email) validateField("email", val);
            }}
            onBlur={() => validateField("email")}
            placeholder="client@example.com"
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "edit-client-email-err" : undefined}
            className={cn(errors.email && errorInputClass)}
          />
          <FieldError id="edit-client-email-err" message={errors.email} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-phone">
            Primary Phone <span className="text-bad">*</span>
          </Label>
          <Input
            id="edit-client-phone"
            type="tel"
            value={phone}
            onChange={(e) => {
              const val = e.target.value;
              setPhone(val);
              if (errors.phone) validateField("phone", val);
            }}
            onBlur={() => validateField("phone")}
            placeholder="0300-1234567"
            aria-invalid={Boolean(errors.phone)}
            aria-describedby={errors.phone ? "edit-client-phone-err" : undefined}
            className={cn("tabular-nums", errors.phone && errorInputClass)}
            required
          />
          <FieldError id="edit-client-phone-err" message={errors.phone} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-mobile2">Secondary Mobile</Label>
          <Input
            id="edit-client-mobile2"
            type="tel"
            value={mobile2}
            onChange={(e) => {
              const val = e.target.value;
              setMobile2(val);
              if (errors.mobile2) validateField("mobile2", val);
            }}
            onBlur={() => validateField("mobile2")}
            placeholder="0300-1234567"
            aria-invalid={Boolean(errors.mobile2)}
            aria-describedby={errors.mobile2 ? "edit-client-mobile2-err" : undefined}
            className={cn("tabular-nums", errors.mobile2 && errorInputClass)}
          />
          <FieldError id="edit-client-mobile2-err" message={errors.mobile2} />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-office">Office Phone</Label>
          <Input
            id="edit-client-office"
            type="tel"
            value={phoneOffice}
            onChange={(e) => {
              const val = e.target.value;
              setPhoneOffice(val);
              if (errors.phoneOffice) validateField("phoneOffice", val);
            }}
            onBlur={() => validateField("phoneOffice")}
            placeholder="051-1234567"
            aria-invalid={Boolean(errors.phoneOffice)}
            aria-describedby={errors.phoneOffice ? "edit-client-office-err" : undefined}
            className={cn("tabular-nums", errors.phoneOffice && errorInputClass)}
          />
          <FieldError id="edit-client-office-err" message={errors.phoneOffice} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="edit-client-res">Residence Phone</Label>
          <Input
            id="edit-client-res"
            type="tel"
            value={phoneRes}
            onChange={(e) => {
              const val = e.target.value;
              setPhoneRes(val);
              if (errors.phoneRes) validateField("phoneRes", val);
            }}
            onBlur={() => validateField("phoneRes")}
            placeholder="051-1234567"
            aria-invalid={Boolean(errors.phoneRes)}
            aria-describedby={errors.phoneRes ? "edit-client-res-err" : undefined}
            className={cn("tabular-nums", errors.phoneRes && errorInputClass)}
          />
          <FieldError id="edit-client-res-err" message={errors.phoneRes} />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-client-home">
          Present / Home Address <span className="text-bad">*</span>
        </Label>
        <Textarea
          id="edit-client-home"
          rows={2}
          value={homeAddress}
          onChange={(e) => {
            const val = e.target.value;
            setHomeAddress(val);
            if (errors.homeAddress) validateField("homeAddress", val);
          }}
          onBlur={() => validateField("homeAddress")}
          aria-invalid={Boolean(errors.homeAddress)}
          aria-describedby={errors.homeAddress ? "edit-client-home-err" : undefined}
          className={cn(errors.homeAddress && errorInputClass)}
          required
        />
        <FieldError id="edit-client-home-err" message={errors.homeAddress} />
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="edit-client-postal">
          Postal / Permanent Address <span className="text-bad">*</span>
        </Label>
        <Textarea
          id="edit-client-postal"
          rows={2}
          value={postalAddress}
          onChange={(e) => {
            const val = e.target.value;
            setPostalAddress(val);
            if (errors.postalAddress) validateField("postalAddress", val);
          }}
          onBlur={() => validateField("postalAddress")}
          aria-invalid={Boolean(errors.postalAddress)}
          aria-describedby={errors.postalAddress ? "edit-client-postal-err" : undefined}
          className={cn(errors.postalAddress && errorInputClass)}
          required
        />
        <FieldError id="edit-client-postal-err" message={errors.postalAddress} />
      </div>

      <DialogFooter className="pt-2">
        <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button type="submit" disabled={saving}>
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </DialogFooter>
    </form>
  );
}
