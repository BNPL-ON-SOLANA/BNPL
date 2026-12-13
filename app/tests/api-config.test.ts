import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

import {
  getApiBaseUrl,
  getBackendHealth,
  confirmBackendMockPurchase,
} from "../src/lib/api/client";

const fetchMock = vi.fn<typeof fetch>();

describe("Backend configuration and mock security", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv(
      "NEXT_PUBLIC_API_BASE_URL",
      "https://backend.example.test",
    );
    vi.stubEnv(
      "NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION",
      "false",
    );
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("uses the configured backend URL", () => {
    expect(getApiBaseUrl()).toBe(
      "https://backend.example.test",
    );
  });

  it("removes trailing slashes", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_API_BASE_URL",
      "https://backend.example.test///",
    );

    expect(getApiBaseUrl()).toBe(
      "https://backend.example.test",
    );
  });

  it("supports an explicitly configured local backend", () => {
    vi.stubEnv(
      "NEXT_PUBLIC_API_BASE_URL",
      "http://localhost:3000",
    );

    expect(getApiBaseUrl()).toBe(
      "http://localhost:3000",
    );
  });

  it("does not fall back when configuration is missing", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_API_BASE_URL",
      undefined,
    );

    expect(getApiBaseUrl()).toBe("");

    await expect(getBackendHealth()).rejects.toMatchObject({
      code: "API_CONFIGURATION_ERROR",
      status: 0,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    "",
    "   ",
    "invalid-url",
    "/api",
    "ftp://backend.example.test",
    "https://user:password@backend.example.test",
    "https://backend.example.test?debug=true",
    "https://backend.example.test#fragment",
  ])("rejects invalid backend URL: %s", async (url) => {
    vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", url);

    await expect(getBackendHealth()).rejects.toMatchObject({
      code: "API_CONFIGURATION_ERROR",
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("disables mock confirmation by default", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(
      "NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION",
      undefined,
    );

    await expect(
      confirmBackendMockPurchase({
        signature: "test-signature",
        reference: "test-reference",
      }),
    ).rejects.toMatchObject({
      code: "MOCK_CONFIRMATION_DISABLED",
      status: 403,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("blocks mock confirmation in production even when enabled", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv(
      "NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION",
      "true",
    );

    await expect(
      confirmBackendMockPurchase({
        signature: "test-signature",
        reference: "test-reference",
      }),
    ).rejects.toMatchObject({
      code: "MOCK_CONFIRMATION_DISABLED",
      status: 403,
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("allows explicit mock confirmation in development", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv(
      "NEXT_PUBLIC_ENABLE_MOCK_CONFIRMATION",
      "true",
    );

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          status: "confirmed",
          purchaseId: "test-purchase",
        }),
        { status: 200 },
      ),
    );

    const result = await confirmBackendMockPurchase({
      signature: "test-signature",
      reference: "test-reference",
    });

    expect(result.status).toBe("confirmed");

    expect(fetchMock).toHaveBeenCalledWith(
      "https://backend.example.test/purchases/confirm",
      expect.objectContaining({
        method: "POST",
      }),
    );
  });
});
