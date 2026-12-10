import { describe, expect, it } from "vitest";
import { pkrToWords } from "@/lib/number-to-words";

describe("pkrToWords", () => {
  it("converts reference template amount 2500000", () => {
    expect(pkrToWords("2500000")).toBe("Two Million Five Hundred Thousand Rupees Only");
    expect(pkrToWords("25,00,000.00")).toBe(
      "Two Million Five Hundred Thousand Rupees Only",
    );
  });

  it("handles zero, single rupee, and small numbers", () => {
    expect(pkrToWords("0")).toBe("Zero Rupees Only");
    expect(pkrToWords("1")).toBe("One Rupee Only");
    expect(pkrToWords("19")).toBe("Nineteen Rupees Only");
    expect(pkrToWords("42")).toBe("Forty Two Rupees Only");
    expect(pkrToWords("105")).toBe("One Hundred Five Rupees Only");
  });

  it("handles large property figures cleanly", () => {
    expect(pkrToWords("61525000")).toBe(
      "Sixty One Million Five Hundred Twenty Five Thousand Rupees Only",
    );
    expect(pkrToWords("150000000")).toBe("One Hundred Fifty Million Rupees Only");
  });

  it("handles paisa decimals and bigint inputs", () => {
    expect(pkrToWords("1250.50")).toBe(
      "One Thousand Two Hundred Fifty Rupees and Fifty Paisa Only",
    );
    expect(pkrToWords(500000n)).toBe("Five Hundred Thousand Rupees Only");
    expect(pkrToWords(50000000n, { isPaisa: true })).toBe(
      "Five Hundred Thousand Rupees Only",
    );
  });

  it("supports includeCurrency=false and handles empty/invalid safely", () => {
    expect(pkrToWords("2500000", { includeCurrency: false })).toBe(
      "Two Million Five Hundred Thousand Only",
    );
    expect(pkrToWords("")).toBe("Zero Rupees Only");
    expect(pkrToWords("invalid")).toBe("Zero Rupees Only");
  });
});
