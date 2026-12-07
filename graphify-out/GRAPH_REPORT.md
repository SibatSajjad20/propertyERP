# Graph Report - PropertyERP  (2026-12-07)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 2703 nodes · 8663 edges · 204 communities (129 shown, 75 thin omitted)
- Extraction: 100% EXTRACTED · 0% INFERRED · 0% AMBIGUOUS · INFERRED: 18 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `78ec99bc`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- validation.ts
- cn
- reports/queries.ts
- money.ts
- sales/actions.ts
- units/queries.ts
- installments-screen.tsx
- units/actions.ts
- errorMessage
- enums.ts
- button.tsx
- skeleton.tsx
- effectivePricingArea
- users/actions.ts
- permissions.ts
- lib/auth.ts
- guardEnvironment
- constants.ts
- assertCan
- report-shell.tsx
- requireSession
- sales/schema.ts
- inventory/page.tsx
- UserRole
- compilerOptions
- agreement-document.tsx
- sales/calculator.ts
- batch2-high-security.test.ts
- export/route.ts
- booking-wizard.tsx
- parseDecimal
- dashboard-screen.tsx
- structure.test.ts
- audit-screen.tsx
- getAgreementDetail
- documents/actions.ts
- render.ts
- receipt-document.tsx
- structure/actions.ts
- receipts.ts
- formatPkr
- import/actions.ts
- units/schema.ts
- formatDecimal
- login-rate-limit.ts
- nav.ts
- form-document.tsx
- (app)/layout.tsx
- formatPkrCompact
- 5. Screen Patterns
- db/index.ts
- installments/actions.ts
- use-inventory-query.ts
- scripts
- recordInstallmentPayment
- installments/calculator.ts
- users/schema.ts
- devDependencies
- app-shell.tsx
- e2e-guard.ts
- error-state.tsx
- required.ts
- dependencies
- Decisions
- capture.ts
- parse.ts
- verify.sh
- Handover
- top-bar.tsx
- client-ledger-document.tsx
- structure-panel.tsx
- Agent instructions
- User guide
- ClientLedgerScreenInner
- merge-schema.ts
- sections.ts
- users.test.ts
- transitions-dev/SKILL.md
- Avatar group hover
- Error state shake
- Sardar's Mall ERP
- app/layout.tsx
- data-table.tsx
- payment-receipt-document.tsx
- installment-schedule-document.tsx
- overdue-notice-document.tsx
- Sidebar
- InstallmentsScreen
- Frontend Design
- Card resize
- Number pop-in
- Notification badge
- Text states swap
- Menu dropdown
- Modal open / close
- Panel reveal
- Page side-by-side
- Icon swap
- Transitions.dev
- Architecture
- login-form.tsx
- BookingWizard
- auth-origin.ts
- main
- main
- Contributing
- Data model
- CameraCaptureDialog
- main
- Web Interface Guidelines
- Import rules
- next.config.ts
- package.json
- reservations/page.tsx
- DashboardFilters
- occupancy-chart.tsx
- floor-labels.ts
- Roadmap
- lint-staged.config.mjs
- vercel.json
- instrumentation.ts
- changeUnitStatus
- collectText
- setup-storage.ts
- run-checks.sh
- @better-auth/drizzle-adapter
- browser-image-compression
- class-variance-authority
- cmdk
- PERMISSIONS.md
- dotenv
- drizzle-kit
- eslint
- eslint.config.mjs
- eslint-config-next
- eslint-config-prettier
- exceljs
- @fontsource-variable/inter
- @hookform/resolvers
- husky
- jsdom
- lint-staged
- better-auth
- pg-boss
- @phosphor-icons/react
- pino
- postgres
- @radix-ui/react-checkbox
- @radix-ui/react-dialog
- @radix-ui/react-dropdown-menu
- @radix-ui/react-label
- @radix-ui/react-popover
- @radix-ui/react-scroll-area
- @radix-ui/react-select
- @radix-ui/react-separator
- @radix-ui/react-slot
- @radix-ui/react-switch
- @radix-ui/react-tabs
- @radix-ui/react-tooltip
- @radix-ui/react-visually-hidden
- react
- react-dom
- react-easy-crop
- react-hook-form
- @sentry/nextjs
- server-only
- sharp
- sonner
- @supabase/supabase-js
- @tanstack/react-query
- @tanstack/react-table
- @tanstack/react-virtual
- @visx/axis
- @visx/curve
- @visx/event
- @visx/grid
- @visx/group
- @visx/legend
- @visx/responsive
- @visx/scale
- @visx/shape
- @visx/tooltip
- zod
- pino-pretty
- prettier-plugin-tailwindcss
- tailwindcss
- @tailwindcss/turbopack
- @types/node
- @types/react-dom
- typescript
- @vitejs/plugin-react
- vitest
- prettier.config.mjs
- instrumentation-client.ts

## God Nodes (most connected - your core abstractions)
1. `requireSession()` - 214 edges
2. `assertCan()` - 179 edges
3. `cn()` - 151 edges
4. `parseDecimal()` - 104 edges
5. `formatPkr()` - 85 edges
6. `formatDecimal()` - 69 edges
7. `UserRole` - 66 edges
8. `errorMessage()` - 64 edges
9. `Button` - 62 edges
10. `formatPkrCompact()` - 54 edges

## Surprising Connections (you probably didn't know these)
- `mockSession()` --indirect_call--> `requireSession()`  [INFERRED]
  tests/unit/status.test.ts → src/lib/auth.ts
- `mockSession()` --indirect_call--> `requireSession()`  [INFERRED]
  tests/unit/structure.test.ts → src/lib/auth.ts
- `mockSession()` --indirect_call--> `requireSession()`  [INFERRED]
  tests/unit/users.test.ts → src/lib/auth.ts
- `mockSession()` --indirect_call--> `requireSession()`  [INFERRED]
  tests/unit/units.test.ts → src/lib/auth.ts
- `mockRole()` --indirect_call--> `requireSession()`  [INFERRED]
  tests/unit/batch2-high-security.test.ts → src/lib/auth.ts

## Import Cycles
- None detected.

## Communities (204 total, 75 thin omitted)

### Community 0 - "validation.ts"
Cohesion: 0.06
Nodes (76): UnitStatusBadgeProps, UnitStatus, commitImportBatch(), ensureBlock(), ensureCategory(), ensureFloor(), floorLevelFromName(), uploadAndParseSpreadsheet() (+68 more)

### Community 1 - "cn"
Cohesion: 0.05
Nodes (65): NavCountValue(), navIcons, reportSubTabs, ActivityItem, ActivityList(), ActivityListProps, AnimatedNumber(), AnimatedNumberProps (+57 more)

### Community 2 - "reports/queries.ts"
Cohesion: 0.07
Nodes (63): formatDate(), GET(), maxDuration, GET(), withTransientDbRetry(), sheetFromRows(), BookedReportScreen(), BookedReportScreenProps (+55 more)

### Community 3 - "money.ts"
Cohesion: 0.10
Nodes (42): Checkbox, FormSection(), FormSectionProps, Input, InputProps, Label, countNonCommas(), getCursorPosForNonCommas() (+34 more)

### Community 4 - "sales/actions.ts"
Cohesion: 0.09
Nodes (49): main(), db, sql, auditLog, bookings, buybacks, clients, documentCounters (+41 more)

### Community 5 - "units/queries.ts"
Cohesion: 0.08
Nodes (43): account, rateLimit, user, verification, AuditAction, MergeRequestStatus, importBatches, blocks (+35 more)

### Community 6 - "installments-screen.tsx"
Cohesion: 0.09
Nodes (42): PageHeader(), PageHeaderProps, Badge(), BadgeProps, badgeVariants, dotColors, Pill, statusDotMap (+34 more)

### Community 7 - "units/actions.ts"
Cohesion: 0.07
Nodes (45): archiveUnit(), asAuditJson(), assertUniqueCode(), createUnit(), loadCategory(), loadFloorProperty(), revalidateUnits(), soldFieldsLocked() (+37 more)

### Community 8 - "errorMessage"
Cohesion: 0.08
Nodes (42): GET(), maxDuration, GET(), maxDuration, GET(), maxDuration, formatMoney(), GET() (+34 more)

### Community 9 - "enums.ts"
Cohesion: 0.06
Nodes (41): AgreementStatus, agreementStatusEnum, agreementStatuses, auditActionEnum, auditActions, BookingStatus, bookingStatusEnum, discountTypeEnum (+33 more)

### Community 10 - "button.tsx"
Cohesion: 0.13
Nodes (33): Button, ButtonProps, buttonVariants, Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter() (+25 more)

### Community 11 - "skeleton.tsx"
Cohesion: 0.07
Nodes (4): PageSkeleton(), Skeleton(), SkeletonProps, DashboardSkeleton()

### Community 12 - "effectivePricingArea"
Cohesion: 0.11
Nodes (33): populate(), createDemoBooking(), getClient(), getUnit(), recordDirectSale(), UnitDetailPage(), MergeRequestsScreen(), handleConfirmApprove() (+25 more)

### Community 13 - "users/actions.ts"
Cohesion: 0.11
Nodes (33): PATCH(), GET(), POST(), metadata, UsersSettingsPage(), session, asAuditJson(), changeOwnPassword() (+25 more)

### Community 14 - "permissions.ts"
Cohesion: 0.09
Nodes (29): AuditPage(), metadata, ImportPage(), maxDuration, metadata, DashboardPage(), maxDuration, metadata (+21 more)

### Community 15 - "lib/auth.ts"
Cohesion: 0.09
Nodes (27): BookedReportPage(), metadata, ClientLedgerPage(), metadata, CollectionsReportPage(), metadata, InstallmentsReportPage(), metadata (+19 more)

### Community 16 - "guardEnvironment"
Cohesion: 0.09
Nodes (10): cleanupTestData(), guardEnvironment(), fillClientIdentity(), fillKinIdentity(), jpegFixture(), selectUnitByCode(), uploadDocSlot(), uploadKinDocs() (+2 more)

### Community 17 - "constants.ts"
Cohesion: 0.10
Nodes (35): documentOwnerTypes, documentTypes, DocumentUpload(), handleFiles(), handlePasteClipboardButton(), handlePasteEvent(), handleRemove(), makeThumb() (+27 more)

### Community 18 - "assertCan"
Cohesion: 0.10
Nodes (34): BookingsPage(), maxDuration, metadata, InstallmentsPage(), maxDuration, metadata, maxDuration, metadata (+26 more)

### Community 19 - "report-shell.tsx"
Cohesion: 0.07
Nodes (22): DatePicker(), handleSelectDate(), handleSelectToday(), DatePickerProps, formatDisplayDate(), formatIso(), MONTH_NAMES, parseIsoDate() (+14 more)

### Community 20 - "requireSession"
Cohesion: 0.10
Nodes (28): metadata, NewBookingPage(), DevUiScreen(), DevUiPage(), metadata, generateMetadata(), ReservationDetailPage(), metadata (+20 more)

### Community 21 - "sales/schema.ts"
Cohesion: 0.06
Nodes (32): bookingStatuses, discountTypes, paymentPlans, reservationStatuses, handleNextStep(), BuybackSaleInput, buybackSaleSchema, cancelReservationSchema (+24 more)

### Community 22 - "inventory/page.tsx"
Cohesion: 0.09
Nodes (28): InventoryMergePage(), metadata, InventoryMergesPage(), metadata, InventoryRoute(), maxDuration, metadata, EditUnitPage() (+20 more)

### Community 23 - "UserRole"
Cohesion: 0.14
Nodes (27): UserRole, BookingDetailScreenProps, DirectSaleScreenProps, ReservationDetailScreenProps, SoldDetailScreenProps, MergeRequestsScreenProps, MergeUnitsDialogProps, MergeWizardScreenProps (+19 more)

### Community 24 - "compilerOptions"
Cohesion: 0.06
Nodes (32): dom, dom.iterable, esnext, launch-video, **/*.mts, .next/dev/types/**/*.ts, next-env.d.ts, .next/types/**/*.ts (+24 more)

### Community 25 - "agreement-document.tsx"
Cohesion: 0.10
Nodes (24): AGREEMENT_PAGE_SIZE, AgreementPdfProps, AgreementPdfScheduleRow, computeAgreementScheduleBalance(), formatDateParts(), LEGAL_HEIGHT_PT, LEGAL_WIDTH_PT, LETTERHEAD_FOOTER_TOP_PT (+16 more)

### Community 26 - "sales/calculator.ts"
Cohesion: 0.10
Nodes (28): DiscountType, InstallmentType, PaymentPlan, addMonths(), BalloonType, balloonTypes, CalculatedDiscount, DEFAULT_BALLOON_PERCENT (+20 more)

### Community 27 - "batch2-high-security.test.ts"
Cohesion: 0.13
Nodes (24): clientDocuments, completeSignedAgreementUpload(), nextAgreementNumber(), Tx, completeSignedAgreementUploadSchema, CreateAgreementInput, createAgreementSchema, createSignedAgreementUploadUrlSchema (+16 more)

### Community 28 - "export/route.ts"
Cohesion: 0.16
Nodes (23): GET(), applyDataRowStyles(), applyHeaderStyles(), escapeCsvField(), formatExportDate(), generateFloorSummaryCsv(), generateFloorSummaryExcel(), generateInventoryCsv() (+15 more)

### Community 29 - "booking-wizard.tsx"
Cohesion: 0.12
Nodes (22): DocumentType, ClientDocumentFields(), DocSlotMap, KinDocumentFields(), ExistingDocument, DocumentListItem, DocumentsSection(), flushSlot() (+14 more)

### Community 30 - "parseDecimal"
Cohesion: 0.13
Nodes (25): getDashboardStats(), recalculateSurchargePaidAmounts(), calculateInstallmentSurcharge(), divRoundHalfUp(), summarizeBookingSurcharges(), SURCHARGE_DAILY_PERCENT, SURCHARGE_GRACE_DAYS, SurchargeBreakdown (+17 more)

### Community 31 - "dashboard-screen.tsx"
Cohesion: 0.17
Nodes (24): CollectionsChart(), CollectionsChartProps, CollectionsChartSkeleton(), DashboardFiltersProps, DashboardInstallmentsPanel(), DashboardInstallmentsPanelProps, DashboardScreen(), DashboardScreenProps (+16 more)

### Community 32 - "structure.test.ts"
Cohesion: 0.14
Nodes (27): archiveBlock(), archiveFloor(), archiveProperty(), asAuditJson(), countActiveUnitsOnBlock(), countActiveUnitsOnFloor(), countActiveUnitsOnProperty(), createBlock() (+19 more)

### Community 33 - "audit-screen.tsx"
Cohesion: 0.12
Nodes (20): Tooltip, TooltipContent, TooltipProvider, TooltipTrigger, AuditScreen(), AuditScreenProps, diffFields(), FIELD_LABELS (+12 more)

### Community 34 - "getAgreementDetail"
Cohesion: 0.09
Nodes (23): AgreementDetailPage(), maxDuration, metadata, metadata, NewAgreementPage(), AgreementsPage(), maxDuration, metadata (+15 more)

### Community 35 - "documents/actions.ts"
Cohesion: 0.23
Nodes (24): assertCanManageDocuments(), assertPathMatches(), assertStorageObjectsExist(), buildStoragePath(), clearCurrentDocument(), completeDocumentUpload(), createDocumentUploadUrl(), currentDocFilters() (+16 more)

### Community 36 - "render.ts"
Cohesion: 0.16
Nodes (22): thumbnailStoragePath(), FORM_PDF_LAYOUT_VERSION, memoryCache, pdfCachePath(), readCachedPdf(), receiptCachePath(), rememberPdf(), writeCachedPdf() (+14 more)

### Community 37 - "receipt-document.tsx"
Cohesion: 0.11
Nodes (23): DownPaymentReceiptPdf(), DownPaymentReceiptProps, money(), receiptPdfPlainText(), BRAND, BRAND_DARK, BRAND_SOFT, DANGER_BG (+15 more)

### Community 38 - "structure/actions.ts"
Cohesion: 0.13
Nodes (22): AuditAction, archiveBlockSchema, archiveFloorSchema, archivePropertySchema, CreateBlockInput, createBlockSchema, CreateFloorInput, createFloorSchema (+14 more)

### Community 39 - "receipts.ts"
Cohesion: 0.16
Nodes (21): BookingDetailPage(), generateMetadata(), generateMetadata(), SoldDetailPage(), DEFAULT_BOOKING_OFFICE, installmentTypeLabel(), typicalInstallmentAmount(), buildBookingReceiptPdf() (+13 more)

### Community 40 - "formatPkr"
Cohesion: 0.10
Nodes (18): PaymentReceiptDialog(), CollectionsReportScreen(), formatDate(), OverdueNoticeDialog(), getPdfUrl(), handleDownload(), handlePrint(), resolveMilestoneWord() (+10 more)

### Community 41 - "import/actions.ts"
Cohesion: 0.15
Nodes (16): GET(), invalidateDashboardBundleCache(), invalidateNavCountsCache(), asAuditJson(), RecordedUnitChange, rollbackLatestBatch(), Tx, cleanedRowSchema (+8 more)

### Community 42 - "units/schema.ts"
Cohesion: 0.09
Nodes (21): unitStatuses, ArchiveUnitInput, archiveUnitSchema, areaSchema, ChangeUnitStatusInput, changeUnitStatusSchema, defaultInventoryQuery, firstParam() (+13 more)

### Community 43 - "formatDecimal"
Cohesion: 0.19
Nodes (19): computeDownPaymentPlan(), computeReceiptTotals(), DEFAULT_DOWN_PAYMENT_PERCENT, divRoundHalfUp(), DownPaymentPlanKind, EXCESS_NOTE, isPositiveAmount(), PAYMENT_MODE_LABELS (+11 more)

### Community 44 - "login-rate-limit.ts"
Cohesion: 0.17
Nodes (17): { GET, POST }, auth, isFailedAuthResult(), signInEmail(), assertLoginAllowed(), attempts, clearLoginFailures(), evaluateLoginRateLimit() (+9 more)

### Community 45 - "nav.ts"
Cohesion: 0.15
Nodes (16): CommandMenu(), icons, UnitJumpTarget, adminNav, allNavItems, AppNavItem, insightsNav, inventoryNav (+8 more)

### Community 46 - "form-document.tsx"
Cohesion: 0.16
Nodes (15): BOOKING_FORM_CONTENT, COMPANY_LEGAL_NAME, dateLabel(), enclosureLines(), fillBlank(), FormalFormPdf(), FormPdfProps, legalPdfPlainText() (+7 more)

### Community 47 - "(app)/layout.tsx"
Cohesion: 0.14
Nodes (11): AppGroupLayout(), MustChangePasswordGate(), fadeUp(), FEATURES, heroEase, LoginScreen(), LoginPage(), metadata (+3 more)

### Community 48 - "formatPkrCompact"
Cohesion: 0.13
Nodes (13): DashboardRecentBookingsPanel(), DashboardRecentBookingsPanelProps, FloorStack(), FloorStackProps, DonutInner(), DonutInnerProps, SliceData, getDisplaySalesData() (+5 more)

### Community 49 - "5. Screen Patterns"
Cohesion: 0.11
Nodes (17): 1. Dashboard (`/dashboard`), 1. Foundations & Tokens, 2. Inventory (`/inventory`), 2. Typography & Numerical Formatting, 3. App Shell Architecture, 3. Unit Detail & Edit Sheet, 4. Building Hierarchy (`/structure`), 4. UI Component Library (`src/components/ui/`) (+9 more)

### Community 50 - "db/index.ts"
Cohesion: 0.16
Nodes (12): hasFlag(), INVENTORY_AUDIT_ENTITIES, main(), maskDatabaseTarget(), NamedTable, preloadEnv(), runReset(), STRUCTURE_AUDIT_ENTITIES (+4 more)

### Community 51 - "installments/actions.ts"
Cohesion: 0.15
Nodes (16): paymentCategories, paymentMethods, EditPaymentInput, editPaymentSchema, moneyPattern, optionalMoneyPattern, RecordInstallmentPaymentInput, recordInstallmentPaymentSchema (+8 more)

### Community 52 - "use-inventory-query.ts"
Cohesion: 0.18
Nodes (16): hrefFor(), InventoryScreen(), handleClearAllFilters(), handleSelectSection(), handleSort(), updateQuery(), InventoryTableProps, inventoryKey() (+8 more)

### Community 53 - "scripts"
Cohesion: 0.12
Nodes (17): scripts, build, db:cleanup-e2e, db:cleanup-e2e:apply, db:generate, db:migrate, db:seed, db:studio (+9 more)

### Community 54 - "recordInstallmentPayment"
Cohesion: 0.19
Nodes (17): editPayment(), parseInput(), recordInstallmentPayment(), resolveInstallmentPaidAt(), revalidateInstallmentPaths(), toggleBookingSurchargeExemption(), voidPayment(), waiveInstallmentSurcharge() (+9 more)

### Community 55 - "installments/calculator.ts"
Cohesion: 0.15
Nodes (12): rescheduleInstallments(), calculateClientLedger(), ClientLedgerStatement, LedgerRawEntry, RecalculateAllocationsParams, RecalculateAllocationsResult, RecalculatedInstallment, RescheduleDraftItem (+4 more)

### Community 56 - "users/schema.ts"
Cohesion: 0.13
Nodes (14): ChangeOwnPasswordInput, changeOwnPasswordSchema, UpdateOwnNameInput, updateOwnNameSchema, CreateUserInput, createUserSchema, inviteUserSchema, passwordSchema (+6 more)

### Community 57 - "devDependencies"
Cohesion: 0.13
Nodes (16): devDependencies, @playwright/test, prettier, @testing-library/dom, @testing-library/jest-dom, @testing-library/react, @testing-library/user-event, tsx (+8 more)

### Community 58 - "app-shell.tsx"
Cohesion: 0.16
Nodes (14): AppShellProps, SidebarProps, Sheet, SheetBody(), SheetClose, SheetContent, SheetDescription, SheetFooter() (+6 more)

### Community 59 - "e2e-guard.ts"
Cohesion: 0.30
Nodes (10): looksLikeProduction(), main(), rateHistory, E2E_STRUCTURE_NAME_PATTERN, E2E_UNIT_CODE_PATTERN, isE2eStructureName(), isE2eUnitCode(), assertTestDatabase() (+2 more)

### Community 61 - "required.ts"
Cohesion: 0.27
Nodes (12): currentDocuments(), DocumentPresence, missingClientDocTypes(), missingKinDocTypes(), requiredDocumentErrorMessage(), requireClientDocuments(), formatDocumentNumbers(), padSerial() (+4 more)

### Community 62 - "dependencies"
Cohesion: 0.15
Nodes (13): clsx, drizzle-orm, motion, next, dependencies, clsx, drizzle-orm, motion (+5 more)

### Community 63 - "Decisions"
Cohesion: 0.17
Nodes (11): ADR-0001 — Next.js App Router monolith, monorepo-ready, ADR-0002 — Numeric money, frozen sold price, ADR-0003 — Better Auth + Drizzle, ADR-0004 — visx, not Recharts, ADR-0005 — Phosphor light, no Lucide, ADR-0006 — Graphify for the code graph, ADR-0007 — Whole-rupee asking price, ADR-0008 — Optimistic version lock on unit writes (+3 more)

### Community 64 - "capture.ts"
Cohesion: 0.20
Nodes (10): CAPTURES_DIR, createMockImage(), LAUNCH_VIDEO_DIR, main(), PUBLIC_DIR, RAW_VIDEOS_DIR, ROOT_DIR, SCREENSHOTS_DIR (+2 more)

### Community 65 - "parse.ts"
Cohesion: 0.24
Nodes (10): cell(), HEADER_ALIASES, ImportDraftRow, keyOf(), looksLikeSummary(), mapHeaders(), parseImportGrid(), DECIMAL_PATTERN (+2 more)

### Community 66 - "verify.sh"
Cohesion: 0.56
Nodes (9): log_fail(), log_info(), log_pass(), log_warn(), verify.sh script, verify_go(), verify_python(), verify_rust() (+1 more)

### Community 67 - "Handover"
Cohesion: 0.18
Nodes (10): Architecture, Data rules, Handover, How to add a floor, How to add a unit, Known limitations, Preview deploys, Roles (+2 more)

### Community 68 - "top-bar.tsx"
Cohesion: 0.29
Nodes (8): Breadcrumb, BreadcrumbContext, BreadcrumbProvider(), useBreadcrumbOverride(), BreadcrumbSet(), getBreadcrumbSegments(), TopBar(), TopBarProps

### Community 69 - "client-ledger-document.tsx"
Cohesion: 0.29
Nodes (10): ClientLedgerScreenProps, ClientLedgerPdf(), ClientLedgerPdfProps, computeFallbackEntriesWithBalance(), computeScheduleRowsWithBalance(), formatDate(), formatDateTime(), styles (+2 more)

### Community 70 - "structure-panel.tsx"
Cohesion: 0.25
Nodes (10): initialLevel(), initialName(), panelKey(), StructurePanel(), StructurePanelForm(), handleArchive(), handleSubmit(), StructurePanelProps (+2 more)

### Community 71 - "Agent instructions"
Cohesion: 0.20
Nodes (9): Agent instructions, Code graph, Commit attribution, Conventions, File-scoped commands, Layout, Package manager, Stack (+1 more)

### Community 72 - "User guide"
Cohesion: 0.20
Nodes (9): Export, Find a unit, If the page says the database is waking, Import, Reverse a sale, Sell a unit, Sign in, User guide (+1 more)

### Community 73 - "ClientLedgerScreenInner"
Cohesion: 0.20
Nodes (3): ClientLedgerScreenInner(), computeScheduleRowsWithBalance(), formatDate()

### Community 74 - "merge-schema.ts"
Cohesion: 0.20
Nodes (9): ApproveMergeRequestInput, approveMergeRequestSchema, createMergeProofUrlSchema, CreateMergeRequestInput, moneyField, positiveArea, RejectMergeRequestInput, rejectMergeRequestSchema (+1 more)

### Community 75 - "sections.ts"
Cohesion: 0.27
Nodes (7): createMergeRequestSchema, categoryMatchesSection(), INVENTORY_SECTIONS, InventorySectionDef, InventorySectionKey, inventorySectionKeys, matchCategoryToSection()

### Community 76 - "users.test.ts"
Cohesion: 0.36
Nodes (8): assertActiveAdminRemains(), assertNotSelfDisable(), assertNotSelfRoleChange(), LAST_ADMIN_MESSAGE, nextActiveAdminCount(), SELF_DEMOTE_MESSAGE, SELF_DISABLE_MESSAGE, mockSession()

### Community 77 - "transitions-dev/SKILL.md"
Cohesion: 0.22
Nodes (7): Calibrating `stroke-dasharray` for your path, CSS, HTML usage, JavaScript orchestration, Success check, Tunable variables, When to use

### Community 78 - "Avatar group hover"
Cohesion: 0.22
Nodes (8): Avatar group hover, CSS, HTML usage, JavaScript orchestration, React form, Tunable variables, When to use, Why the timing-function is set inline before the variable writes

### Community 79 - "Error state shake"
Cohesion: 0.22
Nodes (8): CSS, Error state shake, HTML usage, JavaScript orchestration, Recomputing the keyframe stops, Tunable variables, When to use, Why three classes (`.is-error` on wrap + input, `.is-shaking` on input)

### Community 80 - "Sardar's Mall ERP"
Cohesion: 0.22
Nodes (8): Code graph, Deploy, Docs, Env, Migrate and seed, Sardar's Mall ERP, Scripts, Setup

### Community 81 - "app/layout.tsx"
Cohesion: 0.33
Nodes (5): metadata, getQueryClient(), makeQueryClient(), QueryProvider(), Toaster()

### Community 82 - "data-table.tsx"
Cohesion: 0.22
Nodes (8): DataTable(), DataTablePaginationProps, DataTableProps, helper, inventoryColumns, InventoryRow, inventoryTableFeatures, numericAccessors

### Community 83 - "payment-receipt-document.tsx"
Cohesion: 0.31
Nodes (6): SARDARS_MALL_LOGO_DATA_URL, SARDARS_MALL_MARK_DATA_URL, formatReference(), PaymentReceiptPdf(), PaymentReceiptPdfData, styles

### Community 84 - "installment-schedule-document.tsx"
Cohesion: 0.31
Nodes (7): formatDate(), InstallmentSchedulePdf(), InstallmentSchedulePdfProps, styles, collectText(), findScheduleBTableRows(), walk()

### Community 85 - "overdue-notice-document.tsx"
Cohesion: 0.36
Nodes (7): formatArea(), formatDate(), OverdueNoticePdf(), OverdueNoticePdfData, OverdueNoticePdfProps, resolveMilestoneWord(), styles

### Community 86 - "Sidebar"
Cohesion: 0.29
Nodes (5): getInitials(), Sidebar(), handleSignOut(), signOutAction(), deletedCookies

### Community 87 - "InstallmentsScreen"
Cohesion: 0.25
Nodes (3): autoFormatCnic(), InstallmentsScreen(), handleSearchInputChange()

### Community 88 - "Frontend Design"
Cohesion: 0.29
Nodes (6): Design principles, Frontend Design, Ground your designs in the subject matter, More on writing in design, Process: plan, review against the brief, build, critique, Restraint and self-critique

### Community 89 - "Card resize"
Cohesion: 0.29
Nodes (6): Card resize, CSS, HTML usage, JavaScript orchestration, Tunable variables, When to use

### Community 90 - "Number pop-in"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Number pop-in, Tunable variables, When to use

### Community 91 - "Notification badge"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Notification badge, Tunable variables, When to use

### Community 92 - "Text states swap"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Text states swap, Tunable variables, When to use

### Community 93 - "Menu dropdown"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Menu dropdown, Tunable variables, When to use

### Community 94 - "Modal open / close"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Modal open / close, Tunable variables, When to use

### Community 95 - "Panel reveal"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Panel reveal, Tunable variables, When to use

### Community 96 - "Page side-by-side"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, JavaScript orchestration, Page side-by-side, Tunable variables, When to use

### Community 97 - "Icon swap"
Cohesion: 0.29
Nodes (6): CSS, HTML usage, Icon swap, JavaScript orchestration, Tunable variables, When to use

### Community 98 - "Transitions.dev"
Cohesion: 0.29
Nodes (7): Common mistakes to avoid, Decision rules, Output format, Quick reference, Reference files, Transitions.dev, Universal install

### Community 99 - "Architecture"
Cohesion: 0.29
Nodes (6): Architecture, Auth and jobs, Caching, Feature-folder pattern, How to add a module, Layers

### Community 100 - "login-form.tsx"
Cohesion: 0.33
Nodes (4): LoginForm(), loginSchema, LoginValues, authClient

### Community 101 - "BookingWizard"
Cohesion: 0.38
Nodes (5): BookingWizard(), flushWizardDocs(), handleConfirmBooking(), nextStep(), renderActionButtons()

### Community 102 - "auth-origin.ts"
Cohesion: 0.67
Nodes (5): EnvLike, resolveAuthBaseURL(), resolveTrustedOrigins(), stripProtocol(), vercelOrigin()

### Community 103 - "main"
Cohesion: 0.67
Nodes (5): count_source_files(), detect_language(), main(), Path, suggest_budget()

### Community 104 - "main"
Cohesion: 0.53
Nodes (5): main(), native_plugin_state(), Path, Read enabled state from Antigravity's installed-plugin inventory. An import…, sha256()

### Community 105 - "Contributing"
Cohesion: 0.33
Nodes (5): Commits, Contributing, Hooks, Setup, Workflow

### Community 106 - "Data model"
Cohesion: 0.33
Nodes (5): Data model, Entities, ER diagram, Invariants, Unit fields

### Community 108 - "main"
Cohesion: 0.60
Nodes (4): main(), detect_language(), Run the verification command and return (success, output)., run_verification()

### Community 109 - "Web Interface Guidelines"
Cohesion: 0.40
Nodes (4): Guidelines Source, How It Works, Usage, Web Interface Guidelines

### Community 110 - "Import rules"
Cohesion: 0.40
Nodes (4): Cleaning, Import rules, Money, Re-import (diff mode)

### Community 111 - "next.config.ts"
Cohesion: 0.40
Nodes (4): cspDirectives, nextConfig, securityHeaders, sentryEnabled

### Community 112 - "package.json"
Cohesion: 0.40
Nodes (4): name, packageManager, private, version

### Community 113 - "reservations/page.tsx"
Cohesion: 0.50
Nodes (4): maxDuration, metadata, ReservationsPage(), listReservations()

### Community 114 - "DashboardFilters"
Cohesion: 0.60
Nodes (4): DashboardFilters(), handleBlockChange(), handlePropertyChange(), updateQuery()

### Community 115 - "occupancy-chart.tsx"
Cohesion: 0.40
Nodes (3): margin, OccupancyChartProps, OccupancyPoint

### Community 116 - "floor-labels.ts"
Cohesion: 0.60
Nodes (4): floorLabelForLevel(), ordinalSuffix(), SARDARS_MALL_FLOORS, WORD_LEVELS

### Community 117 - "Roadmap"
Cohesion: 0.50
Nodes (3): MVP (this scaffold), Next, Roadmap

### Community 119 - "vercel.json"
Cohesion: 0.50
Nodes (3): sin1, crons, regions

### Community 121 - "changeUnitStatus"
Cohesion: 0.67
Nodes (4): changeUnitStatus(), UnitStatusActions(), reverse(), sell()

### Community 122 - "collectText"
Cohesion: 0.50
Nodes (4): collectText(), findJustified(), findScheduleBTableRows(), walk()

## Knowledge Gaps
- **676 isolated node(s):** `RowValidationStatus`, `ImportValidateOptions`, `FieldDef`, `ImportMappingStepProps`, `FilterTab` (+671 more)
  These have ≤1 connection - possible missing edges or undocumented components.
- **75 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `cn()` connect `cn` to `validation.ts`, `money.ts`, `installments-screen.tsx`, `button.tsx`, `skeleton.tsx`, `effectivePricingArea`, `constants.ts`, `report-shell.tsx`, `sales/calculator.ts`, `booking-wizard.tsx`, `parseDecimal`, `dashboard-screen.tsx`, `structure.test.ts`, `audit-screen.tsx`, `formatPkr`, `app-shell.tsx`, `top-bar.tsx`, `ClientLedgerScreenInner`, `data-table.tsx`, `Sidebar`, `InstallmentsScreen`, `login-form.tsx`, `BookingWizard`?**
  _High betweenness centrality (0.079) - this node is a cross-community bridge._
- **Why does `requireSession()` connect `requireSession` to `validation.ts`, `reports/queries.ts`, `sales/actions.ts`, `units/queries.ts`, `installments-screen.tsx`, `units/actions.ts`, `errorMessage`, `enums.ts`, `effectivePricingArea`, `users/actions.ts`, `permissions.ts`, `lib/auth.ts`, `assertCan`, `inventory/page.tsx`, `batch2-high-security.test.ts`, `export/route.ts`, `structure.test.ts`, `getAgreementDetail`, `documents/actions.ts`, `structure/actions.ts`, `receipts.ts`, `import/actions.ts`, `(app)/layout.tsx`, `installments/actions.ts`, `recordInstallmentPayment`, `installments/calculator.ts`, `users.test.ts`, `reservations/page.tsx`, `changeUnitStatus`?**
  _High betweenness centrality (0.050) - this node is a cross-community bridge._
- **Why does `assertCan()` connect `assertCan` to `validation.ts`, `reports/queries.ts`, `sales/actions.ts`, `units/queries.ts`, `installments-screen.tsx`, `units/actions.ts`, `errorMessage`, `enums.ts`, `effectivePricingArea`, `users/actions.ts`, `permissions.ts`, `lib/auth.ts`, `requireSession`, `inventory/page.tsx`, `batch2-high-security.test.ts`, `export/route.ts`, `structure.test.ts`, `getAgreementDetail`, `documents/actions.ts`, `structure/actions.ts`, `receipts.ts`, `import/actions.ts`, `installments/actions.ts`, `recordInstallmentPayment`, `installments/calculator.ts`, `reservations/page.tsx`?**
  _High betweenness centrality (0.029) - this node is a cross-community bridge._
- **Are the 10 inferred relationships involving `requireSession()` (e.g. with `mockRole()` and `mockRole()`) actually correct?**
  _`requireSession()` has 10 INFERRED edges - model-reasoned connections that need verification._
- **What connects `RowValidationStatus`, `ImportValidateOptions`, `FieldDef` to the rest of the system?**
  _676 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `validation.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.055642633228840124 - nodes in this community are weakly interconnected._
- **Should `cn` be split into smaller, more focused modules?**
  _Cohesion score 0.051055867415129644 - nodes in this community are weakly interconnected._