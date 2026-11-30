import assert from "node:assert/strict";
import { describe, it } from "node:test";
import request from "supertest";
import { app } from "../src/app";

describe("GET /health", () => {
  it("returns an ok status", async () => {
    const response = await request(app).get("/health");

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, { status: "ok" });
  });
});
