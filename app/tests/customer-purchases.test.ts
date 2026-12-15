import { describe, expect, it } from "vitest";
import { calculateOutstandingDebt } from "../src/lib/customer/purchases";

describe("calculateOutstandingDebt", () => {
  it("sums purchase debt with integer precision", () => {
    expect(calculateOutstandingDebt([
      { outstandingDebt: "9007199254740993" },
      { outstandingDebt: "7" },
      { outstandingDebt: "0" },
    ])).toBe("9007199254741000");
  });

  it("rejects malformed debt values", () => {
    expect(() => calculateOutstandingDebt([
      { outstandingDebt: "-1" },
    ])).toThrow("Purchase outstanding debt is invalid");
  });
});
