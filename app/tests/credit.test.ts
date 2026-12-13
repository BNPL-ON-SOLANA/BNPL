
import { describe, expect, it } from "vitest";

import {
  ApiClientError,
  calculateAvailableCredit,
  calculateCreditUtilization,
  formatRawAmount,
} from "../src/lib/api/client";

import type {
  BackendCreditResponse,
} from "../src/types/backend";

function createCredit(
  creditLimit: string,
  usedCredit: string
): BackendCreditResponse {
  return {
    creditLimit,
    usedCredit,
  } as BackendCreditResponse;
}

describe("calculateAvailableCredit", () => {
  it("calculates available credit correctly", () => {
    expect(
      calculateAvailableCredit(createCredit("1000", "250"))
    ).toBe("750");
  });

  it("returns the full limit when no credit is used", () => {
    expect(
      calculateAvailableCredit(createCredit("1000", "0"))
    ).toBe("1000");
  });

  it("returns zero when all credit is used", () => {
    expect(
      calculateAvailableCredit(createCredit("1000", "1000"))
    ).toBe("0");
  });

  it("never returns negative available credit", () => {
    expect(
      calculateAvailableCredit(createCredit("1000", "1500"))
    ).toBe("0");
  });

  it("handles a zero credit limit", () => {
    expect(
      calculateAvailableCredit(createCredit("0", "0"))
    ).toBe("0");
  });

  it("preserves precision beyond Number.MAX_SAFE_INTEGER", () => {
    expect(
      calculateAvailableCredit(
        createCredit("9007199254740993", "1")
      )
    ).toBe("9007199254740992");
  });

  it.each([
    "",
    "-1",
    "1.5",
    "abc",
    "NaN",
  ])("rejects invalid credit limit %s", (value) => {
    expect(() =>
      calculateAvailableCredit(createCredit(value, "0"))
    ).toThrow(ApiClientError);
  });

  it.each([
    "",
    "-1",
    "1.5",
    "abc",
    "NaN",
  ])("rejects invalid used credit %s", (value) => {
    expect(() =>
      calculateAvailableCredit(createCredit("1000", value))
    ).toThrow(ApiClientError);
  });
});

describe("calculateCreditUtilization", () => {
  it("calculates utilization as a percentage", () => {
    expect(
      calculateCreditUtilization(createCredit("1000", "250"))
    ).toBe(25);
  });

  it("returns zero when no credit is used", () => {
    expect(
      calculateCreditUtilization(createCredit("1000", "0"))
    ).toBe(0);
  });

  it("returns 100 when all credit is used", () => {
    expect(
      calculateCreditUtilization(createCredit("1000", "1000"))
    ).toBe(100);
  });

  it("caps utilization at 100 percent", () => {
    expect(
      calculateCreditUtilization(createCredit("1000", "1500"))
    ).toBe(100);
  });

  it("avoids division by zero", () => {
    expect(
      calculateCreditUtilization(createCredit("0", "0"))
    ).toBe(0);
  });

  it("handles a zero limit with outstanding credit", () => {
    expect(
      calculateCreditUtilization(createCredit("0", "100"))
    ).toBe(0);
  });

  it("truncates utilization to two decimal places", () => {
    expect(
      calculateCreditUtilization(createCredit("3", "2"))
    ).toBe(66.66);
  });

  it("handles very large raw amounts", () => {
    expect(
      calculateCreditUtilization(
        createCredit(
          "100000000000000000000",
          "25000000000000000000"
        )
      )
    ).toBe(25);
  });

  it("rejects an invalid credit limit", () => {
    expect(() =>
      calculateCreditUtilization(createCredit("-100", "50"))
    ).toThrow(ApiClientError);
  });

  it("rejects invalid used credit", () => {
    expect(() =>
      calculateCreditUtilization(createCredit("1000", "abc"))
    ).toThrow(ApiClientError);
  });
});

describe("formatRawAmount", () => {
  it("formats raw integer units", () => {
    expect(formatRawAmount("1000000")).toBe(
      "1,000,000 units"
    );
  });

  it("formats zero units", () => {
    expect(formatRawAmount("0")).toBe("0 units");
  });

  it("preserves large integer precision", () => {
    expect(formatRawAmount("9007199254740993")).toBe(
      "9,007,199,254,740,993 units"
    );
  });

  it("rejects invalid amounts", () => {
    expect(() => formatRawAmount("-100")).toThrow(
      ApiClientError
    );
  });
});
