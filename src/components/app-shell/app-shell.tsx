"use client";

import { useEffect, useState } from "react";
import type { UserRole } from "@/db/schema/enums";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { BreadcrumbProvider } from "./breadcrumb-context";
import { Sidebar } from "./sidebar";
import { TopBar } from "./top-bar";
import type { NavCounts } from "@/features/dashboard/queries";

export interface AppShellProps {
  title?: string;
  userName: string;
  userEmail?: string;
  role: UserRole;
  navLocked?: boolean;
  initialCollapsed?: boolean;
  navCountsPromise?: Promise<NavCounts>;
  children: React.ReactNode;
}

export function AppShell({
  title,
  userName,
  userEmail,
  role,
  navLocked = false,
  initialCollapsed = false,
  navCountsPromise,
  children,
}: AppShellProps) {
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      document.cookie = `sidebar=${next ? "collapsed" : "expanded"}; path=/; max-age=31536000; SameSite=Lax`;
      return next;
    });
  };

  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "[" && !e.metaKey && !e.ctrlKey && !e.altKey) {
        const activeEl = document.activeElement;
        if (
          activeEl &&
          (activeEl.tagName === "INPUT" ||
            activeEl.tagName === "TEXTAREA" ||
            activeEl.tagName === "SELECT" ||
            (activeEl as HTMLElement).isContentEditable)
        ) {
          return;
        }
        e.preventDefault();
        toggleCollapsed();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  return (
    <BreadcrumbProvider>
      <div className="relative flex h-screen overflow-hidden bg-bg print:h-auto print:overflow-visible print:bg-white">
        {/* Desktop Sidebar: h-screen shrink-0 */}
        <div className="hidden h-screen shrink-0 lg:flex print:hidden">
          <Sidebar
            role={role}
            userName={userName}
            userEmail={userEmail}
            navLocked={navLocked}
            collapsed={collapsed}
            onToggleCollapse={toggleCollapsed}
            countsPromise={navCountsPromise}
          />
        </div>

        {/* Mobile Sheet */}
        <Sheet open={navOpen} onOpenChange={setNavOpen}>
          <SheetContent
            side="left"
            widthClass="w-[248px] max-w-[85vw]"
            hideCloseButton
            className="border-border bg-sidebar-bg p-0 lg:hidden print:hidden"
          >
            <SheetTitle className="sr-only">Navigation</SheetTitle>
            <Sidebar
              role={role}
              userName={userName}
              userEmail={userEmail}
              navLocked={navLocked}
              collapsed={false}
              onNavigate={() => setNavOpen(false)}
              countsPromise={navCountsPromise}
            />
          </SheetContent>
        </Sheet>

        {/* Main layout */}
        <div className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden print:h-auto print:w-full print:min-w-full print:overflow-visible">
          <div className="shrink-0 print:hidden">
            <TopBar
              title={title}
              role={role}
              navLocked={navLocked}
              onOpenNav={() => setNavOpen(true)}
            />
          </div>

          <main
            id="main"
            className="relative flex min-h-0 flex-1 flex-col overflow-y-auto print:overflow-visible print:p-0"
          >
            <div className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col px-4 pt-5 pb-6 sm:px-6 sm:pt-6 sm:pb-7 lg:px-7 print:max-w-none print:p-0">
              {children}
            </div>
          </main>
        </div>
      </div>
    </BreadcrumbProvider>
  );
}
