import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { StatCell, StatStrip } from "@/components/ui/stat-strip";

describe("StatCell", () => {
  it("does not duplicate the Rs prefix when value already starts with Rs", () => {
    const { container } = render(
      <StatStrip columns={3}>
        <StatCell label="Due next 7 days" value="Rs 0" prefixRs />
        <StatCell label="Rate per sq ft" value="Rs 24,000" prefixRs />
        <StatCell label="Collected" value="45 Lac" prefixRs />
      </StatStrip>,
    );

    expect(container.textContent).toContain("Rs0");
    expect(container.textContent).not.toContain("RsRs");
    expect(container.textContent).toContain("Rs24,000");
    expect(container.textContent).toContain("Rs45 Lac");
  });

  it("handles negative values with prefixRs cleanly", () => {
    const { container } = render(
      <StatStrip columns={2}>
        <StatCell label="Delta A" value="-Rs 500" prefixRs />
        <StatCell label="Delta B" value="-1.2 Lac" prefixRs />
      </StatStrip>,
    );

    expect(container.textContent).toContain("-Rs500");
    expect(container.textContent).toContain("-Rs1.2 Lac");
    expect(container.textContent).not.toContain("Rs-");
  });

  it("renders segmented progress bars for both Tailwind classes and raw hex colors", () => {
    render(
      <StatStrip columns={1}>
        <StatCell
          label="Booked & sold"
          value="16 of 368"
          progress={[
            { percent: 20, color: "bg-chart-sold" },
            { percent: 15, color: "#0B558B" },
          ]}
        />
      </StatStrip>,
    );

    const bar = screen.getByRole("progressbar");
    const segments = bar.querySelectorAll("div");
    expect(segments).toHaveLength(2);
    expect(segments[0]?.className).toContain("bg-chart-sold");
    expect(segments[1]?.style.backgroundColor).toBe("rgb(11, 85, 139)");
    expect(segments[1]?.className).not.toContain("#0B558B");
  });

  it("uses responsive grid classes and multi-row dividers instead of rigid inline gridTemplateColumns", () => {
    const { container } = render(
      <StatStrip columns="1.15fr 1.2fr 1fr 1fr 1fr">
        <StatCell label="Collected" value="1.2 Cr" prefixRs />
        <StatCell label="Booked & sold" value="16" />
        <StatCell label="Receivable" value="4.5 Cr" prefixRs />
        <StatCell label="Due next 7 days" value="0" prefixRs />
        <StatCell label="Overdue" value="0" prefixRs />
      </StatStrip>,
    );

    const outer = container.firstElementChild as HTMLElement;
    const grid = container.querySelector("[data-stat-strip-grid]") as HTMLElement;
    expect(outer.className).toContain("overflow-hidden");
    expect(outer.className).not.toContain("mb-5");
    expect(outer.style.gridTemplateColumns).toBe("");
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-2");
    expect(grid.className).toContain("lg:grid-cols-3");
    expect(grid.className).toContain("xl:grid-cols-[var(--stat-cols)]");
    expect(grid.style.getPropertyValue("--stat-cols")).toBe("1.15fr 1.2fr 1fr 1fr 1fr");

    const cells = Array.from(grid.children) as HTMLElement[];
    expect(cells).toHaveLength(5);
    for (const cell of cells) {
      expect(cell.className).toContain("border-t");
      expect(cell.className).toContain("border-l");
      expect(cell.className).not.toContain("first:border-l-0");
    }
  });
});
