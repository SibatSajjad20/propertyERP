import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Button } from "@/components/ui/button";
import { DatePicker } from "@/components/ui/date-picker";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { FilterChip } from "@/components/ui/filter-bar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Panel } from "@/components/ui/panel";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Select, SelectTrigger, SelectValue } from "@/components/ui/select";

describe("Phase 2 UI primitive scale and layout contracts", () => {
  it("aligns md controls to h-9 (36px) and sm controls to h-8 (32px) with rounded-[8px]", () => {
    render(
      <div>
        <Button size="md">Action MD</Button>
        <Button size="sm">Action SM</Button>
        <Input aria-label="Input MD" />
        <Input aria-label="Input SM" sizeVariant="sm" />
        <Select defaultValue="a">
          <SelectTrigger aria-label="Select MD">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <Select defaultValue="a">
          <SelectTrigger size="sm" aria-label="Select SM">
            <SelectValue />
          </SelectTrigger>
        </Select>
        <DatePicker id="dp-md" value="2026-12-08" />
        <DatePicker id="dp-sm" size="sm" value="2026-12-08" />
        <FilterChip label="Floor" value="" options={[]} onChange={() => {}} />
      </div>,
    );

    const btnMd = screen.getByRole("button", { name: "Action MD" });
    const btnSm = screen.getByRole("button", { name: "Action SM" });
    const inputMd = screen.getByLabelText("Input MD");
    const inputSm = screen.getByLabelText("Input SM");
    const selectMd = screen.getByLabelText("Select MD");
    const selectSm = screen.getByLabelText("Select SM");
    const dpMd = document.getElementById("dp-md")!;
    const dpSm = document.getElementById("dp-sm")!;
    const chip = screen.getByRole("button", { name: "Floor" });

    for (const el of [btnMd, inputMd, selectMd, dpMd]) {
      expect(el.className).toContain("h-9");
      expect(el.className).toContain("rounded-[8px]");
    }
    for (const el of [btnSm, inputSm, selectSm, dpSm, chip]) {
      expect(el.className).toContain("h-8");
      expect(el.className).toContain("rounded-[8px]");
    }
  });

  it("renders Label and Input as block elements so stacked form fields do not stagger", () => {
    render(
      <div>
        <Label htmlFor="field-a">Full name</Label>
        <Input id="field-a" className="max-w-md" />
      </div>,
    );

    const label = screen.getByText("Full name");
    const input = screen.getByLabelText("Full name");
    expect(label.className).toContain("block");
    expect(input.className).toContain("block");
  });

  it("stacks Panel title and hint vertically to avoid inline heading truncation", () => {
    render(
      <Panel title="Blocks" hint="Wings & sections">
        <p>Body</p>
      </Panel>,
    );

    const heading = screen.getByRole("heading", { name: "Blocks" });
    const hint = screen.getByText("Wings & sections");
    expect(heading.parentElement?.className).toContain("flex-col");
    expect(heading.className).not.toContain("truncate");
    expect(hint.className).not.toContain("truncate");
  });

  it("uses 16px radius, viewport gutter, and mobile footer gap on Dialog", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Confirm</DialogTitle>
          <DialogFooter data-testid="dlg-footer">
            <Button variant="secondary">Cancel</Button>
            <Button variant="primary">Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>,
    );

    const dialog = screen.getByRole("dialog");
    const footer = screen.getByTestId("dlg-footer");
    expect(dialog.className).toContain("rounded-[16px]");
    expect(dialog.className).toContain("w-[calc(100vw-2rem)]");
    expect(footer.className).toContain("gap-2");
  });

  it("sizes SegmentedControl triggers cleanly for md (36px outer) and sm (32px outer)", () => {
    render(
      <div>
        <SegmentedControl
          value="a"
          onValueChange={() => {}}
          options={[
            { value: "a", label: "All MD" },
            { value: "b", label: "Active MD" },
          ]}
        />
        <SegmentedControl
          value="a"
          size="sm"
          onValueChange={() => {}}
          options={[
            { value: "a", label: "All SM" },
            { value: "b", label: "Active SM" },
          ]}
        />
      </div>,
    );

    expect(screen.getByRole("tab", { name: "All MD" }).className).toContain("h-[30px]");
    expect(screen.getByRole("tab", { name: "All SM" }).className).toContain("h-[26px]");
  });
});
