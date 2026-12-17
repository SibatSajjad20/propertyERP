import fs from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LoginScreen } from "@/app/(auth)/login/login-screen";
import { AgreementsScreen } from "@/features/agreements/components/agreements-screen";
import { CompanySettingsScreen } from "@/features/settings/components/company-settings-screen";
import { UsersScreen } from "@/features/users/components/users-screen";

vi.mock("next/navigation", () => ({
  usePathname: () => "/agreements",
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    prefetch: vi.fn(),
    refresh: vi.fn(),
  }),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    signIn: { email: vi.fn() },
    getSession: vi.fn(),
  },
}));

vi.mock("@/features/settings/actions", () => ({
  saveCompanySettings: vi.fn(),
}));

vi.mock("@/features/users/actions", () => ({
  createUser: vi.fn(),
  resetUserPassword: vi.fn(),
  setUserDisabled: vi.fn(),
  updateUserRole: vi.fn(),
}));

function walkTsxFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkTsxFiles(full));
    } else if (entry.name.endsWith(".tsx")) {
      out.push(full);
    }
  }
  return out;
}

describe("Phase 4 consistency and visual polish contracts", () => {
  it("cleans up LoginScreen: no dead Forgot password link, no fake 'or' divider, and no glassmorphism", () => {
    const { container } = render(<LoginScreen />);

    expect(screen.queryByRole("link", { name: /forgot password/i })).toBeNull();
    expect(screen.queryByText(/^or$/i)).toBeNull();
    expect(screen.getByText(/authorized personnel only/i)).toBeTruthy();

    const submitBtn = screen.getByRole("button", { name: /sign in/i });
    expect(submitBtn.className).toContain("h-10");
    expect(submitBtn.className).not.toContain("h-11");

    expect(container.innerHTML).not.toContain("backdrop-blur");
  });

  it("demotes AgreementsScreen row Manage button to secondary and uses iconSm for download", () => {
    render(
      <AgreementsScreen
        agreements={[
          {
            id: "agr-1",
            agreementNo: "SM-AGR-2026-0001",
            clientName: "Ali Khan",
            clientCnic: "37405-1234567-1",
            clientPhone: "03001234567",
            unitId: "u-1",
            unitDisplay: "GF-01",
            floorName: "Ground Floor",
            categoryName: "Shop",
            bookingNo: "BK-001",
            agreementDate: "2026-12-01",
            anticipatedCompletionDate: "2028-12-01",
            status: "GENERATED",
          } as never,
        ]}
        candidates={[]}
      />,
    );

    const manageLink = screen.getByRole("link", { name: /manage/i });
    expect(manageLink.className).toContain("bg-surface");
    expect(manageLink.className).not.toContain("bg-primary");

    const downloadLink = screen.getByRole("link", {
      name: /download SM-AGR-2026-0001 PDF/i,
    });
    expect(downloadLink.className).toContain("size-8");
  });

  it("renders CompanySettingsScreen Save changes in bottom bar with sentence-case table headers", () => {
    const { container } = render(
      <CompanySettingsScreen
        settings={{
          bankName: "Meezan",
          accountTitle: "Sardar's Mall",
          iban: "PK00MEZN",
          transferFeePkr: "150000.00",
        }}
        signatories={[
          { name: "Ali", designation: "Director", sortOrder: 0, isActive: true },
        ]}
      />,
    );

    const saveButtons = screen.getAllByRole("button", { name: "Save changes" });
    expect(saveButtons).toHaveLength(1);

    const thead = container.querySelector("thead") as HTMLElement;
    expect(thead.className).toContain("text-[12px]");
    expect(thead.className).not.toContain("uppercase");
  });

  it("uses rounded-[12px] table card, sentence-case thead, and EmptyState in UsersScreen", () => {
    const { container } = render(<UsersScreen users={[]} currentUserId="me" />);

    expect(screen.getByText("No users match your filters")).toBeTruthy();

    const thead = container.querySelector("thead") as HTMLElement;
    expect(thead.className).toContain("text-[12px]");
    expect(thead.className).not.toContain("uppercase");

    const tableCard = thead.closest("div.overflow-hidden") as HTMLElement;
    expect(tableCard.className).toContain("rounded-[12px]");
  });

  it("enforces uniform Phosphor weight='light' icons across all src/**/*.tsx files", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const violations: string[] = [];

    for (const file of walkTsxFiles(srcDir)) {
      const content = fs.readFileSync(file, "utf8");
      const matches = content.match(/weight="(?:bold|regular|fill|thin|duotone)"/g);
      if (matches) {
        violations.push(`${path.relative(process.cwd(), file)}: ${matches.join(", ")}`);
      }
    }

    expect(violations).toEqual([]);
  });
});
