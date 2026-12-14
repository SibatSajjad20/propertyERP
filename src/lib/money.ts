const PAISA_SCALE = 100n;
const FOUR_DECIMALS = 10_000n;
const CRORE_RUPEES = 10_000_000n;
const LAKH_RUPEES = 100_000n;

export function parseDecimal(value: string): bigint {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = (negative ? trimmed.slice(1) : trimmed).replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(unsigned)) {
    throw new Error(`Invalid decimal: ${value}`);
  }
  const [wholeRaw, fractionRaw = ""] = unsigned.split(".");
  const whole = BigInt(wholeRaw ?? "0");
  const fraction = (fractionRaw + "00").slice(0, 2);
  const third = fractionRaw[2];
  let paisa = whole * PAISA_SCALE + BigInt(fraction);
  if (third !== undefined && third >= "5") {
    paisa += 1n;
  }
  return negative ? -paisa : paisa;
}

export function formatDecimal(paisa: bigint): string {
  const negative = paisa < 0n;
  const absolute = negative ? -paisa : paisa;
  const whole = absolute / PAISA_SCALE;
  const fraction = (absolute % PAISA_SCALE).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  const negative = numerator < 0n !== denominator < 0n;
  const n = numerator < 0n ? -numerator : numerator;
  const d = denominator < 0n ? -denominator : denominator;
  const quotient = n / d;
  const remainder = n % d;
  const rounded = remainder * 2n >= d ? quotient + 1n : quotient;
  return negative ? -rounded : rounded;
}

function decimalsEqual(left: string, right: string): boolean {
  return parseDecimal(left) === parseDecimal(right);
}

export function moneyEquals(
  left: string | null | undefined,
  right: string | null | undefined,
): boolean {
  if (left == null || left.trim() === "") {
    return right == null || right.trim() === "";
  }
  if (right == null || right.trim() === "") {
    return false;
  }
  return decimalsEqual(left, right);
}

/**
 * Asking price = round(rate × gross area + adjustment, 0) to whole rupees.
 * Matches the SQL view `unit_pricing` (Gross Sq. Ft. × Rate per Sq. Ft. = Total Unit Price).
 * Decimal strings only — no JS floats.
 */
export function computeTotalPrice(
  ratePerSqftPkr: string,
  grossAreaSqft: string,
  priceAdjustmentPkr = "0",
): string {
  const ratePaisa = parseDecimal(ratePerSqftPkr);
  const areaPaisa = parseDecimal(grossAreaSqft);
  const adjustmentPaisa = parseDecimal(priceAdjustmentPkr);
  const productFour = ratePaisa * areaPaisa;
  const adjustmentFour = adjustmentPaisa * PAISA_SCALE;
  const rupees = divRoundHalfUp(productFour + adjustmentFour, FOUR_DECIMALS);
  return formatDecimal(rupees * PAISA_SCALE);
}

/**
 * Computes price per sq ft rounded half-up to 2 decimal places (paisa).
 * Decimal strings only — no JS floats.
 */
export function computeRatePerSqft(
  pricePkr: string | null | undefined,
  areaSqft: string | null | undefined,
): string | null {
  if (!pricePkr || !areaSqft) return null;
  try {
    const pricePaisa = parseDecimal(pricePkr);
    const areaPaisa = parseDecimal(areaSqft);
    if (areaPaisa <= 0n || pricePaisa < 0n) return null;
    const ratePaisa = divRoundHalfUp(pricePaisa * PAISA_SCALE, areaPaisa);
    return formatDecimal(ratePaisa);
  } catch {
    return null;
  }
}

export interface PricingBreakdownSummary {
  listPricePkr: string;
  netPricePkr: string;
  discountAmountPkr: string;
  discountPercent: number;
  hasDiscount: boolean;
  baseRatePerSqftPkr: string | null;
  discountedRatePerSqftPkr: string | null;
}

/**
 * Summarizes list price, actual PKR discount (list - net), discount %,
 * base rate/sq ft, and post-discount rate/sq ft using exact decimal math.
 */
export function summarizePricing(params: {
  listPricePkr: string | null | undefined;
  netPricePkr: string | null | undefined;
  areaSqft?: string | null;
  listRatePerSqftPkr?: string | null;
}): PricingBreakdownSummary {
  const safeParse = (val: string | null | undefined): bigint => {
    if (!val || val.trim() === "") return 0n;
    try {
      return parseDecimal(val);
    } catch {
      return 0n;
    }
  };

  const netPaisa = safeParse(params.netPricePkr);
  const rawListPaisa = safeParse(params.listPricePkr);
  const listPaisa = rawListPaisa > 0n ? rawListPaisa : netPaisa;
  const discountPaisa = listPaisa > netPaisa ? listPaisa - netPaisa : 0n;
  const hasDiscount = discountPaisa > 0n;
  const discountPercent =
    hasDiscount && listPaisa > 0n
      ? Number(divRoundHalfUp(discountPaisa * 10_000n, listPaisa)) / 100
      : 0;

  const listPriceStr = formatDecimal(listPaisa);
  const netPriceStr = formatDecimal(netPaisa);

  let baseRatePerSqftPkr: string | null = null;
  if (params.listRatePerSqftPkr && safeParse(params.listRatePerSqftPkr) > 0n) {
    baseRatePerSqftPkr = formatDecimal(safeParse(params.listRatePerSqftPkr));
  } else if (params.areaSqft) {
    baseRatePerSqftPkr = computeRatePerSqft(listPriceStr, params.areaSqft);
  }

  const discountedRatePerSqftPkr =
    hasDiscount && params.areaSqft
      ? computeRatePerSqft(netPriceStr, params.areaSqft)
      : null;

  return {
    listPricePkr: listPriceStr,
    netPricePkr: netPriceStr,
    discountAmountPkr: formatDecimal(discountPaisa),
    discountPercent,
    hasDiscount,
    baseRatePerSqftPkr,
    discountedRatePerSqftPkr,
  };
}

export function indianGroup(whole: string): string {
  return whole.replace(/(\d)(?=(\d{2})+\d$)/g, "$1,");
}

export function formatPkrLedger(amount: string): string {
  const trimmed = amount.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = (negative ? trimmed.slice(1) : trimmed).replace(/,/g, "");
  const [wholeRaw, fractionRaw = "00"] = unsigned.split(".");
  const whole = (wholeRaw ?? "0").replace(/^0+(?=\d)/, "") || "0";
  const fraction = (fractionRaw + "00").slice(0, 2);
  const grouped = indianGroup(whole);
  const sign = negative ? "-" : "";
  const body = fraction === "00" ? grouped : `${grouped}.${fraction}`;
  return `${sign}Rs ${body}`;
}

function formatTenths(tenths: bigint): string {
  const whole = tenths / 10n;
  const frac = tenths % 10n;
  if (frac === 0n) {
    return whole.toString();
  }
  return `${whole.toString()}.${frac.toString()}`;
}

export function formatPkrCompact(amount: string): string {
  const paisa = parseDecimal(amount);
  const negative = paisa < 0n;
  const absolute = negative ? -paisa : paisa;
  const rupees = absolute / PAISA_SCALE;
  const sign = negative ? "-" : "";

  if (rupees >= CRORE_RUPEES) {
    const tenths = divRoundHalfUp(rupees * 10n, CRORE_RUPEES);
    return `${sign}${formatTenths(tenths)} Cr`;
  }
  if (rupees >= LAKH_RUPEES) {
    const tenths = divRoundHalfUp(rupees * 10n, LAKH_RUPEES);
    return `${sign}${formatTenths(tenths)} Lac`;
  }
  return formatPkrLedger(formatDecimal(negative ? -absolute : absolute));
}

export function formatPkr(amount: string): string {
  return formatPkrLedger(amount);
}

export interface FormatMoneyOptions {
  allowNegative?: boolean;
  allowDecimals?: boolean;
}

export function cleanMoneyInput(
  value: string | number | null | undefined,
  options?: FormatMoneyOptions,
): string {
  if (value === null || value === undefined) return "";
  const str = String(value).trim();
  if (str === "") return "";

  const allowNegative = options?.allowNegative ?? false;
  const allowDecimals = options?.allowDecimals ?? true;

  const isNegative = allowNegative && str.startsWith("-");
  const withoutSign = str.replace(/^[+-]/, "");
  const noCommas = withoutSign.replace(/,/g, "");

  if (allowDecimals) {
    const parts = noCommas.split(".");
    const whole = parts[0]?.replace(/\D/g, "") ?? "";
    const sign = isNegative ? "-" : "";
    if (parts.length > 1) {
      const fraction = parts.slice(1).join("").replace(/\D/g, "").slice(0, 2);
      return `${sign}${whole}.${fraction}`;
    }
    return `${sign}${whole}`;
  }

  const digits = noCommas.replace(/\D/g, "");
  return `${isNegative ? "-" : ""}${digits}`;
}

export function formatMoneyInput(
  value: string | number | null | undefined,
  options?: FormatMoneyOptions,
): string {
  if (value === null || value === undefined) return "";
  const str = String(value).trim();
  if (str === "") return "";

  const allowNegative = options?.allowNegative ?? false;
  const allowDecimals = options?.allowDecimals ?? true;

  const isNegative = allowNegative && str.startsWith("-");
  const withoutSign = str.replace(/^[+-]/, "");
  const noCommas = withoutSign.replace(/,/g, "");

  const parts = noCommas.split(".");
  const wholeRaw = parts[0]?.replace(/\D/g, "") ?? "";
  const sign = isNegative ? "-" : "";

  const formattedWhole = wholeRaw ? indianGroup(wholeRaw) : parts.length > 1 ? "0" : "";

  if (allowDecimals && parts.length > 1) {
    const fraction = parts.slice(1).join("").replace(/\D/g, "").slice(0, 2);
    return `${sign}${formattedWhole}.${fraction}`;
  }

  return `${sign}${formattedWhole}`;
}
