import { parseDecimal } from "./money";

const ONES = [
  "",
  "One",
  "Two",
  "Three",
  "Four",
  "Five",
  "Six",
  "Seven",
  "Eight",
  "Nine",
  "Ten",
  "Eleven",
  "Twelve",
  "Thirteen",
  "Fourteen",
  "Fifteen",
  "Sixteen",
  "Seventeen",
  "Eighteen",
  "Nineteen",
];

const TENS = [
  "",
  "",
  "Twenty",
  "Thirty",
  "Forty",
  "Fifty",
  "Sixty",
  "Seventy",
  "Eighty",
  "Ninety",
];

const SCALES = ["", "Thousand", "Million", "Billion", "Trillion"];

function convertUnderThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rem = n % 100;

  if (hundreds > 0) {
    parts.push(`${ONES[hundreds]} Hundred`);
  }

  if (rem > 0) {
    if (rem < 20) {
      parts.push(ONES[rem]!);
    } else {
      const ten = Math.floor(rem / 10);
      const one = rem % 10;
      parts.push(one > 0 ? `${TENS[ten]} ${ONES[one]}` : TENS[ten]!);
    }
  }

  return parts.join(" ");
}

function integerToWords(value: bigint): string {
  if (value === 0n) return "Zero";

  const chunks: number[] = [];
  let remaining = value;
  while (remaining > 0n) {
    chunks.push(Number(remaining % 1000n));
    remaining = remaining / 1000n;
  }

  const parts: string[] = [];
  for (let i = chunks.length - 1; i >= 0; i--) {
    const chunk = chunks[i]!;
    if (chunk === 0) continue;
    const words = convertUnderThousand(chunk);
    const scale = SCALES[i] ?? "";
    parts.push(scale ? `${words} ${scale}` : words);
  }

  return parts.join(" ");
}

/**
 * Converts a PKR amount (decimal string, number, or paisa bigint when `isPaisa: true`)
 * into English words following international grouping as used on Sardar's Mall receipts
 * (e.g. `2500000` -> `"Two Million Five Hundred Thousand Rupees Only"`).
 */
export function pkrToWords(
  amount: string | number | bigint,
  options?: { isPaisa?: boolean; includeCurrency?: boolean },
): string {
  const includeCurrency = options?.includeCurrency ?? true;
  let paisa: bigint;

  if (typeof amount === "bigint") {
    paisa = options?.isPaisa ? amount : amount * 100n;
  } else if (typeof amount === "number") {
    if (!Number.isFinite(amount)) return "Zero Rupees Only";
    paisa = parseDecimal(amount.toFixed(2));
  } else {
    const cleaned = amount.replace(/,/g, "").trim();
    if (!cleaned) return "Zero Rupees Only";
    try {
      paisa = parseDecimal(cleaned);
    } catch {
      return "Zero Rupees Only";
    }
  }

  const negative = paisa < 0n;
  const absPaisa = negative ? -paisa : paisa;
  const rupees = absPaisa / 100n;
  const subPaisa = absPaisa % 100n;

  const rupeeWords = integerToWords(rupees);
  const prefix = negative ? "Minus " : "";

  if (!includeCurrency) {
    if (subPaisa > 0n) {
      return `${prefix}${rupeeWords} and ${integerToWords(subPaisa)} Paisa Only`;
    }
    return `${prefix}${rupeeWords} Only`;
  }

  const rupeeUnit = rupees === 1n ? "Rupee" : "Rupees";
  if (subPaisa > 0n) {
    return `${prefix}${rupeeWords} ${rupeeUnit} and ${integerToWords(subPaisa)} Paisa Only`;
  }

  return `${prefix}${rupeeWords} ${rupeeUnit} Only`;
}
