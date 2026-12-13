import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/server.js";

describe("CORS origins", () => {
  it("allows the configured frontend origin", async () => {
    const response = await request(createApp({ frontendOrigin: "https://shop.example", isDevelopment: false }))
      .get("/health")
      .set("Origin", "https://shop.example");
    expect(response.headers["access-control-allow-origin"]).toBe("https://shop.example");
  });

  it("does not allow an unconfigured origin", async () => {
    const response = await request(createApp({ frontendOrigin: "https://shop.example", isDevelopment: false }))
      .get("/health")
      .set("Origin", "https://untrusted.example");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows loopback origins only in development", async () => {
    const development = await request(createApp({ isDevelopment: true }))
      .get("/health")
      .set("Origin", "http://localhost:5173");
    const production = await request(createApp({ isDevelopment: false }))
      .get("/health")
      .set("Origin", "http://localhost:5173");
    expect(development.headers["access-control-allow-origin"]).toBe("http://localhost:5173");
    expect(production.headers["access-control-allow-origin"]).toBeUndefined();
  });
});
