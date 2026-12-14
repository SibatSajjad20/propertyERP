import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PageHeader } from "@/components/page-header";
import { BreadcrumbProvider } from "@/components/app-shell/breadcrumb-context";
import { TopBar } from "@/components/app-shell/top-bar";
import { FormSection } from "@/components/ui/form-section";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { REPORT_TABS, ReportTabs } from "@/features/reports/components/report-tabs";

let mockPathname = "/bookings/123";

vi.mock("next/navigation", () => ({
  usePathname: () => mockPathname,
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

vi.mock("@/components/app-shell/command-menu", () => ({
  CommandMenu: () => null,
}));

describe("Phase 3 responsive grid, tables, and navigation contracts", () => {
  it("shifts FormSection two-column layout to xl: to prevent tablet squishing", () => {
    const { container } = render(
      <FormSection title="Company bank account" description="Printed on receipts">
        <div>Fields</div>
      </FormSection>,
    );

    const wrapper = container.firstElementChild as HTMLElement;
    expect(wrapper.className).toContain("grid-cols-1");
    expect(wrapper.className).toContain("xl:grid-cols-[240px_1fr]");
    expect(wrapper.className).not.toContain("md:grid-cols-[280px_1fr]");
  });

  it("unifies ReportTabs labels and keeps the tab bar horizontally scrollable", () => {
    render(<ReportTabs pathname="/reports/installments" />);

    const nav = screen.getByRole("navigation", { name: "Report sections" });
    expect(nav.className).toContain("overflow-x-auto");

    const installmentsTab = screen.getByRole("link", { name: "Installment Logistics" });
    expect(installmentsTab.getAttribute("href")).toBe("/reports/installments");
    expect(installmentsTab.getAttribute("aria-current")).toBe("page");
    expect(installmentsTab.className).toContain("whitespace-nowrap");
    expect(installmentsTab.className).toContain("shrink-0");

    expect(REPORT_TABS).toHaveLength(8);
    expect(
      screen.getByRole("link", { name: "Payment Proofs" }).getAttribute("href"),
    ).toBe("/reports/payment-proofs");
    expect(screen.getByRole("link", { name: "Commissions" }).getAttribute("href")).toBe(
      "/reports/commissions",
    );
    expect(screen.queryByRole("link", { name: "Collections" })).toBeNull();
  });

  it("allows SegmentedControl to scroll horizontally inside narrow viewports", () => {
    const { container } = render(
      <SegmentedControl
        value="all"
        onValueChange={() => {}}
        options={[
          { value: "all", label: "All" },
          { value: "active", label: "Active" },
          { value: "completed", label: "Completed" },
        ]}
      />,
    );

    const root = container.firstElementChild as HTMLElement;
    expect(root.className).toContain("max-w-full");
    expect(root.className).toContain("overflow-x-auto");
    expect(screen.getByRole("tab", { name: "All" }).className).toContain("shrink-0");
  });

  it("removes hardcoded mb-5 from PageHeader and wraps header actions", () => {
    const { container } = render(
      <PageHeader
        title="Inventory"
        actions={
          <>
            <button type="button">Export</button>
            <button type="button">New unit</button>
          </>
        }
      />,
    );

    const root = container.firstElementChild as HTMLElement;
    const actions = container.querySelector(
      "[data-header-actions='true']",
    ) as HTMLElement;
    expect(root.className).not.toContain("mb-5");
    expect(actions.className).toContain("flex-wrap");
  });

  it("aligns TopBar padding, links routable breadcrumbs, and omits duplicate desktop collapse toggle", () => {
    mockPathname = "/bookings/123";
    const { container } = render(
      <BreadcrumbProvider>
        <TopBar role="ADMIN" onOpenNav={() => {}} />
      </BreadcrumbProvider>,
    );

    const header = container.querySelector("header") as HTMLElement;
    expect(header.className).toContain("px-4");
    expect(header.className).toContain("sm:px-6");
    expect(header.className).toContain("lg:px-7");

    // Routable parent crumb renders as a real link
    const bookingsCrumb = screen.getByRole("link", { name: "Bookings" });
    expect(bookingsCrumb.getAttribute("href")).toBe("/bookings");

    // Non-routable group label renders as plain span without fake hover styling
    const salesCrumb = screen.getByText("Sales");
    expect(salesCrumb.tagName).toBe("SPAN");
    expect(salesCrumb.className).not.toContain("hover:text-ink");

    // Duplicate desktop collapse sidebar button is gone from TopBar
    expect(screen.queryByRole("button", { name: /collapse sidebar/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /expand sidebar/i })).toBeNull();
  });
});
