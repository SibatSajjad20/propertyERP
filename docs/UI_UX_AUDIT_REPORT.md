# Sardar's Mall ERP — Comprehensive UI/UX Audit Report

- **Audit Scope:** Full read-only frontend audit across all layout wrappers, navigation shell, design tokens, shared UI primitives (`src/components/`), and all 16+ application modules & routes (`src/app/`, `src/features/`).
- **Inspection Method:** Static source inspection paired with live Chromium rendering & DOM bounding-box measurements at `http://localhost:3000` across **Desktop (`1440×900`)**, **Tablet (`768×1024`)**, and **Mobile (`375×812`)**.
- **Code Modified:** None (read-only audit).

---

## Design Language & Contract Baseline

- **Audited surface:** Sardar's Mall Property ERP Next.js App Router web application (`(auth)` and `(app)` route groups).
- **Design sources:**
  - `src/styles/globals.css` (runtime color `@theme inline` & base styles)
  - `src/styles/tokens.css` (runtime radii, shadows, layout, and motion tokens)
  - `.cursor/rules/design.mdc` (active engineering design contract)
  - `docs/DESIGN.md` & `AGENTS.md` (architectural/design documentation — partially drifted from current runtime code)
- **Governing primitives:** `AppShell`, `Sidebar`, `TopBar`, `PageHeader`, `Button`, `Input`, `Select`, `DatePicker`, `MoneyInput`, `NumberInput`, `Textarea`, `Label`, `Badge`/`Pill`/`StatusDot`, `Dialog`, `Sheet`, `DropdownMenu`, `Panel`, `StatStrip`/`StatCell`, `StatCard`, `SegmentedControl`, `Tabs`, `FilterBar`, `FormSection`, `EmptyState`, `DataTable`.
- **Explicit exceptions:** None documented.

### Executive Summary — Highest-Leverage Fixes ("Improve First")

1. **Unify the Broken 4-Tier Control Height Scale (`28px / 32px / 34px / 36px / 38px`)** to a single `md = 36px (h-9)` / `sm = 32px (h-8)` system across `Button`, `Input`, `SelectTrigger`, `DatePicker`, `SegmentedControl`, and `FilterChip` — eliminating vertical jaggies on every toolbar, header, and modal in the ERP.
2. **Fix Broken / Mutated Semantic Color Tokens (`--sold`, `text-good`, `text-ink2`, `text-accent`, `bg-wash`, `border-line-hover`) & Invisible Progress Bars** — changing `--sold` from red to slate silently turned all destructive dropdown actions, error alerts, validation messages, and confirmation buttons neutral gray; raw hexes passed as CSS class names (`#0B3F66`) rendered KPI progress bars invisible; and `formatPkrCompact()` + `prefixRs` produced `"Rs Rs 0"` / `"Rs Rs 24,000"` duplicates.
3. **Make `StatStrip`, `Panel` Headers, `ReportTabs`, `SegmentedControl`, `FormSection`, and Data Tables Responsive** — eliminates page-level horizontal scrollbars on mobile (`375px`), fixes unreadable `64px`-wide KPI cells, prevents `768px` tablet squishing (e.g., `35.7px` inputs on `/settings/company`), and stops `Panel` titles from truncating even on `1440px` desktop.

---

## Part A: Global Design System Issues

These issues live in shared tokens, shell wrappers, or `src/components/ui/` primitives and cascade across multiple or all pages.

### A1. Severe Control Height & Radius Fragmentation (Buttons vs. Inputs vs. Selects vs. Pickers)

`.cursor/rules/design.mdc` (§2) mandates a single control scale across the entire app: **`md = h-9 (36px)`** and **`sm = h-8 (32px)`** with **`rounded-[8px]`** on all controls. Runtime primitives violate this in five different directions simultaneously:

| Component                              | File & Lines                                                                                                                                                             | Current `md` Height                   | Current `sm` Height                   | Radius                     | Border / Shadow                           |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------- | ------------------------------------- | -------------------------- | ----------------------------------------- |
| `Button`                               | `src/components/ui/button.tsx:30-34`                                                                                                                                     | `h-[34px]` (`34px`)                   | `h-[28px]` (`28px`)                   | `8px` (`md`), `7px` (`sm`) | `border-border`, `shadow-[0_1px_1px_...]` |
| `Input` / `MoneyInput` / `NumberInput` | `src/components/ui/input.tsx:20,51-52`                                                                                                                                   | `h-[38px]` (`38px`)                   | `h-[32px]` (`32px`)                   | `8px`                      | `border-border`, no shadow                |
| `SelectTrigger`                        | `src/components/ui/select.tsx:36`                                                                                                                                        | `h-[38px]` (`38px`)                   | `h-[32px]` (`32px`)                   | `8px`                      | `border-border`, no shadow                |
| `DatePicker` trigger                   | `src/components/ui/date-picker.tsx:271`                                                                                                                                  | `h-9` (`36px`)                        | _(no sm)_                             | `8px`                      | `border-line`, `shadow-xs`                |
| `SegmentedControl`                     | `src/components/ui/segmented-control.tsx:33,46-47`                                                                                                                       | `32px` total (`h-[28px]` + `p-[2px]`) | `28px` total (`h-[24px]` + `p-[2px]`) | `8px` / `6px`              | `bg-[#EEF1F4]`                            |
| `FilterChip`                           | `src/components/ui/filter-bar.tsx:39`                                                                                                                                    | `h-7` (`28px`)                        | —                                     | `6px`                      | `border-line`                             |
| Ad-hoc search `<input>`s               | `inventory-screen.tsx:381`, `bookings-screen.tsx:139`, `reservations-screen.tsx:176`, `sold-screen.tsx:126`, `agreements-screen.tsx:108`, `client-ledger-screen.tsx:291` | `h-9` (`36px`)                        | —                                     | `8px`                      | `border-line`                             |

- **Observed Visual Impact:** On `/`, `/inventory`, `/structure`, `/bookings/[id]` (Record Payment modal), `/agreements/new`, `/reports/client-ledger`, and `/settings/users`, adjacent buttons (`34px`), search inputs (`36px`), selects (`38px`), date pickers (`36px`), and segmented controls (`28px`/`32px`) sit visibly out of alignment on the same horizontal row. Developers have started fighting this with one-off overrides like `h-8.5` (`audit-screen.tsx:369-446`, `company-settings-screen.tsx:169`) and `h-[36px] w-[195px]` (`src/app/(app)/units/[id]/page.tsx:126-170`).
- **Redundant Button Variants:** `Button` defines `default`, `secondary`, and `outline` (`src/components/ui/button.tsx:16-21`) with **100% identical Tailwind class strings**, creating meaningless API drift.
- **Double Icon Spacing Inside `<Button asChild>`:** `buttonVariants` already applies `gap-1.5` (`button.tsx:30-31`), yet 15+ callers (`inventory-screen.tsx:233,244,254,260,267`, `bookings-screen.tsx:88`, `reservations-screen.tsx:129`, `sold-screen.tsx:85`, `agreements-screen.tsx:63,237,251`, `structure-screen.tsx:254,264,270,294`, `units/[id]/page.tsx:129`) also add `mr-1` or `mr-1.5` on the child icon — producing `12px` icon-to-label gaps on some buttons and `6px` on others.

### A2. Broken, Undefined, and Semantically Mutated Color Tokens

1. **Mutated `--sold` Token Broke Destructive & Error UI App-Wide:**
   - `docs/DESIGN.md:30` and `.cursor/rules/design.mdc:19` defined `--sold` as red (`#9B2C2C`) and used it for destructive actions/errors. `src/styles/globals.css:36` later reassigned `--sold` to **slate gray (`#475569`)** while introducing `--bad: #b42318`.
   - Every UI component still referencing `text-sold`, `bg-sold`, or `border-sold` for danger/errors now renders in **neutral gray**:
     - `src/components/ui/dropdown-menu.tsx:86-88` — `<DropdownMenuItem variant="danger">` uses `text-sold` and `var(--sold)` hover tint. Visually confirmed on `/bookings/[id]` (`Return Booking`) and `/structure` (`Archive block`) rendering in muted gray instead of red.
     - `src/features/sales/components/booking-detail-screen.tsx:1485`, `reservation-detail-screen.tsx:596`, `direct-sale-screen.tsx:677` — Confirmation buttons use `variant="primary" className="bg-sold hover:bg-sold/90"`, producing a slate button with a mismatched **brand-blue border** (`border-primary` inherited from `variant="primary"`).
     - `src/features/installments/components/record-payment-dialog.tsx:163`, `void-payment-dialog.tsx:71-92`, `reschedule-dialog.tsx:174,185,248` — Error alerts, validation failure banners, and the destructive Void Payment header all render gray instead of red.
     - `src/features/profile/components/profile-screen.tsx:144,233,251,336` — All form validation error messages render gray (`text-sold`), looking indistinguishable from muted helper text.
     - `src/features/reports/components/client-ledger-screen.tsx:218-220` — `Overdue Notice` button uses `border-sold/30 text-sold`.
2. **Undefined Tailwind Utility Classes (Silently Failing at Runtime):**
   - `text-good` (undefined — should be `text-ok`): `dashboard-screen.tsx:280`, `structure-screen.tsx:436` (visually confirmed `"24 free"` renders dark neutral ink instead of green), `unit-form.tsx:571`.
   - `text-ink2` (undefined — should be `text-text-secondary`): `src/components/ui/badge.tsx:92-95,118` (`StatusDot` falls back to inherited color).
   - `hover:border-line-hover` (undefined — should be `hover:border-line-strong`): `src/components/ui/date-picker.tsx:272`.
   - `hover:bg-wash/60` (`--color-wash` is not registered in `@theme inline`; only `--color-subtle: var(--wash)` is): `src/components/app-shell/sidebar.tsx:445`.
   - `text-accent` (undefined — only `--color-accent-bright` exists): `src/features/reports/components/report-shell.tsx:121`.
3. **Invisible `StatCell` Segmented Progress Bars:**
   - `src/components/ui/stat-strip.tsx:115` interpolates `seg.color` into **`className`** (`className={cn("h-full ...", seg.color || "bg-primary")}`), NOT `style={{ backgroundColor }}`.
   - Callers pass raw hex strings: `dashboard-screen.tsx:303,307,311` (`"#0B3F66"`, `"#0B558B"`, `"#7FA6C6"`) and `inventory-screen.tsx:352` (`"#0B3F66"`).
   - **Browser-Verified Result:** Invalid CSS classes produce `background-color: rgba(0, 0, 0, 0)` — both progress bars render as completely empty gray tracks.
4. **Duplicate `"Rs Rs "` Currency Prefix (`formatPkrCompact` + `StatCell.prefixRs`):**
   - `src/lib/money.ts:104-120` omits `"Rs "` for amounts ≥ 1 Lac (`"1.2 Cr"`, `"4.5 Lac"`), but calls `formatPkrLedger()` (which **prepends `"Rs "`**) for amounts `< 1 Lac` (`"Rs 0"`, `"Rs 24,000"`).
   - Pairing `prefixRs` with `formatPkrCompact()` on `dashboard-screen.tsx:274,319,327,335`, `inventory-screen.tsx:326`, and `src/app/(app)/units/[id]/page.tsx:185,192` produces **`"Rs Rs 0"`** and **`"Rs Rs 24,000"`** in the live UI. (`bookings-screen.tsx`, `sold-screen.tsx`, and `installments-screen.tsx` had to band-aid this with `.replace(/^Rs\s+/, "")`.)

### A3. Typography, Iconography, and Border Radius Sprawl

1. **Monospace Font Broken / Spec Drift:**
   - `AGENTS.md`, `docs/DESIGN.md:53-55`, and `.cursor/rules/design.mdc:69-70` mandate **Geist Sans** for UI/KPIs and **Geist Mono** strictly for unit codes (`.unit-code`), IDs, and booking numbers.
   - Runtime (`src/app/layout.tsx:3`, `src/styles/globals.css:82-83`, `src/styles/tokens.css:3-4`) loads `@fontsource-variable/inter` and aliases **both `--font-sans` and `--font-mono` to `"Inter Variable"`**. As a result, `font-mono` and `.unit-code` never render in a monospace typeface.
2. **4 Conflicting Phosphor Icon Weights Mixed Everywhere:**
   - Contract (`AGENTS.md`, `design.mdc:78`) specifies **Phosphor `weight="light"` only**.
   - Codebase scan across `src/**/*.tsx`: `weight="light"` (**164**), `weight="bold"` (**73**), `weight="regular"` (**38**), `weight="fill"` (**15**). Even within single components, weights clash (e.g., `date-picker.tsx:279` uses `light` next to `bold` on lines `293,309,317,332,340`; `page-header.tsx:40` uses `bold` while `dialog.tsx:47` uses `light`; `dashboard-screen.tsx:260` uses `Plus weight="light"` while `bookings-screen.tsx:88` uses `Plus weight="bold"`).
3. **12 Border Radius Values Instead of 3-Tier Scale (`8px / 12px / 16px`):**
   - Scan found: `rounded-[8px]` (165), `rounded-[6px]` (56), `rounded-[12px]` (47), `rounded-[4px]` (30), `rounded-[10px]` (23), `rounded-[2px]` (9), `rounded-[7px]` (7), `rounded-[16px]` (5), `rounded-[5px]` (4), plus `rounded-md`, `rounded-lg`, `rounded-xl`.
   - `DialogContent` (`src/components/ui/dialog.tsx:39`) uses `rounded-[8px]` instead of the documented `16px` (`--radius-lg`, `tokens.css:13`, `design.mdc:20`).
   - `Sidebar` (`sidebar.tsx`) alone mixes 4 different radii: `rounded-[10px]` (brand button), `rounded-[7px]` (nav items), `rounded-[6px]` (sub-tabs), and `rounded-[8px]` (profile button).
4. **Hardcoded Hex Values Bypassing Tokens:**
   - Ad-hoc hex colors (`#FAFBFC`, `#F1F3F6`, `#F8FAFC`, `#EDF0F3`, `#8391A2`, `#CBD2DA`, `#FEF6EE`, `#B54708`, `#9B2C2C`, `#9B1C10`) are duplicated across `button.tsx`, `badge.tsx`, `sidebar.tsx`, `top-bar.tsx`, `filter-bar.tsx`, `segmented-control.tsx`, `data-table.tsx`, and feature screens instead of semantic tokens.

### A4. Shared Layout & Component Structural Flaws

1. **`StatStrip` Hardcodes Single-Row Inline Grids (`src/components/ui/stat-strip.tsx:11-30,63`):**
   - All **15 `<StatStrip>` instances** across the ERP pass `columns={3|4|5}` or `columns="1.15fr ..."` without responsive Tailwind `grid-cols-*` classes. Because `StatStrip` sets `style={{ gridTemplateColumns }}`, mobile (`375px`) and tablet (`768px`) cannot wrap cells — crushing 4–5 KPIs into `56–65px` columns where every label and figure truncates to 1–4 characters (`Boo...`, `1...`, `Rs...`).
   - Additionally, `StatCell` uses `border-l border-line first:border-l-0` (`stat-strip.tsx:63`), which breaks visually if wrapped into multi-row grids (leaving left borders on row-2 start cells and no horizontal divider between rows).
2. **`Panel` Header Inline Truncation Bug (`src/components/ui/panel.tsx:35-51`):**
   - `Panel` places `title` and `hint` side-by-side inside one `flex min-w-0 items-center gap-2` row with `truncate` on both. On narrow columns (`1440px` `/structure` Blocks panel) and all mobile (`375px`) screens, the **primary heading truncates** (`"Blo... Wings & secti..."`, `"Disp..."`, `"Security..."`, `"Collections & ..."`, `"Roles & ..."`).
3. **`Label` + `Input` Inline Staggering Bug (`src/components/ui/label.tsx:13`, `src/components/ui/input.tsx:49`):**
   - Neither `Label` nor `Input` sets `display: block`. Whenever a container uses `space-y-1.5` and caps `<Input className="max-w-md">` narrower than the parent width (e.g., `/settings/profile`), the inline `<label>` and inline-block `<input>` render **on the same horizontal line**, staggering every input horizontally based on label text length.
4. **`Dialog` Mobile Viewport & Footer Spacing Bugs (`src/components/ui/dialog.tsx:39,69`):**
   - `DialogContent` has `w-full max-w-lg` with **no horizontal viewport gutter** (`max-w-[calc(100vw-2rem)]`) and **no `max-h-[90vh] overflow-y-auto`**, causing modals to touch viewport edges on mobile (`375px`) and clip vertically on short viewports.
   - `DialogFooter` (`dialog.tsx:69`) defines `flex-col-reverse sm:flex-row sm:justify-end sm:gap-2` — omitting `gap-2` on mobile so stacked buttons collide with `0px` separation.
5. **Inconsistent Page Header Margins & AppShell Gutters:**
   - `AppShell` (`app-shell.tsx:119`) uses `px-7 pt-6 pb-7` (`28px` horizontal even on `375px` mobile), while `TopBar` (`top-bar.tsx:161`) uses `px-5 sm:px-7` (`20px` on mobile) — creating an `8px` left/right edge misalignment between the TopBar and page content on mobile.
   - `PageHeader` (`page-header.tsx:34`) bakes in `mb-5` (`20px`), while parent screens wrap it in `space-y-5` or `space-y-6`. Half of the screens (`bookings`, `reservations`, `sold`, `agreements`, `installments`) pass `className="mb-0"` to cancel it; the other half (`dashboard`, `inventory`, `reports`, `users`, `company`, `profile`, `audit`, `import`, `structure`) do **not**, causing wildly uneven gaps (`20px` vs. `36px` vs. `44px`) between `PageHeader` and the first section.
   - `PageHeader` actions (`page-header.tsx:80`) use `flex shrink-0 items-center gap-2` with no `flex-wrap`, causing multi-button headers to overflow horizontally on mobile (`/`, `/bookings/[id]`).
6. **TopBar & Sidebar Navigation Redundancy / Misleading Affordances:**
   - **Duplicate sidebar collapse controls:** Rendered simultaneously in `TopBar` (`top-bar.tsx:175-183`, `size-7 rounded-[6px]`) AND `Sidebar` footer (`sidebar.tsx:560-580`, `h-[30px] rounded-[7px]`).
   - **Fake-clickable breadcrumbs:** `top-bar.tsx:191` styles parent breadcrumb items with `hover:text-ink` despite being non-interactive `<span>` elements (no `<Link>`).
   - **Inconsistent `<thead>` & Table Card Styling:** `bookings`, `reservations`, `sold`, `agreements`, and `DataTable` use sentence-case `text-[12px] font-medium` headers inside `rounded-[12px] border-border shadow-card` cards, whereas `users`, `company-settings`, and `audit` use uppercase `text-[11px] font-semibold tracking-wider` headers inside flat `rounded-[8px] border-line` boxes.
   - **Competing KPI & Empty State Primitives:** Both `StatCard` (`stat-card.tsx`, with `card-interactive` hover-lift on non-clickable cards) and `StatStrip` coexist; `EmptyState` (`empty-state.tsx`) is ignored by almost every list table, which instead render inconsistent raw `<td>` strings (`py-12` vs `p-8` vs `h-32` vs custom inline icons).
7. **Inconsistent Primary Action Placement Across Forms & Modals:**
   - `Company Settings`: Top-right `PageHeader` only (no bottom submit).
   - `UnitForm` (`/units/new`, `/units/[id]/edit`): Vertical stack in sticky right rail (`size="lg"` primary + `size="md"` ghost Cancel + `size="lg"` danger Archive).
   - `New Agreement`: Bottom full-width card bar with `justify-between` (Cancel far-left, Submit far-right).
   - `Profile`: Left-aligned inline buttons inside each card (`variant="secondary"` for "Save name", `variant="primary"` for "Update password").
   - `BookingWizard`: Duplicated/floating action bar in `PageHeader` (`renderActionButtons()`).
   - `DirectSale`: Vertical stack inside right-rail summary card, with final confirm button colored slate (`bg-sold`).

---

## Part B: Page-by-Page & Module Flaws

### 1. Login (`/login`)

- **Files:** `src/app/(auth)/login/login-screen.tsx`, `src/app/(auth)/login/login-form.tsx`
- **Flaws:**
  - **Dead link (`login-form.tsx:148-154`):** `"Forgot password?"` points to `href="#"` with a `TODO` comment — clicking it does nothing.
  - **"AI Slop" Nonsensical `"or"` Divider (`login-form.tsx:173-184`):** Renders an `"or"` divider pill (`bg-white`, which visibly clashes against the translucent `bg-white/80` card) followed only by `"Authorized personnel only"` rather than an alternate sign-in method.
  - **Design-ban & token violations (`login-screen.tsx:37,203,209-227`, `login-form.tsx:22,95,139,162,168`):** Uses glassmorphism (`bg-white/80 backdrop-blur-sm`, banned by `docs/DESIGN.md:160`), `rounded-xl`, raw hexes (`#F3F5F7`, `#E3E7EC`, `#9B2C2C`), and overrides `Button` height (`h-11` = `44px`) and shadow (`shadow-none`) alongside raw `<input>` elements.

### 2. Dashboard (`/` and `/dashboard`)

- **Files:** `src/features/dashboard/components/dashboard-screen.tsx`, `dashboard-filters.tsx`, `collections-chart.tsx`
- **Flaws:**
  - **Invisible progress bar (`dashboard-screen.tsx:300-313`):** Passes `"#0B3F66"`, `"#0B558B"`, `"#7FA6C6"` to `StatCell.progress[].color` (applied as `className`), rendering an empty transparent track in Chrome.
  - **Duplicate currency prefix (`dashboard-screen.tsx:274,319,327,335`):** `prefixRs` + `formatPkrCompact()` renders **`"Rs Rs 0"`** on `Due next 7 days` (and any metric < 1 Lac).
  - **Undefined `text-good` token (`dashboard-screen.tsx:280`):** Positive MoM percentage delta renders in neutral ink instead of green.
  - **Header control height mismatch (`dashboard-filters.tsx:101,120,138` vs `dashboard-screen.tsx:258`):** `SelectTrigger` (`38px`) sits directly beside `Export` (`34px`) and `New booking` (`34px`) — `4px` jagged misalignment on desktop.
  - **Mobile (`375px`) overflow & collapse:**
    - `dashboard-screen.tsx:251`: Header action row lacks `flex-wrap`, clipping `New booking` at the right viewport edge.
    - `dashboard-screen.tsx:270`: `<StatStrip columns="1.15fr 1.2fr 1fr 1fr 1fr">` squishes all 5 KPIs to **`64.4px`** wide (`Boo...`, `1...`, `R...`, `D...`, `O...`).
    - `collections-chart.tsx:50`: Legend + `SegmentedControl` row lacks `flex-wrap`, pushing `"Bookings value"` past the card edge (`Bookings va` clipped).
    - `dashboard-screen.tsx:344-346`: `Panel` header truncates `"Collections & ..."` and `"Absorption and cash i..."`.

### 3. Units Inventory (`/inventory`)

- **Files:** `src/features/units/components/inventory-screen.tsx`, `inventory-table.tsx`
- **Flaws:**
  - **5-Button Header Clutter & Tablet Squish (`inventory-screen.tsx:228-272`):** Places 5 buttons (`Merge Requests`, `Merge Units`, `Export`, `Import`, `New unit`) in `PageHeader`, all with duplicate `mr-1.5` icon margins. At `768px`, the subtitle `"368 units across 11 floors"` is crushed into **5 vertical lines** (`368 / units / across / 11 / floors`). At `375px`, buttons wrap to 3 rows and category tabs wrap to 4 rows (`158.8px` tall).
  - **3 Different Control Heights in One Toolbar (`inventory-screen.tsx:381,394,414,446,469,482`):** Raw `<input>` search (`36px`, `border-line`, `text-[12px]`) + 4× `<SelectTrigger>` (`38px`, `border-border`, `text-[13px]`) + `Reset` `<Button size="sm">` (`28px`).
  - **Invisible `Sold` progress bar (`inventory-screen.tsx:352`):** Uses invalid class `"#0B3F66"` (while `Available` on line `339` uses default `bg-primary` and renders blue).
  - **Non-responsive 4-column `StatStrip` (`inventory-screen.tsx:317`):** Squishes cells to `65.3px` at `375px`.
  - **Desktop (`1440px`) Table Right-Edge Clip (`inventory-table.tsx:244-279`):** Table measures `1123.1px` inside a `1104px` container (`+19.1px` overflow), forcing horizontal scroll just to reveal the `Actions` (`⋯`) column even on a `1440px` monitor (caused by `unitNumber` `min-w-[200px]` on line `249`).

### 4. Unit Detail, Create & Edit (`/units/[id]`, `/units/new`, `/units/[id]/edit`)

- **Files:** `src/app/(app)/units/[id]/page.tsx`, `src/features/units/components/unit-action-dropdown.tsx`, `unit-form.tsx`
- **Flaws:**
  - **Duplicate currency prefix (`src/app/(app)/units/[id]/page.tsx:185,192`):** Renders **`"Rs Rs 24,000"`** on `Rate per sq ft`.
  - **Rigid ad-hoc header buttons (`units/[id]/page.tsx:126,136,144,161,170`, `unit-action-dropdown.tsx:23`):** Hardcodes `h-[36px] w-[195px]` (overriding `Button md` `34px` and forcing unnatural `195px`-wide buttons) plus `mr-1.5` double icon gap (`page.tsx:129`).
  - **Non-responsive `StatStrip` (`units/[id]/page.tsx:182`):** Truncates KPI text at `375px`; ad-hoc `mb-1` / `mb-2` fight parent `space-y-6`.
  - **Cramped `FormSection` inside 8-col Grid (`unit-form.tsx:167-350` + `form-section.tsx:20`):** `FormSection` reserves `280px + 40px` (`320px`) for its left description column inside `lg:col-span-8`, squeezing the `sm:grid-cols-2` inputs severely at `1024px–1200px`.
  - **Undefined `text-good` (`unit-form.tsx:571`)** on price delta; **mismatched right-rail button heights (`unit-form.tsx:615,625,638`)**: `lg` (`40px`) Submit & Archive vs `md` (`34px`) ghost Cancel.

### 5. Bookings (`/bookings`, `/bookings/new`, `/bookings/[id]`)

- **Files:** `src/features/sales/components/bookings-screen.tsx`, `booking-wizard.tsx`, `booking-detail-screen.tsx`, `schedule-preview-cards.tsx`
- **Flaws:**
  - **`/bookings`:**
    - Non-responsive 4-cell `StatStrip` (`bookings-screen.tsx:96`) truncates at `375px`.
    - Toolbar height mismatch (`bookings-screen.tsx:139` `36px` raw input vs `143` `32px`/`28px` `SegmentedControl`).
    - **Mobile (`375px`) page-level horizontal overflow:** 5-tab `SegmentedControl` extends to `x=500.9px` (exceeds `360px` main width).
    - `PageHeader` CTA uses `Plus weight="bold" className="mr-1.5"` (`bookings-screen.tsx:88`); plain `<td>` empty state (`line 215`).
  - **`/bookings/new` (`booking-wizard.tsx`):**
    - **5-Step Stepper overflow (`booking-wizard.tsx:605-640`):** Slightly overflows `768px` (`right=763.8px` vs `752.8px` container) and causes page-level overflow on `375px` (`Step 5` at `right=763.8px`).
    - Filter row mixes `38px` Floor/Category selects with `36px` search input and `34px` `Next: Payment Plan` button.
    - **Tables missing `overflow-x-auto`:** `booking-wizard.tsx:983` (Payment Schedule Breakdown) and `schedule-preview-cards.tsx:103,212`.
  - **`/bookings/[id]` (`booking-detail-screen.tsx`):**
    - **Header overflow on `375px` (`line 465`):** `flex items-center gap-2` without `flex-wrap` pushes `Record payment` to `right=413.7px`.
    - **Broken danger styling (`lines 511-514, 1485`):** `Return Booking` dropdown item and modal confirm button use `text-sold` / `bg-sold` (slate gray instead of red).
    - **5-cell `StatStrip` (`lines 547-570`):** Uses ALL-CAPS labels (`TOTAL PRICE`, `PAID SO FAR`, `REMAINING` — contradicting sentence/title case on every other page), full `formatPkr()` values at `22–26px`, and non-responsive `columns="1.05fr ..."` — truncating values on both `768px` and `375px`.
    - **Tabs overflow on `375px`:** `Overview`..`Activity (8)` extends to `right=500.6px`.

### 6. Reservations (`/reservations`, `/reservations/new`, `/reservations/[id]`)

- **Files:** `src/features/sales/components/reservations-screen.tsx`, `reservation-detail-screen.tsx`
- **Flaws:**
  - **Mobile (`375px`) page-level overflow (`reservations-screen.tsx:180-232`):** 5-option `SegmentedControl` extends to `right=481.6px`; non-responsive 4-cell `StatStrip` (`line 137`) crushes cells.
  - **Tablet (`768px`) table overflow (`reservations-screen.tsx:238`):** Table (`840px`) overflows `680px` wrapper (`+160px`), pushing `Extend` / `Convert` / `View` action buttons offscreen.
  - **Toolbar height mismatch:** `36px` raw `<input>` (`line 176`) vs `32px` `SegmentedControl` (`line 180`).
  - **Broken cancel confirmation color (`reservation-detail-screen.tsx:596`):** Uses `variant="primary" className="bg-sold hover:bg-sold/90"` (slate fill + blue border).

### 7. Installments & Payment Modals (`/installments`)

- **Files:** `src/features/installments/components/installments-screen.tsx`, `record-payment-dialog.tsx`, `void-payment-dialog.tsx`, `reschedule-dialog.tsx`, `edit-payment-dialog.tsx`
- **Flaws:**
  - **`/installments` (`installments-screen.tsx`):** Non-responsive 4-cell `StatStrip` (`lines 393, 667`) truncates on `375px`; search input (`36px`) mismatches `SegmentedControl` (`32px`/`28px`).
  - **`RecordPaymentDialog` (`record-payment-dialog.tsx`):**
    - Mixed heights & radii inside the same form rows: `MoneyInput` (`38px`, `8px`) vs `DatePicker` (`36px`, `border-line`, `shadow-xs`) on `lines 175-189`; `SelectTrigger` (`38px`, `8px`) vs raw `<input>`s (`36px`, `rounded-[6px]`, `text-[12px]`) on `lines 240-297`.
    - Non-responsive `grid-cols-2` (`lines 170,194`) and `grid-cols-3` (`line 234`) crush fields on mobile.
    - Error banner (`line 163`) uses `text-sold` / `bg-sold/10` (renders slate gray).
  - **`VoidPaymentDialog` (`void-payment-dialog.tsx`):**
    - Destructive header, warning banner, and error box (`lines 71-92`) all use `sold` (slate gray instead of `bad` red).
    - Final destructive submit (`line 124`) uses outlined `variant="danger"` instead of `variant="dangerSolid"`.
  - **`RescheduleDialog` (`reschedule-dialog.tsx`):**
    - **Close `X` button collision (`lines 151-169`):** Right-aligned `Target Balance` block in custom `DialogHeader` collides with `DialogContent`'s absolute `top-4 right-4` close button.
    - **Table clips horizontally (`line 211`):** Wrapper uses `overflow-hidden overflow-y-auto` without `overflow-x-auto`; `<thead>` (`line 213`) has conflicting `bg-subtle/60 bg-surface`.
    - Error & mismatch states (`lines 174,185,248`) use `sold` (slate gray).

### 8. Agreements (`/agreements`, `/agreements/new`, `/agreements/[id]`)

- **Files:** `src/features/agreements/components/agreements-screen.tsx`, `new-agreement-screen.tsx`, `agreement-detail-screen.tsx`
- **Flaws:**
  - **`/agreements`:**
    - **Zero gap on `375px`:** `New Agreement` button sits with `0px` vertical spacing above `StatStrip`; 4-cell `StatStrip` (`line 71`) truncates.
    - **Mobile (`375px`) overflow:** `Awaiting Sign (4)` tab extends to `right=377.9px`.
    - **Row Action Hierarchy Abuse (`lines 229-255`):** Places 3 buttons including a solid blue `variant="primary"` (`Manage`) on **every row**, creating visual clutter that competes with the page CTA; the icon-only download button (`line 241`) uses padded `size="sm"` instead of `size="iconSm"`.
    - **Tablet (`768px`) table overflow:** Table (`792.4px`) overflows `680px` wrapper (`+112.4px`), pushing `Manage` offscreen.
  - **`/agreements/new` (`new-agreement-screen.tsx`):**
    - **Jagged 3-column date row (`lines 266-303`):** `Input` (`38px`) — `DatePicker` (`36px`, `border-line`, `shadow-xs`) — `Input` (`38px`).
    - Bottom action bar (`line 386`) uses `justify-between` with `weight="bold"` icons (`lines 389,401`), diverging from `UnitForm` and `CompanySettings`.

### 9. Sold Units & Direct Sale (`/sold`, `/sold/new`, `/sold/[id]`)

- **Files:** `src/features/sales/components/sold-screen.tsx`, `direct-sale-screen.tsx`, `sold-detail-screen.tsx`
- **Flaws:**
  - **`/sold`:** Non-responsive 3-cell `StatStrip` (`line 93`) truncates on `375px`; `0px` gap below `New direct sale` on `375px`; toolbar `36px` input vs `32px` `SegmentedControl`; inconsistent empty cell padding (`p-8` on `line 185` vs `py-12` on Bookings/Reservations).
  - **`/sold/new` (`direct-sale-screen.tsx:633,648,677-687`):** Final `"Confirm & Mark Unit SOLD"` CTA uses `variant="primary" className="... bg-sold hover:bg-sold/90"` (renders slate gray with a blue border!), and concession delta uses `text-sold` (slate gray).

### 10. Reports & Client Ledger (`/reports/*`, `/reports/client-ledger`)

- **Files:** `src/features/reports/components/report-shell.tsx`, `client-ledger-screen.tsx`, `overdue-notice-dialog.tsx`, `src/app/(app)/reports/client-ledger/page.tsx`
- **Flaws:**
  - **`select-none` Blocks Copying Financial Data (`report-shell.tsx:148`, `client-ledger-screen.tsx:204`):** Wraps the **entire report & ledger pages** in `select-none` — users cannot select/copy client CNICs, amounts, or table cells.
  - **Conflicting 5th Tab Label:** `report-shell.tsx:79` and `sidebar.tsx:77` label `/reports/installments` as **`"Installment Logistics"`**, whereas `client-ledger-screen.tsx:254` labels the exact same URL as **`"Collections"`**.
  - **Mobile (`375px`) `ReportTabs` Overflow & Uneven Height (`report-shell.tsx:72`, `client-ledger-screen.tsx:248`):** Tab container lacks `overflow-x-auto` and links lack `whitespace-nowrap` — extending to `right=516.5px` while wrapping multi-word tabs to `56.6px` height vs `37.1px` for single-word tabs.
  - **Period Pill Layout Shift (`report-shell.tsx:320-324`):** Active pill (`This Month`, `26px`) lacks a `border` while inactive pills (`27.6px`) have `border border-border`, causing a height shift when clicked; selects (`32px`) mismatch `Reset` button (`28px`).
  - **Undefined `text-accent` token (`report-shell.tsx:121`)** and non-responsive `<StatStrip columns={stats.length}>` (`line 108`).
  - **Duplicate `<title>` suffix (`src/app/(app)/reports/client-ledger/page.tsx:9`):** Hardcodes `— Sardar's Mall ERP` inside `RootLayout`'s `%s · Sardar's Mall ERP` template.
  - **Native OS `<select>` (`overdue-notice-dialog.tsx:289`):** The only visible raw `<select>` in the app (with a Unicode `★` prefix), bypassing the Radix `Select` design primitive.
  - **Client Ledger search alignment (`client-ledger-screen.tsx:291-296`):** `36px` raw search `<input>` next to `34px` `Search Client` button; `Overdue Notice` button (`line 218`) uses gray `text-sold`.

### 11. Building Structure (`/structure`)

- **Files:** `src/features/structure/components/structure-screen.tsx`, `floor-rates-dialog.tsx`
- **Flaws:**
  - **Desktop (`1440px`) Header & Card Truncation:**
    - `structure-screen.tsx:213-274`: Property `SelectTrigger` (`38px`) mismatches the 4 adjacent header buttons (`34px`), and header icons include double-spacing `mr-1`/`mr-1.5`.
    - `structure-screen.tsx:284-298`: `Blocks` `Panel` header truncates at `1440px` desktop to **`"Blo... Wings & secti... + New"`**; unit tiles truncate (`"GF-... Availa..."`).
  - **Broken semantic colors:** `"24 free"` uses undefined `text-good` (`line 436`, renders neutral ink); `Archive block` uses `variant="danger"` (`line 365`, renders slate gray).
  - **Inconsistent row-action trigger:** `size-7 rounded-[6px]` (`lines 345,452`) vs `size-8 rounded-[8px]` in `InventoryTable`.

### 12. Batch Import (`/import`)

- **Files:** `src/features/import/components/import-screen.tsx`, `import-batch-history.tsx`, `import-preview-table.tsx`
- **Flaws:**
  - **Mobile (`375px`) Stepper & Badge Clipping (`import-screen.tsx:265-298`):** 4-step stepper lacks `overflow-x-auto` / `flex-wrap`, clipping Step 4 (`"Import"`) off the right viewport edge and creating page-level horizontal scroll. `"Rolled Back"` badge in `Ingested Batches` clips as `"Rolled Bac"`.
  - **Broken rollback/error icon colors (`import-batch-history.tsx:143`, `import-preview-table.tsx:180`):** Uses `text-sold` (slate gray instead of red).

### 13. Users (`/settings/users`)

- **Files:** `src/features/users/components/users-screen.tsx`
- **Flaws:**
  - **Table Missing `overflow-x-auto` (`users-screen.tsx:244-245`):** Wrapper uses `overflow-hidden rounded-[8px] border-line` with no horizontal scroll container.
    - At `768px`, the `706.2px` table overflows its `681.6px` wrapper (`+24.6px`), pushing row `Actions` buttons outside the card.
    - At `375px`, it overflows by `+417.4px`, clipping `ROLE` badges (`• Inve`, `• Sale`, `• Adr`) and hiding `Status`, `Last login`, and `Actions` completely.
  - **10px Toolbar Height Mismatch (`users-screen.tsx:221` vs `239`):** `Input` (`38px`) sits directly beside `SegmentedControl size="sm"` (`28px` total / `24px` buttons).
  - **Inconsistent Card/Table Styling:** Uses `rounded-[8px] border-line` (no shadow) and uppercase `11px` `<thead>` instead of the `12px` card + sentence-case `12px` `<thead>` standard. `"Roles & ..."` card header truncates on `375px`.

### 14. Company Settings (`/settings/company`)

- **Files:** `src/features/settings/components/company-settings-screen.tsx`
- **Flaws:**
  - **Severe `768px` Tablet & `375px` Mobile Layout Collapse:**
    - `FormSection` (`form-section.tsx:20`) switches to a 2-column `md:grid-cols-[280px_1fr] md:gap-10` grid at `768px`, leaving only `312px` for the right pane.
    - Inside that `312px` pane, `company-settings-screen.tsx:79` applies `md:grid-cols-3`, crushing all 3 bank inputs to **`93.3px`** wide (`e.g. Meeza`, `e.g. Sardar`, `PK00MEZ`).
    - Below it, the Signatories table (`line 142-143`, **missing `overflow-x-auto`**) overflows (`329.8px` inside `312px` at `768px`; `329.8px` inside `239.2px` at `375px`), squishing Name inputs to **`35.7px`** (`A...`, `Ik`, `M`) and clipping the `Remove` trash button offscreen (`right=375.4px`).
  - **Mixed input & button overrides:** Bank inputs (`38px`) vs signatory inputs (`h-8.5` = `34px`, `lines 169,185`); `<Button size="icon" className="size-8">` (`lines 213,220`) overrides `size="icon"` (`34px`) to `32px`; `Save changes` exists only in the top `PageHeader` with no bottom form action bar.

### 15. Profile (`/settings/profile`)

- **Files:** `src/features/profile/components/profile-screen.tsx`
- **Flaws:**
  - **Staggered Horizontal Input Misalignment (`1440px` & `768px`) (`profile-screen.tsx:131-340`):** Because neither `<Label>` nor `<Input>` has `block`, all five `max-w-md` (`448px`) inputs sit inline beside their labels, staggering left edges across five different X coordinates (`639.2px`, `665.5px`, `621.3px`, `602.4px`, `652.5px` at `1440px`).
  - **Misaligned PageHeader vs. Centered Body (`profile-screen.tsx:99` vs `108`):** `PageHeader` spans the full `1440px` container left-aligned while the two `Panel` cards float centered inside `mx-auto max-w-2xl`.
  - **Gray Validation Errors (`profile-screen.tsx:144,233,251,336`):** Uses `text-sold` (slate gray) instead of `text-bad` (red).
  - **Inconsistent Submit Emphasis & Mobile Card Headers:** `"Save name"` uses `variant="secondary"` (`line 171`) while `"Update password"` uses `variant="primary"` (`line 345`); `Panel` titles truncate at `375px` (`Disp...`, `Security...`).

### 16. Audit Log (`/audit`)

- **Files:** `src/features/audit/components/audit-screen.tsx`
- **Flaws:**
  - **Ad-hoc `h-8.5` Toolbar Hack (`audit-screen.tsx:369,379,400,421,446`):** Overrides every `Input`, `SelectTrigger`, and `Button` with `h-8.5` (`34px`) to work around the global `38px` vs `34px` primitive mismatch.
  - **Flat `rounded-[8px] border-line` cards (`lines 355, 460`)** and uppercase `11px` `<thead>` (`line 464`) diverge from the rest of the ERP.
  - **Tablet (`768px`) & Mobile (`375px`) Table Overflow:** Table (`799.5px`) overflows `680px` (`+119.5px`) and `287.2px` (`+512.3px`) wrappers (note: `audit-screen.tsx:461` has `overflow-x-auto`, so users _can_ scroll, but `min-w-[260px]` on `Summary` plus 4 `min-w` columns push the `Details`/`Diff` column offscreen at `768px` tablet).

### 17. Unit Merge Flows (`/inventory/merge`, `/inventory/merges`)

- **Files:** `src/features/units/components/merge-wizard-screen.tsx`, `merge-units-dialog.tsx`, `merge-requests-screen.tsx`
- **Flaws:**
  - **Tables missing `overflow-x-auto`:** `merge-wizard-screen.tsx:303` and `merge-units-dialog.tsx:351` only set `overflow-y-auto`, risking horizontal clipping on narrow viewports.

---

## Part C: Concrete Redesign Recommendations

### 1. Standardize the Control Scale (Single Source of Truth)

Adopt `.cursor/rules/design.mdc` §2 strictly across all form controls and buttons so every inline toolbar, header, and modal aligns to the exact pixel:

| Size Tier                 | Target Height                                 | Padding                                     | Typography      | Radius          | Applies To                                                                                                                                                     |
| ------------------------- | --------------------------------------------- | ------------------------------------------- | --------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`md` (default)**        | **`h-9` (`36px`)**                            | `px-3.5` (buttons), `px-3` (inputs/selects) | `text-[13px]`   | `rounded-[8px]` | `Button`, `Input`, `MoneyInput`, `NumberInput`, `SelectTrigger`, `DatePicker`, `SegmentedControl` (outer `36px`, inner `h-7` + `p-1`), `TopBar` search trigger |
| **`sm` (dense/table)**    | **`h-8` (`32px`)**                            | `px-2.5`                                    | `text-[12.5px]` | `rounded-[8px]` | `Button sm`, `Input sm`, `SelectTrigger sm`, `FilterChip`, `SegmentedControl sm`, row action buttons (`size-8`)                                                |
| **`lg` (auth/hero only)** | **`h-10` (`40px`)**                           | `px-4`                                      | `text-[13.5px]` | `rounded-[8px]` | Login submit & primary full-width form submit (optional — prefer `md` inside ERP pages)                                                                        |
| **Icon-only**             | **`size-9` (`36px`)** / **`size-8` (`32px`)** | `p-0`                                       | —               | `rounded-[8px]` | `Button size="icon"` / `size="iconSm"`, table `⋯` triggers                                                                                                     |

- **Button Variant Cleanup (`src/components/ui/button.tsx`):**
  - Collapse identical `default` / `outline` into `secondary` (keep deprecated aliases temporarily if needed for migration, or migrate all callers to `primary`, `secondary`, `ghost`, `danger`, `dangerSolid`).
  - Rule: **`primary`** = max 1 per page/modal; **`dangerSolid`** = final confirmed destructive modal CTA; **`danger`** = secondary destructive trigger; **`secondary`** = neutral bordered actions; **`ghost`** = inline reset / tertiary actions.
  - Remove all manual `mr-1`/`mr-1.5` on icons inside `<Button>` (let `gap-1.5` handle spacing uniformly) and remove all ad-hoc `h-*` / `w-[195px]` / `bg-sold` overrides.
- **Form Control Base Fixes:**
  - Add `block` to `Label` (`label.tsx:13`) and `Input` (`input.tsx:49`) to permanently prevent label/input horizontal staggering.
  - Standardize `DatePicker` trigger to `border-border` (matching `Input`/`Select`), drop `shadow-xs`, and replace undefined `hover:border-line-hover` with `hover:border-line-strong`.
  - Replace the native `<select>` in `overdue-notice-dialog.tsx:289` with Radix `Select`.

### 2. Repair Design Tokens, Typography & Iconography

- **Color Token Audit (`src/styles/globals.css`):**
  - Keep `--sold: #475569` **strictly for Sold unit status data**, never for errors or danger actions.
  - Replace every destructive/error reference to `sold` (`dropdown-menu.tsx:87`, `profile-screen.tsx`, `record-payment-dialog.tsx`, `void-payment-dialog.tsx`, `reschedule-dialog.tsx`, `booking-detail-screen.tsx:1485`, `reservation-detail-screen.tsx:596`, `direct-sale-screen.tsx:677`, `client-ledger-screen.tsx:218`, `import-batch-history.tsx:143`) with **`bad` (`text-bad`, `bg-bad`, `bg-bad-soft`, `border-bad/25`)** or `<Button variant="dangerSolid">` / `<Button variant="danger">`.
  - Replace all undefined classes globally: `text-good` → `text-ok`, `text-ink2` → `text-text-secondary`, `hover:bg-wash/60` → `hover:bg-subtle/60`, `text-accent` → `text-primary`.
  - Register missing surface-hover tokens (`--surface-hover: #f8fafc`, `--surface-subtle-hover: #f1f3f6`, `--warn: #b54708`, `--warn-soft: #fef6ee`, `--track: #edf0f3`) and eliminate raw hex literals in components.
- **Fix `StatCell` Progress Bar (`stat-strip.tsx:115`) & Currency Formatting (`money.ts:104-120`):**
  - Accept semantic Tailwind classes (`bg-chart-sold`, `bg-chart-booked`, `bg-chart-reserved`) OR apply hex values via `style={{ backgroundColor: seg.color }}` (never pass raw hex strings into `className`).
  - Make `formatPkrCompact()` consistently omit `"Rs "` (or always include `"Rs "` and remove `prefixRs` from `StatCell`), eliminating `"Rs Rs 0"` / `"Rs Rs 24,000"` everywhere without `.replace()` hacks.
- **Lock Radius to 3 Tokens (`8px`, `12px`, `16px`) & Single Icon Weight (`light` or `regular`):**
  - Update `DialogContent` (`dialog.tsx:39`) to `rounded-[16px]` (`--radius-lg`), `max-w-[calc(100vw-2rem)] sm:max-w-lg`, and `max-h-[90vh] flex flex-col`; add `gap-2` to `DialogFooter` (`dialog.tsx:69`) for mobile stacked buttons.
  - Unify all cards/tables/toolbars to `rounded-[12px] border-border bg-surface shadow-card` (`.card`) and controls/nav items/chips to `rounded-[8px]`.
  - Pick **one** Phosphor weight (`weight="regular"` for crisp legibility at 14–16px or `weight="light"` per `design.mdc`) and standardize across all 290 icon usages.
  - Reconcile font docs vs. runtime: either restore **Geist Sans + Geist Mono** (so `.unit-code` / IDs are genuinely monospace) or explicitly update `docs/DESIGN.md` & `design.mdc` to document Inter Variable + a dedicated monospace font (`JetBrains Mono` / `Geist Mono`) for `.unit-code`.

### 3. Standardize Responsive Layout Patterns & Spacing Scale

- **Spacing Scale & AppShell Alignment:**
  - Align `AppShell` (`app-shell.tsx:119`) and `TopBar` (`top-bar.tsx:161`) to matching responsive horizontal padding: **`px-4 sm:px-6 lg:px-7`**.
  - Remove `mb-5` from `PageHeader` (`page-header.tsx:34`) and let every screen own vertical rhythm cleanly via `space-y-6` (24px between major sections) and `gap-4` (16px between cards). Add `flex-wrap` to `PageHeader` actions (`page-header.tsx:80`) and cap header actions to **≤ 3 visible buttons** (group secondary Inventory actions like `Merge Requests` / `Merge Units` / `Import` into a `More` dropdown, matching `BookingDetail`).
  - Remove the duplicate sidebar collapse button (keep only the `TopBar` toggle or only the `Sidebar` footer toggle) and either link parent breadcrumbs to their routes or remove `hover:text-ink`.
- **Responsive `StatStrip` (`stat-strip.tsx`):**
  - Replace inline `gridTemplateColumns` with responsive grid classes (`grid-cols-1 sm:grid-cols-2 lg:grid-cols-4` or `xl:grid-cols-5`) and use `divide-y sm:divide-y-0` + border utilities that handle multi-row wrapping cleanly without orphaned left borders.
  - Standardize `StatCell` labels to Sentence case across all pages (fix ALL-CAPS on `booking-detail-screen.tsx:550-567`).
- **Stack `Panel` Title & Hint (`panel.tsx:39-50`):**
  - Render `hint` on a second line below `title` (`flex flex-col min-w-0 gap-0.5`) instead of inline beside it, so card titles never truncate (`Blo...`, `Disp...`, `Security...`).
- **Scrollable Tabs, Steppers & Segmented Controls:**
  - Add `overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden` and `whitespace-nowrap shrink-0` to `ReportTabs` (`report-shell.tsx:72`, `client-ledger-screen.tsx:248`), `SegmentedControl` (`segmented-control.tsx:33`), and the `Import` / `BookingWizard` steppers (`import-screen.tsx:265`, `booking-wizard.tsx:605`).
  - Unify the 5th report tab label (`"Installment Logistics"` vs `"Collections"`) by extracting a single shared `ReportTabs` component used by both `ReportShell` and `ClientLedgerScreen`.
  - Remove `select-none` from `ReportShell` (`report-shell.tsx:148`) and `ClientLedgerScreen` (`client-ledger-screen.tsx:204`) so financial tables and CNICs are copyable.
- **Responsive `FormSection` & Standard Form Action Placement:**
  - Change `FormSection` (`form-section.tsx:20`) breakpoint from `md:grid-cols-[280px_1fr]` (`768px`) to **`xl:grid-cols-[240px_1fr] xl:gap-8`** (or `lg:grid-cols-[220px_1fr]`) so `768px` tablet forms never collapse into `93px` inputs; on `company-settings-screen.tsx:79`, change `md:grid-cols-3` to `sm:grid-cols-2 xl:grid-cols-3`.
  - Standardize form submit placement across the entire ERP:
    - **Create/Edit pages & Settings:** Sticky or bottom right-aligned bar (`Cancel` secondary left, `Primary Submit` right — matching `DialogFooter`), never top-header-only or mixed sizes.
    - **Modals:** Always use `<DialogFooter>` with `Cancel` (`secondary`) left + Primary/Destructive (`primary` or `dangerSolid`) right; reserve right padding (`pr-10`) in custom `DialogHeader`s so content never collides with the close `X` button (`reschedule-dialog.tsx:161`).
- **Universal Responsive Table Wrapper & Empty State Standard:**
  - Wrap all 9 unprotected `<table>` elements (`users-screen.tsx:245`, `company-settings-screen.tsx:143`, `booking-wizard.tsx:983`, `schedule-preview-cards.tsx:103,212`, `reschedule-dialog.tsx:212`, `merge-units-dialog.tsx:351`, `merge-wizard-screen.tsx:303`, `printable-documents.tsx:360`) in `<div className="overflow-x-auto">`.
  - Standardize all table headers to sentence-case `text-[12px] font-medium text-muted` inside `.card` containers, use `EmptyState` across all empty tables, and demote table-row `"Manage"` buttons (`agreements-screen.tsx:249`) from `variant="primary"` to `variant="secondary"`.

---

### Suggested Implementation Roadmap

| Phase                                             | Scope                                                                                                                                                                                                                                                                      | Impact                                                                           |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| **Phase 1: Tokens & Semantic Bug Fixes**          | Fix `--sold` vs `--bad` usages, undefined tokens (`text-good`, `text-ink2`, `text-accent`, `bg-wash`, `border-line-hover`), `StatCell` progress bar colors, `formatPkrCompact` double `"Rs Rs"`, and remove `select-none` on Reports/Client Ledger.                        | Fixes visible runtime bugs & misleading neutral-gray danger actions immediately. |
| **Phase 2: Control & Primitive Unification**      | Align `Button`, `Input`, `SelectTrigger`, `DatePicker`, `SegmentedControl`, and `FilterChip` to `h-9 (36px)` / `h-8 (32px)` & `rounded-[8px]`; add `block` to `Label`/`Input`; fix `Dialog` radius (`16px`), mobile margins, `DialogFooter` gap; stack `Panel` title+hint. | Eliminates pixel misalignment across every page, toolbar, and modal in one pass. |
| **Phase 3: Responsive Grid, Tables & Navigation** | Make `StatStrip` responsive, shift `FormSection` breakpoint to `xl:`, wrap unprotected tables in `overflow-x-auto`, make `ReportTabs`/`SegmentedControl`/steppers horizontally scrollable, align `AppShell`+`TopBar` padding, and dedupe `ReportTabs` & sidebar toggle.    | Eliminates all `768px` tablet squishing and `375px` mobile horizontal overflows. |
| **Phase 4: Consistency & Visual Polish**          | Standardize icon weights, remove `mr-1.5` double icon gaps, standardize `<thead>` & `EmptyState` across tables, trim `/inventory` header to ≤3 actions, standardize form submit bars, and clean up `/login` (`Forgot password?` + `"or"` divider).                         | Achieves cohesive, institutional-grade UI across all 16+ routes.                 |
