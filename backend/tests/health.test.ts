import { describe, expect, it } from "vitest";
import request from "supertest";
import { createApp } from "../src/server.js";

describe("health route", () => {
  it("returns an ok status", async () => {
    const response = await request(createApp()).get("/health");
    expect(response.body).toEqual({ status: "ok" });
  });
});
