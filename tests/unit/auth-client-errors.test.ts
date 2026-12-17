import { describe, expect, it } from "vitest";
import { loginFailureMessage } from "@/lib/auth-client-errors";

describe("loginFailureMessage", () => {
  it("maps network failures to a reachable-service message", () => {
    expect(loginFailureMessage(new TypeError("Failed to fetch"))).toMatch(
      /Could not reach the sign-in service/,
    );
  });

  it("keeps rate-limit copy", () => {
    expect(loginFailureMessage(new Error("Too many attempts. Try again later."))).toBe(
      "Too many attempts. Try again later.",
    );
  });

  it("hides other auth errors", () => {
    expect(loginFailureMessage(new Error("USER_NOT_FOUND"))).toBe(
      "Invalid email or password.",
    );
  });
});
