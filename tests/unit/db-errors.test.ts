import { describe, expect, it } from "vitest";
import {
  errorMessage,
  AppError,
  ValidationError,
  isTransientDbError,
} from "@/lib/errors";

describe("error utilities", () => {
  it("formats AppError messages accurately", () => {
    expect(errorMessage(new AppError("Custom error", "CODE", 400))).toBe("Custom error");
    expect(errorMessage(new ValidationError("Field is required"))).toBe(
      "Field is required",
    );
  });

  it("maps oversized upload and production flight errors to a safe message", () => {
    expect(errorMessage(new Error("Body exceeded 1 MB limit."))).toBe(
      "This file is too large to import. Use an .xlsx or .csv under 5 MB.",
    );
    expect(
      errorMessage(
        new Error(
          "Minified React error #441; visit https://react.dev/errors/441 for the full message",
        ),
      ),
    ).toBe(
      "Import failed while processing the spreadsheet. Try a smaller .xlsx or .csv under 5 MB.",
    );
  });

  it("masks leaky connection string error patterns", () => {
    const errorWithSecret = new Error(
      "Connection failed at postgres://user:secret@db.host:5432",
    );
    expect(errorMessage(errorWithSecret)).toBe(
      "Something went wrong. Try again, or ask an administrator.",
    );
  });

  it("identifies transient database errors and formats friendly message", () => {
    const transientErr = { code: "ECONNRESET" };
    expect(isTransientDbError(transientErr)).toBe(true);
    expect(errorMessage(transientErr)).toBe(
      "A temporary database connection error occurred. Please try again.",
    );

    const nonTransientErr = new Error("Unique constraint violation");
    expect(isTransientDbError(nonTransientErr)).toBe(false);

    const statementTimeout = new Error("Failed query: select from session");
    statementTimeout.cause = Object.assign(
      new Error("canceling statement due to statement timeout"),
      {
        code: "57014",
      },
    );
    expect(isTransientDbError(statementTimeout)).toBe(true);
    expect(errorMessage(statementTimeout)).toBe(
      "A temporary database connection error occurred. Please try again.",
    );
  });
});
