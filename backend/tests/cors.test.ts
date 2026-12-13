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

  it("blocks an unconfigured origin on purchase confirmation", async () => {
    const response = await request(createApp({ frontendOrigin: "https://shop.example", isDevelopment: false }))
      .post("/purchases/confirm")
      .set("Origin", "https://untrusted.example");
    expect(response.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("allows any origin on pay endpoints and responds to preflight", async () => {
    const app = createApp({ frontendOrigin: "https://shop.example", isDevelopment: false });
    const response = await request(app)
      .get("/pay/demo-merchant")
      .set("Origin", "https://untrusted.example");
    const preflight = await request(app)
      .options("/pay/demo-merchant")
      .set("Origin", "https://untrusted.example")
      .set("Access-Control-Request-Method", "POST");
    expect(response.headers["access-control-allow-origin"]).toBe("*");
    expect(preflight.status).toBe(204);
    expect(preflight.headers["access-control-allow-origin"]).toBe("*");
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
