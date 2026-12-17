import { formatDecimal, formatPkr, parseDecimal } from "@/lib/money";

export function formatPdfRs(amount: string | number): string {
  const raw = typeof amount === "number" ? amount.toFixed(2) : String(amount ?? "");
  return formatPkr(raw).replace(/^(-?)Rs\s+/, "$1Rs. ");
}

export function formatPdfArea(value?: string | null): string {
  const trimmed = value?.trim();
  if (!trimmed) return "—";
  return `${formatPkr(trimmed).replace(/^(-?)Rs\s+/, "$1")} sq. ft.`;
}

/** Collapse a line-break hyphen that react-pdf can turn into a double hyphen. */
export function tidyDocumentCode(value: string): string {
  return value.trim().replace(/-{2,}/g, "-");
}

export function planCadence(plan?: string | null): string {
  switch (plan) {
    case "MONTHLY":
      return "monthly";
    case "QUARTERLY":
      return "quarterly";
    case "SEMI_ANNUAL":
      return "half-yearly";
    default:
      return "scheduled";
  }
}

export function planTitle(plan?: string | null): string {
  switch (plan) {
    case "MONTHLY":
      return "Monthly";
    case "QUARTERLY":
      return "Quarterly";
    case "SEMI_ANNUAL":
      return "Half-yearly";
    default:
      return plan?.trim() ? plan.replace(/_/g, " ") : "—";
  }
}

type ScheduleRow = { amount: string; type?: string; label?: string };

function rowKind(
  row: ScheduleRow,
): "REGULAR" | "BALLOON" | "POSSESSION" | "POST_POSSESSION" {
  const label = row.label ?? "";
  if (/post[-\s]?possession/i.test(label)) return "POST_POSSESSION";
  const type = row.type?.toUpperCase();
  if (type === "BALLOON" || type === "POSSESSION" || type === "POST_POSSESSION")
    return type;
  if (type === "REGULAR") return "REGULAR";
  if (/balloon/i.test(label)) return "BALLOON";
  if (/possession/i.test(label)) return "POSSESSION";
  return "REGULAR";
}

function sumPaisa(rows: bigint[]): bigint {
  return rows.reduce((total, amount) => total + amount, 0n);
}

function countPhrase(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

export type ScheduleSummary = {
  sentence: string;
  roundingNote: string | null;
  totalPkr: string;
};

export function summarizeSchedule(opts: {
  plan?: string | null;
  installments: ScheduleRow[];
  balancePkr: string;
}): ScheduleSummary {
  const groups: Record<ReturnType<typeof rowKind>, bigint[]> = {
    REGULAR: [],
    BALLOON: [],
    POSSESSION: [],
    POST_POSSESSION: [],
  };
  for (const row of opts.installments) {
    groups[rowKind(row)].push(parseDecimal(row.amount || "0"));
  }

  const cadence = planCadence(opts.plan);
  const parts: string[] = [];
  if (groups.REGULAR.length > 0) {
    parts.push(
      `${countPhrase(groups.REGULAR.length, `${cadence} installment`, `${cadence} installments`)} (${formatPdfRs(formatDecimal(sumPaisa(groups.REGULAR)))})`,
    );
  }
  if (groups.BALLOON.length > 0) {
    parts.push(
      `${countPhrase(groups.BALLOON.length, "annual balloon payment", "annual balloon payments")} (${formatPdfRs(formatDecimal(sumPaisa(groups.BALLOON)))})`,
    );
  }
  if (groups.POSSESSION.length > 0) {
    const label =
      groups.POSSESSION.length === 1
        ? "the possession payment"
        : countPhrase(
            groups.POSSESSION.length,
            "possession payment",
            "possession payments",
          );
    parts.push(`${label} (${formatPdfRs(formatDecimal(sumPaisa(groups.POSSESSION)))})`);
  }
  if (groups.POST_POSSESSION.length > 0) {
    const label =
      groups.POST_POSSESSION.length === 1
        ? "the post-possession payment"
        : countPhrase(
            groups.POST_POSSESSION.length,
            "post-possession payment",
            "post-possession payments",
          );
    parts.push(
      `${label} (${formatPdfRs(formatDecimal(sumPaisa(groups.POST_POSSESSION)))})`,
    );
  }

  const scheduled = sumPaisa([
    ...groups.REGULAR,
    ...groups.BALLOON,
    ...groups.POSSESSION,
    ...groups.POST_POSSESSION,
  ]);
  const balance = parseDecimal(opts.balancePkr || "0");
  const totalPkr = formatDecimal(scheduled);
  const balanceLabel = formatPdfRs(formatDecimal(balance));

  let sentence = `Balance due of ${balanceLabel}`;
  if (parts.length === 1) sentence += ` is ${parts[0]}.`;
  else if (parts.length > 1) {
    sentence += ` is ${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}.`;
  } else sentence += ".";

  if (scheduled !== balance) {
    const gap = scheduled > balance ? scheduled - balance : balance - scheduled;
    sentence += ` The schedule totals ${formatPdfRs(totalPkr)}, a difference of ${formatPdfRs(formatDecimal(gap))} from the balance due.`;
  }

  let roundingNote: string | null = null;
  if (groups.REGULAR.length > 1) {
    const first = groups.REGULAR[0]!;
    const last = groups.REGULAR[groups.REGULAR.length - 1]!;
    if (first !== last) {
      const gap = first > last ? first - last : last - first;
      roundingNote = `The final ${cadence} installment is ${formatPdfRs(formatDecimal(last))}, a rounding adjustment of ${formatPdfRs(formatDecimal(gap))} so the installments add up exactly.`;
    }
  }

  return { sentence, roundingNote, totalPkr };
}
