import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

describe("health route", () => {
  it("creates the application", () => {
    expect(createApp()).toBeDefined();
  });
});
